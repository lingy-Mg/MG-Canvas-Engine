import {FileView, FuzzySuggestModal, Notice, parseLinktext, type Plugin, type TFile} from "obsidian";
import type {BoardFrame} from "./frame.ts";
import {resolveBoardNote} from "./backlinks.ts";
import {canOpenInVault, droppedTargets, exportPath, isVaultDrag, noteTarget, visibleCenter} from "./notes-model.ts";
import {insertVaultFiles, type DropItem} from "./notes-insert.ts";
import {readNoteMedia} from "./note-media.ts";
import type MapItOut from "./main.ts";
export {registerNotes} from "./notes-preview.ts";

function resolveNote(plugin:Plugin, board:TFile, link:string, origin?:string) {
  const target=noteTarget(link);
  if(!target)return;
  const {path,subpath}=parseLinktext(target);
  const file=origin?plugin.app.metadataCache.getFirstLinkpathDest(path,origin):resolveBoardNote(plugin,board,path);
  if(file)return {file,subpath};
}

export async function openNote(plugin:Plugin, board:TFile, link:string) {
  const target=resolveNote(plugin,board,link);
  if(!target)throw new Error("在当前库中找不到链接的文件");
  if(!canOpenInVault(target.file.extension))throw new Error("此文件类型不能在 Obsidian 内打开");
  await plugin.app.workspace.openLinkText(target.file.path+target.subpath,board.path,"tab");
}

export async function exportNote(plugin:Plugin, board:TFile, title:string, text:string) {
  const {vault,workspace}=plugin.app;
  for(let i=0;i<10000;i++){
    const path=exportPath(board.path,title,i);
    if(vault.getAbstractFileByPath(path))continue;
    const note=await vault.create(path,text);
    await workspace.getLeaf("tab").openFile(note);
    return;
  }
  throw new Error("请清理同名笔记后再试");
}

function reportFailure(message:string|undefined) {
  if(message)new Notice(message);
}

function mediaReader(plugin:MapItOut) {
  return plugin.settings.includeNoteMedia ? (path:string)=>readNoteMedia(plugin.app,path) : undefined;
}

export function chooseVaultFile(plugin:MapItOut, frame:BoardFrame, board:TFile) {
  const {vault,workspace}=plugin.app;
  const {iframe}=frame;
  const view=workspace.getActiveViewOfType(FileView);
  const original=view?.file;
  if(!view||!original||!view.contentEl.contains(iframe))return;
  const files=vault.getFiles().filter(file=>file!==board&&file!==original);
  const picker=new class extends FuzzySuggestModal<TFile> {
    getItems(){return files;}
    getItemText(file:TFile){return file.path;}
    onChooseItem(file:TFile) {
      void insertVaultFiles(vault,frame,[{file,subpath:""}],()=>{
        if(workspace.getActiveViewOfType(FileView)!==view||view.file!==original||
          !iframe.isConnected||iframe.inert||!view.contentEl.contains(iframe)||vault.getFileByPath(board.path)!==board)
          throw new Error("当前画板已变化，请重新选择");
        const point=visibleCenter(iframe.getBoundingClientRect(),iframe.ownerDocument.defaultView!);
        if(!point)throw new Error("请先切回画板");
        return point;
      },mediaReader(plugin)).then(reportFailure);
    }
  }(plugin.app);
  picker.setPlaceholder("搜索笔记、图片或附件，插入「"+board.basename+"」");
  picker.emptyStateText="找不到匹配的库内文件";
  // Direct command invocation can leave the sandbox focused. Obsidian
  // needs focus in its own document to mount the suggestion modal.
  if(iframe.ownerDocument.activeElement===iframe)iframe.blur();
  picker.open();
}

// Capture file-tree paths before the pointer crosses the sandbox boundary.
// Also handle drags from Markdown, where short links depend on the source note.
export function bindNoteDrop(plugin:MapItOut, frame:BoardFrame, board:TFile) {
  const {iframe}=frame;
  const doc=iframe.ownerDocument;
  const overlay=doc.createElement("div");
  overlay.className="mg-note-drop";
  overlay.textContent="松开以插入文字、笔记、图片或附件";
  let source:DropItem|undefined;
  const clear=()=>{overlay.remove();source=undefined;};
  const show=()=>{if(!overlay.isConnected)iframe.parentElement?.append(overlay);};
  function dragstart(event:DragEvent) {
    clear();
    const origin=event.target as Element|null;
    const path=origin?.closest?.(".nav-file-title[data-path], .nav-file[data-path]")?.getAttribute("data-path");
    const file=path&&plugin.app.vault.getFileByPath(path);
    if(file)source={file,subpath:""};
    else {
      const link=origin?.closest?.(".internal-link[data-href], .internal-embed[src]");
      const href=link?.getAttribute("data-href")??link?.getAttribute("src");
      if(href){
        const leaf=plugin.app.workspace.getLeavesOfType("markdown").find(leaf=>leaf.view.containerEl.contains(link!));
        const path=leaf?.getViewState().state?.file;
        source=resolveNote(plugin,board,href,typeof path==="string"?path:undefined);
      }
    }
    if(source)show();
    else showTextTarget(event);
  }
  function showTextTarget(event:DragEvent) {
    const types=event.dataTransfer?.types;
    if(types&&!types.includes("Files")&&(types.includes("text/plain")||types.includes("text/uri-list")))show();
  }
  function dragleave(event:DragEvent) {
    if(!event.relatedTarget&&!source)clear();
  }
  function dragover(event:DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    if(event.dataTransfer)event.dataTransfer.dropEffect="copy";
  }
  function drop(event:DragEvent) {
    if(event.target!==overlay){clear();return;}
    event.preventDefault();
    event.stopPropagation();
    const data=event.dataTransfer;
    const plain=data?.getData("text/plain")??"",uri=data?.getData("text/uri-list")??"";
    const captured=source;
    clear();
    const rect=iframe.getBoundingClientRect();
    const x=event.clientX-rect.left,y=event.clientY-rect.top;
    if(!captured&&!isVaultDrag(plain,uri)){
      const text=plain||uri;
      if(text.trim())frame.dropText(text,x,y);
      return;
    }
    const links=droppedTargets(plain,uri,plugin.app.vault.getName());
    const targets=captured&&links.length<=1?[captured]:
      links.map(link=>resolveNote(plugin,board,link)).filter((item):item is DropItem=>!!item);
    if(!targets.length){new Notice("未找到对应文件，请拖入当前库中的文件或内部链接");return;}
    void insertVaultFiles(plugin.app.vault,frame,targets,()=>signal.aborted?undefined:{x,y},mediaReader(plugin)).then(reportFailure);
  }
  const controller=new AbortController();
  const {signal}=controller;
  const capture={signal,capture:true};
  doc.addEventListener("dragstart",dragstart,capture);
  // A link source can set its payload after capture. The next event may go
  // straight into the iframe, bypassing dragenter on the outer document.
  doc.addEventListener("dragstart",showTextTarget,{signal});
  doc.addEventListener("dragenter",showTextTarget,capture);
  doc.addEventListener("dragleave",dragleave,capture);
  doc.addEventListener("dragend",clear,capture);
  doc.addEventListener("drop",drop,capture);
  overlay.addEventListener("dragover",dragover,{signal});
  return ()=>{
    controller.abort();
    clear();
  };
}
