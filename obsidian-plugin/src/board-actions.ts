import {FuzzySuggestModal, Notice, type Plugin, type TFile} from "obsidian";
import {isId} from "../../core/id.ts";
import {canOpenInVault, noteTarget} from "./notes-model.ts";
import {openNote, resolveNote} from "./notes.ts";
import type {BoardFrame} from "./frame.ts";

export async function copyObjectLink(frame:BoardFrame,board:TFile,embed:boolean) {
  const {selection}=await frame.query({action:"selection"});
  if(!selection||selection.length!==1||!isId(selection[0]))
    throw new Error("请先选中一个画板对象。");
  if(noteTarget(board.path)!==board.path)throw new Error("画板路径包含内部链接不支持的字符。");
  await frame.iframe.ownerDocument.defaultView!.navigator.clipboard.writeText(
    (embed?"!":"")+"[["+board.path+"#^"+selection[0]+"]]");
  new Notice(embed?"已复制选中对象的嵌入语法":"已复制选中对象的内部链接");
}

// Use the current editor (including unsaved changes). The host alone resolves
// targets and checks the file type before handing a link to Obsidian.
export async function showOutgoing(plugin:Plugin,frame:BoardFrame,board:TFile) {
  const {links}=await frame.query({action:"outgoing"});
  if(!links?.length){new Notice("这张画板没有库内链接。");return;}
  const items=[...new Set(links.map(row=>row.target))].map(link=>{
    const target=resolveNote(plugin,board,link);
    const path=target&&canOpenInVault(target.file.extension)?target.file.path+target.subpath:undefined;
    return {link,path};
  });
  const picker=new class extends FuzzySuggestModal<typeof items[number]>{
    getItems(){return items;}
    getItemText({link,path}:typeof items[number]){
      return path?(link===path?link:link+" → "+path):link+" · 未找到或无法在库内打开";
    }
    renderSuggestion(match:Parameters<FuzzySuggestModal<typeof items[number]>["renderSuggestion"]>[0],el:HTMLElement){
      super.renderSuggestion(match,el);
      const {path}=match.item;
      if(path)el.onmouseover=event=>plugin.app.workspace.trigger("hover-link",{
        event,source:"map-it-out",hoverParent:this,targetEl:el,linktext:path,sourcePath:board.path,
      });
    }
    onChooseItem({link}:typeof items[number]){
      void openNote(plugin,board,link).catch(error=>new Notice(String(error)));
    }
  }(plugin.app);
  picker.setPlaceholder("搜索这张画板的出链，回车打开");
  frame.iframe.blur();
  picker.open();
}
