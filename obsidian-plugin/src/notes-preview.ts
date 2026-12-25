import {ViewPlugin} from "@codemirror/view";
import {editorInfoField, MarkdownRenderChild, Notice, type TFile} from "obsidian";
import type MapItOut from "./main.ts";
import {BoardFrame} from "./frame.ts";
import {readBoard} from "./storage.ts";

// Reading view and Live Preview own different DOM trees, but share the same
// read-only viewer. Never keep a workbench alive for every embed in a long note.
function mountPreview(plugin:MapItOut, container:HTMLElement, file:TFile) {
  const {vault,workspace}=plugin.app;
  const doc=container.ownerDocument;
  const surface=doc.createElement("span"), button=doc.createElement("button");
  container.className="mg-board-embed";
  surface.className="mg-board-preview";
  button.className="mg-board-open";
  button.type="button";
  button.textContent="打开画板 · "+file.basename;
  const status=doc.createElement("span");
  status.className="mgc-status is-warning";
  status.setAttribute("role","status");
  container.append(surface,button,status);
  const dark=()=>doc.body.classList.contains("theme-dark");
  const open=()=>void workspace.getLeaf("tab").openFile(file).catch(error=>new Notice(String(error)));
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
        title:file.basename, dark:dark(), preview:true,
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
  function create(doc:Document,file:TFile) {
    const container=doc.createElement("span");
    previews.set(container,mountPreview(plugin,container,file));
    return container;
  }
  function destroy(container:HTMLElement) {
    previews.get(container)?.();
    previews.delete(container);
  }
  plugin.register(()=>{for(const element of previews.keys())destroy(element);});
  function resolve(link:string,source:string) {
    const path=link.split("|",1)[0].trim();
    if(!/\.mgcanvas$/i.test(path))return;
    const file=plugin.app.metadataCache.getFirstLinkpathDest(path,source);
    if(file?.extension==="mgcanvas")return file;
  }
  plugin.registerMarkdownPostProcessor((el,ctx)=>{
    for(const embed of el.querySelectorAll<HTMLElement>(".internal-embed[src]")){
      const file=resolve(embed.getAttribute("src")!,ctx.sourcePath);
      if(!file)continue;
      const container=create(el.ownerDocument,file);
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
      const file=resolve(src,view.state.field(editorInfoField,false)?.file?.path??"");
      if(!file)return;
      const original=Array.from(embed.childNodes);
      const container=create(root.ownerDocument,file);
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
        if(record.type==="attributes")scan(record.target as HTMLElement);
        for(const node of record.addedNodes)if(node.nodeType===1)scan(node as HTMLElement);
      }
    });
    observer.observe(root,{childList:true,subtree:true,attributes:true,attributeFilter:["src"]});
    scan(root);
    return {destroy(){
      observer.disconnect();
      for(const entry of mounted.values())entry.restore();
    }};
  }));
}
