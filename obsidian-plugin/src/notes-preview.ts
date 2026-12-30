import {ViewPlugin} from "@codemirror/view";
import {editorInfoField, MarkdownRenderChild, Notice, type TFile} from "obsidian";
import type MapItOut from "./main.ts";
import {BoardFrame} from "./frame.ts";
import {readBoard} from "./storage.ts";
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
  const {vault,workspace}=plugin.app;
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
  const dark=()=>doc.body.classList.contains("theme-dark");
  const open=()=>void workspace.getLeaf("tab").openFile(file,subpath?{eState:{subpath}}:undefined)
    .catch(error=>new Notice(String(error)));
  button.onclick=event=>{event.stopPropagation();open();};
  let frame:BoardFrame|undefined, revision=0, visible=false, stale=false;
  let timer:ReturnType<typeof setTimeout>|undefined;
  function release() {
    clearTimeout(timer);
    revision++;
    frame?.destroy();
    frame=undefined;
    surface.replaceChildren();
    status.replaceChildren();
  }
  async function render() {
    release();
    if(!visible)return;
    stale=false;
    const current=revision;
    const fail=(message:string)=>{
      if(current!==revision)return;
      const retry=doc.createElement("button");
      retry.type="button";
      retry.textContent="重试";
      retry.onclick=event=>{event.stopPropagation();if(current===revision)void render();};
      status.replaceChildren(message,retry);
    };
    try {
      const data=await readBoard(vault,file);
      if(current!==revision||!visible)return;
      frame=new BoardFrame(surface,data,{
        workbench:plugin.workbench,
        title:file.basename+subpath, dark:dark(), preview:true, objectId,
        onOpen:open, onError:fail, onStartupIssue:fail,
        onReady:()=>{if(current===revision)status.replaceChildren();},
      });
    } catch(error) {
      fail("无法预览画板 · "+String(error));
    }
  }
  const observer=new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting;
    clearTimeout(timer);
    if(visible){if(!frame||stale)void render();}
    else timer=setTimeout(release,1000);
  },{rootMargin:"150px"});
  observer.observe(container);
  const change=vault.on("modify",target=>{
    if(target!==file)return;
    stale=true;
    if(!visible)return;
    clearTimeout(timer);
    timer=setTimeout(render,500);
  });
  const theme=workspace.on("css-change",()=>frame?.theme(dark()));
  return ()=>{
    visible=false;
    observer.disconnect();
    vault.offref(change);
    workspace.offref(theme);
    button.onclick=null;
    release();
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
    function attach(embed:HTMLElement){
      if(mounted.has(embed)||!root.contains(embed))return;
      const src=embed.getAttribute("src")!;
      const target=resolve(src,view.state.field(editorInfoField,false)?.file?.path??"");
      if(!target)return;
      const original=Array.from(embed.childNodes);
      const container=create(embed,target);
      embed.classList.remove("file-embed");
      embed.replaceChildren(container);
      mounted.set(embed,{src,container,restore(){
        destroy(container);
        if(embed.contains(container)){
          embed.classList.add("file-embed");
          embed.replaceChildren(...original);
        }
        mounted.delete(embed);
      }});
    }
    function scan(node:HTMLElement){
      if(node.matches(selector))attach(node);
      node.querySelectorAll<HTMLElement>(selector).forEach(attach);
    }
    const observer=new MutationObserver(records=>{
      for(const [embed,entry] of mounted)
        if(!root.contains(entry.container)||embed.getAttribute("src")!==entry.src)entry.restore();
      for(const record of records){
        if(record.type==="attributes"){
          const embed=record.target as HTMLElement;
          const entry=mounted.get(embed);
          if(entry)sizePreview(entry.container,embed);
          else if(record.attributeName==="src")scan(embed);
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
