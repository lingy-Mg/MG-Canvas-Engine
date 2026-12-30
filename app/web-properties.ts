import {htmlPath} from "../core/web.ts";
import {attachmentSizeLabel} from "../features/attachments.ts";
import {MAX_TOTAL_ASSET_BYTES} from "../features/image-assets.ts";
import {defaultEntry,mergeWebFiles,readWeb,type WebObject,type WebDraft,type WebResource} from "../features/web-component.ts";
import type {AssetVault} from "../features/image-assets.ts";
import {tr} from "./i18n.ts";
import {droppedWebData,webFiles,type WebDrop} from "./web-files.ts";
import type {HtmlSource} from "./web-source.ts";

export type WebActions={
  allowFiles?:boolean;
  vault:()=>AssetVault;
  editSource:(source:HtmlSource)=>void;
  save:(draft:WebDraft)=>void;
  play:()=>void;
  program?:{number:string;open:()=>void};
  home:()=>void;
  notify:(message:string)=>void;
};
function element<K extends keyof HTMLElementTagNameMap>(tag:K,text=""){
  const e=document.createElement(tag);e.textContent=text;return e;
}
function button(label:string,click:()=>void){
  const b=element("button",label);b.type="button";b.onclick=click;return b;
}

export function webProperties(item:WebObject,actions:WebActions){
  const root=element("div"),tabs=element("div"),status=element("output"),controls=element("div");
  root.className="web-properties";tabs.className="web-tabs";controls.className="web-row";
  const source=item.web;
  const url=element("input"),entry=element("select"),list=element("div");
  url.type="url";url.placeholder="https://";url.autocomplete="off";
  url.setAttribute("aria-label",tr("导航链接"));
  entry.setAttribute("aria-label",tr("入口页"));list.className="web-files";
  // vault.get copies the entire asset. Resolve HTML only on explicit edit.
  function readValue(){
    const draft=readWeb(item,actions.vault());
    return "value" in draft?draft.value:"";
  }
  if(source.kind==="url")url.value=readValue();
  let pending:File|undefined;
  const path=()=>pending?pending.name:source.kind==="html"?source.path:undefined;
  const files:readonly WebResource[]=source.kind==="project"?source.files:[];
  let mode=source.kind==="empty"?"url":source.kind,reading=false;
  const views={url:element("div"),html:element("div"),project:element("div")};
  const labels={url:tr("网址"),html:tr("HTML 文件"),project:tr("项目文件")};
  function fail(error:unknown){
    status.textContent=error instanceof Error?error.message:String(error);
  }
  function save(draft:WebDraft){
    if(!root.isConnected)return;
    const panel=root.closest("#mind-quick-panel"),scroll=list.scrollTop;
    try{
      actions.save(draft);status.replaceChildren();
      const next=panel?.querySelector<HTMLElement>(".web-files");
      if(next&&scroll)next.scrollTop=scroll;
    }catch(error){fail(error);}
  }
  const apply=button(tr("应用到画布"),async()=>{
    if(mode==="url")return save({kind:"url",value:url.value});
    if(mode!=="html"||!pending)return;
    const file=pending;
    apply.disabled=edit.disabled=true;
    status.textContent=tr("正在读取文件…");
    try{
      const value=await file.text();
      if(file===pending&&mode==="html")save({kind:"html",path:file.name,value});
    }catch(error){if(file===pending&&mode==="html")fail(error);}
    finally{apply.disabled=edit.disabled=false;}
  });
  function choose(key:keyof typeof views){
    mode=key;status.textContent="";
    for(const [name,pane] of Object.entries(views))pane.hidden=name!==key;
    for(const b of tabs.children)b.setAttribute("aria-pressed",String((b as HTMLElement).dataset.mode===key));
    apply.hidden=key==="project"||key==="html"&&!pending;
  }
  for(const key of Object.keys(labels) as (keyof typeof views)[]){
    const b=button(labels[key],()=>choose(key));b.dataset.mode=key;tabs.append(b);
  }
  function picker(title:string,kind:"folder"|"files"|"html"){
    if(actions.allowFiles===false){const placeholder=element("button");placeholder.hidden=true;return placeholder;}
    const input=element("input");input.type="file";input.hidden=true;
    if(kind==="html")input.accept=".htm,.html";
    else input.multiple=true;
    if(kind==="folder")input.webkitdirectory=true;
    input.onchange=async()=>{
      const selected=Array.from(input.files??[]);input.value="";
      if(!selected.length)return;
      try{
        if(kind==="html"){
          if(selected[0].size>MAX_TOTAL_ASSET_BYTES)throw new Error(tr("网页文件合计超过画板的 48 MiB 上限。"));
          if(!htmlPath(selected[0].name))throw new Error(tr("请选择 .html 或 .htm 文件。"));
          pending=selected[0];showFile();choose("html");
        }
        else await add({files:selected,roots:[]});
      }catch(error){fail(error);}
    };
    root.append(input);
    return button(title,()=>input.click());
  }
  async function add(drop:WebDrop){
    if(reading)return;
    reading=true;status.textContent=tr("正在读取文件…");
    try{
      const incoming=await webFiles(drop,files.length>0);
      if(!incoming||!root.isConnected)return;
      // Dropping a missing stylesheet or an image directory beside a single
      // page upgrades it to a project without discarding that page.
      const prior=source.kind==="html"&&!incoming.some(f=>htmlPath(f.path))?
        [{path:source.path??"index.html",assetId:item.assetId}]:files;
      const merged=mergeWebFiles(prior,incoming);
      const commit=()=>save({kind:"project",entry:defaultEntry(merged.files,entry.value),files:merged.files});
      if(merged.conflicts.length){
        status.replaceChildren(element("span",tr("已有同路径文件")+ " · "+merged.conflicts[0]),
          button(tr("替换同名文件"),commit),button(tr("取消"),()=>status.replaceChildren()));
      }else commit();
    }catch(error){fail(error);}
    finally{reading=false;}
  }
  url.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing){e.preventDefault();apply.click();}};
  views.url.append(element("label",tr("导航链接")),url);
  const info=element("div"),name=element("span"),size=element("small"),row=element("div");
  const pick=picker(tr("选择 HTML 文件"),"html");
  const reset=button("×",()=>{pending=undefined;showFile();choose("html");});
  reset.title=tr("取消选择文件");reset.setAttribute("aria-label",reset.title);
  const edit=button(tr("编辑源码"),()=>{
    const file=pending,singlePath=path(),existing=!file&&source.kind==="html";
    actions.editSource({
      name:singlePath??"index.html",existing,
      read:()=>file?file.text():existing?readValue():"",
      apply:value=>actions.save({kind:"html",path:singlePath,value}),
    });
  });
  edit.setAttribute("aria-haspopup","dialog");edit.title=tr("全屏编辑源码");
  function showFile(){
    const hasFile=!!pending||source.kind==="html";
    info.hidden=!hasFile;reset.hidden=!pending;
    pick.textContent=hasFile?tr("更换文件"):tr("选择 HTML 文件");
    if(!hasFile)return;
    name.textContent=name.title=path()??"index.html";
    const meta=actions.vault().metadata(item.assetId);
    const bytes=pending?.size??(meta&&"byteLength" in meta?meta.byteLength:undefined);
    size.textContent=bytes===undefined?"":attachmentSizeLabel(bytes);
  }
  info.className="web-html-info";row.className="web-row";
  info.append(name,size,reset);row.append(pick,edit);views.html.append(info,row);showFile();
  const filesBar=element("div");filesBar.className="web-row";
  filesBar.append(picker(tr("导入文件夹"),"folder"),picker(tr("添加多个文件"),"files"));
  const current=source.kind==="project"?source.entry:"";
  entry.add(new Option(tr("选择入口页"),""));entry.options[0].disabled=true;
  for(const f of files)if(htmlPath(f.path))entry.add(new Option(f.path,f.path));
  entry.value=current;entry.disabled=entry.length===1;
  entry.onchange=()=>save({kind:"project",entry:entry.value,files});
  const zone=element("div");zone.className="web-drop";zone.setAttribute("aria-label",tr("项目文件"));
  if(actions.allowFiles!==false)zone.append(element("span",tr("拖入文件或文件夹以添加")+" · "+files.length));
  zone.append(list);
  zone.ondragover=zone.ondragenter=e=>{
    e.preventDefault();e.stopPropagation();
    if(e.dataTransfer){e.dataTransfer.dropEffect="copy";zone.classList.add("over");}
  };
  zone.ondragleave=e=>{if(!zone.contains(e.relatedTarget as Node|null))zone.classList.remove("over");};
  zone.ondrop=e=>{
    e.preventDefault();e.stopPropagation();zone.classList.remove("over");
    if(e.dataTransfer)void add(droppedWebData(e.dataTransfer));
  };
  for(const f of files){
    const row=element("div"),path=element("span",f.path);
    path.title=f.path;row.classList.toggle("entry",current===f.path);
    const remove=button("×",()=>{
      const next=files.filter(other=>other!==f);
      const nextEntry=current===f.path?"":current;
      save({kind:"project",entry:nextEntry,files:next});
      if(current===f.path&&!root.isConnected)actions.notify(tr("已删除入口页，请另选入口或撤销。"));
    });
    remove.title=tr("删除文件")+" · "+f.path;remove.setAttribute("aria-label",remove.title);
    row.append(path);if(actions.allowFiles!==false)row.append(remove);list.append(row);
  }
  views.project.append(filesBar,element("label",tr("入口页")),entry,zone);
  if(source.kind!=="empty"&&(source.kind!=="project"||source.entry)){
    controls.append(button(tr("操作网页"),actions.play),button(tr("回到首页"),actions.home));
  }
  status.setAttribute("role","status");apply.className="web-apply";
  root.append(element("strong",tr("内容来源")),tabs,views.url,views.html,views.project,apply,status,controls);
  if(actions.program){
    const row=element("div"),id=element("code",actions.program.number);
    row.className="web-row";
    id.title='canvas.get("'+actions.program.number+'")';
    row.append(id,button(tr("网页事件")+" · F4",actions.program.open));
    root.append(row);
  }
  choose(mode);
  return root;
}
