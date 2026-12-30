import {ViewPlugin} from "@codemirror/view";
import {editorInfoField, MarkdownRenderChild, Notice, type TFile} from "obsidian";
import type MapItOut from "./main.ts";
import {BoardFrame} from "./frame.ts";
import {openBoard} from "./open-board.ts";
import {watchPreview} from "./preview-pool.ts";
import {boardEmbedSize,boardEmbedTarget} from "./preview-model.ts";

type Preview={file:TFile,objectId?:string};

function sizePreview(container:HTMLElement,embed:HTMLElement) {
  const size=boardEmbedSize(embed.getAttribute("width"),embed.getAttribute("height"));
  container.toggleAttribute("data-sized",!!size);
  container.style.width=size?size.width+"px":"";
  container.style.setProperty("--mg-preview-height",size?.height?size.height+"px":"");
}

// Reading view and Live Preview own different DOM trees, but share the same
// read-only viewer. Never keep a workbench alive for every embed in a long note.
export function mountPreview(plugin:MapItOut, container:HTMLElement, {file,objectId}:Preview) {
  const doc=container.ownerDocument;
  const surface=doc.createElement("span"), button=doc.createElement("button");
  container.className="mg-board-embed";
  surface.className="mg-board-preview";
  button.className="mg-board-open";
  button.type="button";
  button.textContent="打开画板 · "+file.basename;
  const subpath=objectId?"#^"+objectId:"";
  button.title=file.path+subpath;
  const status=doc.createElement("span");
  status.className="mgc-status is-warning";
  status.setAttribute("role","status");
  container.append(surface,button,status);
  const dark=()=>container.ownerDocument.body.classList.contains("theme-dark");
  const open=(newTab=false)=>void openBoard(plugin.app,file,subpath,newTab)
    .catch(error=>new Notice(String(error)));
  button.onclick=event=>{event.stopPropagation();open(event.ctrlKey||event.metaKey);};
  let frame:BoardFrame|undefined;
  const dispose=watchPreview(plugin,container,file,{
    clear(){
      frame?.destroy();
      frame=undefined;
      surface.replaceChildren();
      status.replaceChildren();
    },
    theme:()=>frame?.theme(dark()),
    error(message,again){
      const retry=container.ownerDocument.createElement("button");
      retry.type="button";
      retry.textContent="重试";
      retry.onclick=event=>{event.stopPropagation();again();};
      status.replaceChildren(message,retry);
    },
    start(data,ready,issue,interrupted){
      const title=file.basename+subpath;
      const shown=()=>{status.replaceChildren();ready();};
      if(frame?.refreshPreview(data,title,shown,issue,interrupted))return;
      frame?.destroy();
      frame=new BoardFrame(surface,data,{
        workbench:plugin.workbench,
        title, dark:dark(), preview:true, objectId,
        onOpen:()=>open(), onError:issue,
        // BoardFrame destroys itself before reporting a fatal startup
        // error. A live frame may only be slow in a hidden tab.
        onStartupIssue:message=>issue(message,frame&&!frame.disposed),
        onReady:shown, onInterrupted:interrupted,
      });
    },
  });
  return ()=>{
    button.onclick=null;
    dispose();
  };
}

export function registerNotes(plugin:MapItOut) {
  const previews=new Map<HTMLElement,()=>void>();
  function create(embed:HTMLElement,target:Preview) {
    const container=embed.ownerDocument.createElement("span");
    sizePreview(container,embed);
    previews.set(container,mountPreview(plugin,container,target));
    return container;
  }
  function destroy(container:HTMLElement) {
    previews.get(container)?.();
    previews.delete(container);
  }
  plugin.register(()=>{for(const element of previews.keys())destroy(element);});
  function resolve(link:string,source:string):Preview|undefined {
    const target=boardEmbedTarget(link);
    if(!target)return;
    const file=plugin.app.metadataCache.getFirstLinkpathDest(target.path,source);
    if(file?.extension==="mgcanvas")return {file,objectId:target.objectId};
  }
  plugin.registerMarkdownPostProcessor((el,ctx)=>{
    if(el.closest(".mgc-live-reader, .mgc-live-content"))return;
    for(const embed of el.querySelectorAll<HTMLElement>(".internal-embed[src]")){
      const target=resolve(embed.getAttribute("src")!,ctx.sourcePath);
      if(!target)continue;
      const container=create(embed,target);
      embed.replaceWith(container);
      const child=new MarkdownRenderChild(container);
      child.register(()=>destroy(container));
      ctx.addChild(child);
    }
  });

  // Live Preview owns the widget and decides when to reveal its Markdown.
  // Change only the contents of a rendered generic file, never editor text.
  plugin.registerEditorExtension(ViewPlugin.define(view=>{
    const root=view.contentDOM;
    const selector=".internal-embed.file-embed[src]";
    const mounted=new Map<HTMLElement,{src:string,container:HTMLElement,restore:()=>void}>();
    const removed=new WeakMap<HTMLElement,()=>void>();
    function attach(embed:HTMLElement){
      if(mounted.has(embed)||!root.contains(embed))return;
      const src=embed.getAttribute("src")!;
      const target=resolve(src,view.state.field(editorInfoField,false)?.file?.path??"");
      if(!target)return;
      const original=Array.from(embed.childNodes);
      const container=create(embed,target);
      embed.classList.remove("file-embed");
      embed.replaceChildren(container);
      function restore(){
        destroy(container);
        removed.delete(container);
        if(embed.contains(container)){
          embed.classList.add("file-embed");
          embed.replaceChildren(...original);
        }
        mounted.delete(embed);
      }
      mounted.set(embed,{src,container,restore});
      removed.set(container,restore);
    }
    function scan(node:HTMLElement){
      if(node.matches(selector))attach(node);
      node.querySelectorAll<HTMLElement>(selector).forEach(attach);
    }
    const observer=new MutationObserver(records=>{
      for(const record of records){
        if(record.type==="attributes"){
          const embed=record.target as HTMLElement;
          const entry=mounted.get(embed);
          if(record.attributeName==="src"){
            if(entry&&embed.getAttribute("src")!==entry.src)entry.restore();
            if(embed.matches(selector))attach(embed);
          }else if(entry)sizePreview(entry.container,embed);
        }
        // Ordinary text edits should not rescan every mounted preview.
        for(const node of record.removedNodes){
          if(node.nodeType!==1||root.contains(node))continue;
          removed.get(node as HTMLElement)?.();
          (node as HTMLElement).querySelectorAll<HTMLElement>(".mg-board-embed")
            .forEach(container=>removed.get(container)?.());
        }
        for(const node of record.addedNodes)if(node.nodeType===1)scan(node as HTMLElement);
      }
    });
    observer.observe(root,{childList:true,subtree:true,attributes:true,attributeFilter:["src","width","height"]});
    scan(root);
    return {destroy(){
      observer.disconnect();
      for(const entry of mounted.values())entry.restore();
    }};
  }));
}
