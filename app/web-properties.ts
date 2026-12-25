import {htmlPath} from "../core/web.ts";
import {MAX_TOTAL_ASSET_BYTES} from "../features/image-assets.ts";
import {defaultEntry,mergeWebFiles,readWeb,type WebObject,type WebDraft,type WebResource} from "../features/web-component.ts";
import type {AssetVault} from "../features/image-assets.ts";
import {tr} from "./i18n.ts";
import {droppedWebData,webFiles,type WebDrop} from "./web-files.ts";

export type WebActions={
  vault:()=>AssetVault;
  save:(draft:WebDraft)=>void;
  play:()=>void;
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
  const source=readWeb(item,actions.vault());
  const url=element("input"),html=element("textarea"),entry=element("select"),list=element("div");
  url.type="url";url.placeholder="https://";url.autocomplete="off";
  html.spellcheck=false;html.rows=8;html.placeholder="<html>…</html>";
  url.setAttribute("aria-label",tr("导航链接"));html.setAttribute("aria-label",tr("HTML 代码"));
  entry.setAttribute("aria-label",tr("入口页"));list.className="web-files";
  if(source.kind==="url")url.value=source.value;
  if(source.kind==="html")html.value=source.value;
  let singlePath=source.kind==="html"?source.path:undefined;
  const files:readonly WebResource[]=source.kind==="project"?source.files:[];
  let mode=source.kind==="empty"?"url":source.kind,reading=false;
  const views={url:element("div"),html:element("div"),project:element("div")};
  const labels={url:tr("网址"),html:tr("HTML 代码"),project:tr("项目文件")};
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
  const apply=button(tr("应用到画布"),()=>{
    if(mode==="html")save({kind:"html",path:singlePath,value:html.value});
    else if(mode==="url")save({kind:"url",value:url.value});
  });
  function choose(key:keyof typeof views){
    mode=key;status.textContent="";
    for(const [name,pane] of Object.entries(views))pane.hidden=name!==key;
    for(const b of tabs.children)b.setAttribute("aria-pressed",String((b as HTMLElement).dataset.mode===key));
    apply.hidden=key==="project";
  }
  for(const key of Object.keys(labels) as (keyof typeof views)[]){
    const b=button(labels[key],()=>choose(key));b.dataset.mode=key;tabs.append(b);
  }
  function picker(title:string,kind:"folder"|"files"|"html"){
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
          html.value=await selected[0].text();
          singlePath=htmlPath(selected[0].name)?selected[0].name:undefined;
          html.focus();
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
  views.html.append(html,picker(tr("选择 HTML 文件"),"html"));
  const filesBar=element("div");filesBar.className="web-row";
  filesBar.append(picker(tr("导入文件夹"),"folder"),picker(tr("添加多个文件"),"files"));
  const current=source.kind==="project"?source.entry:"";
  entry.add(new Option(tr("选择入口页"),""));entry.options[0].disabled=true;
  for(const f of files)if(htmlPath(f.path))entry.add(new Option(f.path,f.path));
  entry.value=current;entry.disabled=entry.length===1;
  entry.onchange=()=>save({kind:"project",entry:entry.value,files});
  const zone=element("div");zone.className="web-drop";zone.setAttribute("aria-label",tr("项目文件"));
  zone.append(element("span",tr("拖入文件或文件夹以添加")+" · "+files.length),list);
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
    row.append(path,remove);list.append(row);
  }
  views.project.append(filesBar,element("label",tr("入口页")),entry,zone);
  if(source.kind!=="empty"&&(source.kind!=="project"||source.entry)){
    controls.append(button(tr("操作网页"),actions.play),button(tr("回到首页"),actions.home));
  }
  status.setAttribute("role","status");apply.className="web-apply";
  root.append(element("strong",tr("内容来源")),tabs,views.url,views.html,views.project,apply,status,controls);
  choose(mode);
  return root;
}
