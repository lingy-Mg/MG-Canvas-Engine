import {Notice, parseLinktext, type Plugin, type TFile} from "obsidian";
import type {BoardFrame} from "./frame.ts";
import {droppedTarget, exportPath, noteTarget} from "./notes-model.ts";
export {registerNotes} from "./notes-preview.ts";

function resolveNote(plugin:Plugin, board:TFile, link:string) {
  const target=noteTarget(link);
  if(!target)return;
  const {path,subpath}=parseLinktext(target);
  const note=plugin.app.metadataCache.getFirstLinkpathDest(path,board.path);
  if(note?.extension==="md")return note.path+subpath;
}

export async function openNote(plugin:Plugin, board:TFile, link:string) {
  const target=resolveNote(plugin,board,link);
  if(!target)throw new Error("在当前库中找不到这篇 Markdown 笔记");
  await plugin.app.workspace.openLinkText(target,board.path,"tab");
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

// The sandbox cannot read Obsidian's drag state. Capture the explorer path in
// its own document and put a temporary target over the frame for note drags.
export function bindNoteDrop(plugin:Plugin, frame:BoardFrame, board:TFile) {
  const {iframe}=frame;
  const doc=iframe.ownerDocument;
  const overlay=doc.createElement("div");
  overlay.className="mg-note-drop";
  overlay.textContent="放到画板上，插入笔记链接";
  let source:string|undefined;
  const clear=()=>{overlay.remove();source=undefined;};
  const show=()=>{if(!overlay.isConnected)iframe.parentElement?.append(overlay);};
  function dragstart(event:DragEvent) {
    clear();
    const origin=event.target as Element|null;
    const path=origin?.closest?.(".nav-file-title[data-path], .nav-file[data-path]")?.getAttribute("data-path");
    if(path&&plugin.app.vault.getFileByPath(path)?.extension==="md"){
      source=path;
      show();
    }else showTextTarget(event);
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
    const data=event.dataTransfer;
    const link=source??(data&&droppedTarget(data.getData("text/plain"),data.getData("text/uri-list"),plugin.app.vault.getName()));
    clear();
    event.preventDefault();
    event.stopPropagation();
    const target=link&&resolveNote(plugin,board,link);
    if(!target){new Notice("请拖入当前库的 Markdown 笔记或笔记链接");return;}
    const rect=iframe.getBoundingClientRect();
    frame.note(target,event.clientX-rect.left,event.clientY-rect.top);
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
