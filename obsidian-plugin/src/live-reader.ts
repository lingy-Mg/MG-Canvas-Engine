import {Component, MarkdownRenderer, MarkdownView, Notice, resolveSubpath, setIcon,
  type CachedMetadata, type Plugin, type TAbstractFile, type TFile} from "obsidian";
import {isId} from "../../core/id.ts";
import type {BoardFrame} from "./frame.ts";
import {noteTarget} from "./notes-model.ts";
import {openNote, resolveNote} from "./notes.ts";

type Target={file:TFile;subpath:string};

function readable(plugin:Plugin,{file,subpath}:Target){
  return file.extension==="md"&&plugin.app.vault.getFileByPath(file.path)===file&&
    noteTarget(file.path+subpath)===file.path+subpath;
}

// Use the original note's offsets, including CRLF. A missing section must
// never silently broaden the selection to the entire document.
function markdown(source:string,cache:CachedMetadata|null,subpath:string) {
  const range=subpath&&cache?resolveSubpath(cache,subpath):null;
  if(subpath&&!range)throw new Error("找不到引用的标题或块。可打开原文检查。");
  const start=range?.start.offset??0,end=range?.end?.offset??source.length;
  // A note can embed its own board. Show those embeds as ordinary links,
  // leaving examples inside code blocks and the note on disk untouched.
  let from=start,result="";
  for(const embed of cache?.embeds??[]){
    const at=embed.position.start.offset;
    if(at<from||at>=end||source[at]!=="!"||!/[.]mgcanvas(?:$|#|\|)/i.test(embed.link))continue;
    result+=source.slice(from,at);
    from=at+1;
  }
  return result+source.slice(from,end);
}

function readerPanel(panel:HTMLElement,close:()=>void){
  const root=panel.createEl("aside",{cls:"mgc-live-reader",attr:{"aria-label":"实时阅读笔记"}});
  const header=root.createDiv({cls:"mgc-live-header"});
  const back=header.createEl("button",{type:"button",attr:{"aria-label":"选择其他笔记"}});
  setIcon(back,"arrow-left");
  const title=header.createEl("strong");
  const open=header.createEl("button",{type:"button",text:"打开原文"});
  const dismiss=header.createEl("button",{type:"button",attr:{"aria-label":"关闭实时阅读"}});
  setIcon(dismiss,"x");
  dismiss.onclick=close;
  root.onkeydown=event=>{
    if(event.key!=="Escape"||event.isComposing||event.defaultPrevented)return;
    event.stopPropagation();
    event.preventDefault();
    close();
  };
  const body=root.createDiv({cls:"mgc-live-body",attr:{tabindex:"0"}});
  return {root,back,title,open,body};
}

type Panel=ReturnType<typeof readerPanel>;

// Let Obsidian render transclusions. Only track direct, rendered Markdown
// embeds for invalidation, never walk their links or read them here.
function embeddedNotes(plugin:Plugin,file:TFile,content:HTMLElement){
  const embedded=new Set<TAbstractFile>();
  for(const el of content.querySelectorAll<HTMLElement>(".internal-embed[src]")){
    if(el.parentElement?.closest(".internal-embed"))continue;
    const link=el.getAttribute("src")!.split("#",1)[0];
    const child=link&&plugin.app.metadataCache.getFirstLinkpathDest(link,file.path);
    if(child&&child!==file&&child.extension==="md")embedded.add(child);
  }
  return embedded;
}

function watchNote(plugin:Plugin,target:Target,ui:Panel,life:Component) {
  const {vault,workspace,metadataCache}=plugin.app;
  const {file,subpath}=target;
  const {body,title,open}=ui;
  let revision=0, rendered:Component|undefined;
  let timer:ReturnType<typeof setTimeout>|undefined;
  let path=file.path;
  let draft:MarkdownView|undefined,composing:Node|null=null;
  let embedded=new Set<TAbstractFile>();
  let displayed:{path:string;section:string}|undefined;
  function editing(){
    return draft?.file===file&&draft.containerEl.isConnected&&draft.getMode()==="source";
  }
  function message(text:string){
    displayed=undefined;
    embedded.clear();
    if(rendered)life.removeChild(rendered);
    rendered=undefined;
    body.empty();
    body.createDiv({cls:"mgc-live-message",text,attr:{role:"status"}});
  }
  function missing(){
    life.unload();
    open.disabled=true;
    body.setText("笔记已移除或不再可用。");
  }
  function refresh(data?:string,cache?:CachedMetadata,defer=false){
    clearTimeout(timer);
    const current=++revision;
    path=file.path;
    title.textContent=file.basename+subpath;
    title.title=path+subpath;
    if(!readable(plugin,target)){missing();return;}
    async function update(){
      let pending:Component|undefined;
      try{
        // Read the editor once after a burst. Do not apply offsets from a
        // previous save to a newer draft or display an unfinished IME clause.
        const view=editing()?draft:undefined;
        if(view&&composing&&view.contentEl.contains(composing))return;
        const text=view?view.editor.getValue():data??await vault.cachedRead(file);
        if(current!==revision||!body.isConnected)return;
        if(file.path!==path||!readable(plugin,target)){missing();return;}
        const section=markdown(text,view&&text!==data?null:cache??metadataCache.getFileCache(file),subpath);
        // Saving a draft or editing another heading can produce an identical
        // section. Preserve the rendered DOM, selection and child components.
        if(displayed?.path===path&&displayed.section===section)return;
        if(!section.trim()){message("这篇笔记暂无正文。");return;}
        pending=life.addChild(new Component());
        const content=body.ownerDocument.createElement("div");
        content.className="mgc-live-content markdown-rendered";
        await MarkdownRenderer.render(plugin.app,section,content,path,pending);
        if(current!==revision||!body.isConnected)return;
        if(file.path!==path||!readable(plugin,target)){missing();return;}
        embedded=embeddedNotes(plugin,file,content);
        for(const box of content.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))box.disabled=true;
        const position=body.scrollTop;
        if(rendered)life.removeChild(rendered);
        rendered=pending;
        pending=undefined;
        body.replaceChildren(content);
        body.scrollTop=position;
        displayed={path,section};
      }catch(error){
        if(current===revision)message(error instanceof Error?error.message:"笔记读取失败，请打开原文检查。");
      }finally{
        if(pending)life.removeChild(pending);
      }
    }
    if(data===undefined&&!defer)void update();
    else timer=setTimeout(update,120);
  }
  open.disabled=false;
  open.onclick=()=>{
    if(!readable(plugin,target)){missing();return;}
    void workspace.getLeaf("tab").openFile(file,{eState:{subpath}}).catch(error=>new Notice(String(error)));
  };
  body.onclick=event=>{
    const href=(event.target as Element)?.closest?.("a.internal-link")?.getAttribute("data-href");
    if(!href||event.defaultPrevented)return;
    event.preventDefault();
    event.stopPropagation();
    void openNote(plugin,file,href.startsWith("#")?file.path+href:href).catch(error=>new Notice(String(error)));
  };
  life.register(()=>{
    revision++;
    clearTimeout(timer);
    displayed=undefined;
    embedded.clear();
    draft=undefined;
    composing=null;
    body.onclick=null;
    open.onclick=null;
  });
  if(!subpath){
    life.registerDomEvent(body.ownerDocument,"compositionstart",event=>{composing=event.target as Node;},true);
    life.registerDomEvent(body.ownerDocument,"compositionend",event=>{
      const relevant=editing()&&draft?.contentEl.contains(composing??event.target as Node);
      composing=null;
      if(relevant)refresh(undefined,undefined,true);
    },true);
    life.registerEvent(workspace.on("editor-change",(editor,view)=>{
      if(view.file!==file||!(view instanceof MarkdownView)||editor!==view.editor)return;
      draft=view;
      refresh(undefined,undefined,true);
    }));
    life.registerEvent(workspace.on("layout-change",()=>{
      if(draft&&!editing()){draft=undefined;refresh();}
    }));
  }
  function invalidateEmbed(changed:TAbstractFile){
    if(!embedded.has(changed))return;
    // Nested Markdown changes without changing the parent source.
    displayed=undefined;
    refresh(undefined,undefined,true);
  }
  life.registerEvent(metadataCache.on("changed",(changed,text,cache)=>{
    if(changed===file)refresh(text,cache);
    else invalidateEmbed(changed);
  }));
  life.registerEvent(vault.on("rename",changed=>{
    if(changed===file||file.path!==path)refresh();
    else invalidateEmbed(changed);
  }));
  life.registerEvent(vault.on("delete",changed=>{
    if(changed===file||vault.getFileByPath(path)!==file)missing();
    else invalidateEmbed(changed);
  }));
  message("正在读取笔记…");
  refresh();
}

/** The host command is the only entry point. Board selection changes never
 * trigger a vault read. The rendered note stays entirely outside the iframe. */
export class LiveReader {
  private readonly plugin:Plugin;
  private readonly frame:BoardFrame;
  private revision=0;
  private panel?:Component;

  constructor(plugin:Plugin,frame:BoardFrame){
    this.plugin=plugin;
    this.frame=frame;
  }

  async open(board:TFile){
    const current=++this.revision;
    const {plugin,frame}=this;
    const {selection,links}=await frame.query({action:"selected-outgoing"});
    if(current!==this.revision)return;
    if(!Array.isArray(selection)||selection.length!==1||!isId(selection[0]))
      throw new Error("请选择一个含笔记链接的画板对象。");
    const {iframe}=frame,panel=iframe.parentElement;
    if(!panel||!iframe.isConnected||iframe.inert||plugin.app.vault.getFileByPath(board.path)!==board)return;
    const targets=new Map<string,Target>();
    for(const row of Array.isArray(links)?links:[]){
      if(row?.id!==selection[0]||typeof row.target!=="string")continue;
      const target=resolveNote(plugin,board,row.target);
      if(target&&readable(plugin,target))targets.set(target.file.path+target.subpath,target);
    }
    if(!targets.size)throw new Error("选中对象没有可以在当前库中阅读的 Markdown 笔记链接。");
    this.panel?.unload();
    const life=this.panel=new Component();
    life.load();
    const ui=readerPanel(panel,()=>{this.close();iframe.focus({preventScroll:true});});
    life.register(()=>ui.root.remove());
    let reading:Component|undefined;
    function show(target:Target){
      ui.back.hidden=targets.size===1;
      ui.open.hidden=false;
      reading=life.addChild(new Component());
      watchNote(plugin,target,ui,reading);
      ui.body.focus({preventScroll:true});
    }
    function choose(){
      if(reading)life.removeChild(reading);
      reading=undefined;
      ui.back.hidden=ui.open.hidden=true;
      ui.title.textContent="选择要阅读的笔记";
      ui.title.removeAttribute("title");
      ui.body.empty();
      for(const target of targets.values()){
        const text=target.file.path+target.subpath;
        const button=ui.body.createEl("button",{cls:"mgc-live-choice",type:"button",text});
        button.onclick=()=>show(target);
      }
      ui.body.querySelector("button")?.focus();
    }
    ui.back.onclick=choose;
    if(targets.size===1)show(targets.values().next().value!);
    else choose();
  }

  close(){
    this.revision++;
    this.panel?.unload();
    this.panel=undefined;
  }
}
