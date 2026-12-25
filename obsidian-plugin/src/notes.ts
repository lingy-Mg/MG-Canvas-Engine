import {Notice, parseLinktext, type Plugin, type TFile} from "obsidian";
import {MAX_FILE_BYTES} from "../../features/image-assets.ts";
import type {BoardFrame} from "./frame.ts";
import {resolveBoardNote} from "./backlinks.ts";
import {canOpenInVault, droppedTargets, excerptByteLimit, exportPath, isVaultDrag, noteExcerpt, noteTarget} from "./notes-model.ts";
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

type DropItem={file:TFile;subpath:string};

async function insertFiles(plugin:Plugin, frame:BoardFrame, items:DropItem[], x:number, y:number, signal:AbortSignal) {
  const {vault}=plugin.app;
  let remaining=MAX_FILE_BYTES, placed=0;
  const failures:string[]=[];
  for(const {file,subpath} of items){
    if(signal.aborted)return;
    const left=x+placed%4*46, top=y+placed%4*34+Math.floor(placed/4)*148;
    try{
      if(file.extension.toLowerCase()==="md"){
        let excerpt:string|undefined;
        if(file.stat.size<=excerptByteLimit){
          // Missing or temporarily unavailable text should not lose the link.
          const text=await vault.cachedRead(file).catch(()=>"");
          excerpt=noteExcerpt(text);
        }
        if(signal.aborted)return;
        frame.note(file.path+subpath,left,top,excerpt);
      }else{
        if(file.stat.size>remaining)throw new Error("本次附件合计超过 48 MiB");
        const data=await vault.readBinary(file);
        if(signal.aborted)return;
        if(data.byteLength>remaining)throw new Error("本次附件合计超过 48 MiB");
        remaining-=data.byteLength;
        frame.file(file.path,data,left,top);
      }
      placed++;
    }catch(error){
      failures.push(file.name+" · "+(error instanceof Error?error.message:String(error)));
    }
  }
  if(failures.length&&!signal.aborted)new Notice(failures.length+" 个文件未能插入\n"+failures.slice(0,3).join("\n"));
}

// Capture file-tree paths before the pointer crosses the sandbox boundary.
// Also handle drags from Markdown, where short links depend on the source note.
export function bindNoteDrop(plugin:Plugin, frame:BoardFrame, board:TFile) {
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
    void insertFiles(plugin,frame,targets,x,y,signal);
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
