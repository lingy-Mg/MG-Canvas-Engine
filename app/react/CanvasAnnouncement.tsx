import {autoPopup} from "../popovers.ts";
import {localized,tr} from "../i18n.ts";
import {memo,useEffect,useLayoutEffect,useRef,useState} from "react";
import {copyThroughEvent} from "../selection-clipboard.ts";
import {isMacApp,writeNativeText} from "../native-clipboard.ts";
import {isAndroidApp} from "../android-files.ts";
import type announcements from "../announcements.json";
import links from "../desktop-links.json";
import {HeaderGlyph} from "./GlyphLibrary.tsx";
import {AnnouncementCommunity,qqGroup,type Channel} from "./AnnouncementCommunity.tsx";

const resources=localized(()=>([
  ["home",tr("项目主页"),"code"],
  ["releases",tr("版本下载"),"import"],
  ["guide",tr("使用指南"),"document"],
] as const));

function highlight(text:string,search:string){
  const start=search?text.toLowerCase().indexOf(search):-1;
  if(start<0)return text;
  const end=start+search.length;
  return <>{text.slice(0,start)}<mark>{text.slice(start,end)}</mark>{text.slice(end)}</>;
}

const UpdateLog=memo(function UpdateLog({hidden}:{hidden:boolean}){
  const [data,setData]=useState<typeof announcements|null>();
  const [query,setQuery]=useState("");
  const input=useRef<HTMLInputElement>(null);
  useEffect(()=>{
    let mounted=true;
    void import("../announcements.json").then(({default:next})=>{if(mounted)setData(next);},()=>{if(mounted)setData(null);});
    return ()=>{mounted=false;};
  },[]);
  if(!data)return <p hidden={hidden} role="status">{data===null?tr("更新日志未能加载，请重新打开公告"):tr("正在加载更新日志…")}</p>;
  const updates=data.pending.length?[{version:"",title:tr("近期改动"),changes:data.pending},...data.history]:data.history;
  const search=query.trim().toLowerCase();
  const matches=(value:string)=>value.toLowerCase().includes(search);
  const results=updates.flatMap(({version,title,changes})=>{
    const label=version?"v"+version:tr("待发布");
    const items=matches(label)||matches(title)?changes:changes.filter(matches);
    return items.length?[{version,label,title,items}]:[];
  });
  return <section hidden={hidden} className="announcement-log" aria-labelledby="announcement-log-title">
    <div className="announcement-log-heading">
      <h3 id="announcement-log-title"><HeaderGlyph name="history"/>{tr("更新日志")}</h3>
      <div className="announcement-search">
        <HeaderGlyph name="search"/>
        <input ref={input} type="search" autoComplete="off" aria-label={tr("搜索更新日志")} placeholder={tr("版本号或关键词")}
          value={query} onChange={e=>setQuery(e.target.value)}/>
        {query&&<button type="button" className="icon-button" aria-label={tr("清空搜索")} onClick={()=>{
          setQuery("");input.current?.focus();
        }}><HeaderGlyph name="close"/></button>}
      </div>
    </div>
    <div className="announcement-entries" key={search}>
      {!results.length&&<p role="status">{tr("没有匹配的更新")}</p>}
      {results.map(({version,label,title,items},index)=>
        <details key={version} open={index===0}>
          <summary>
            <span>{highlight(label,search)}</span>
            <strong>{highlight(title,search)}</strong>
            <HeaderGlyph name="chevron"/>
          </summary>
          <ul>{items.map(change=><li key={change}>{highlight(change,search)}</li>)}</ul>
        </details>
      )}
    </div>
  </section>;
});

type Props={
  embedded:boolean;
  openLink?:(key:keyof typeof links,url:string)=>void|Promise<void>;
};

function AnnouncementBody({embedded,openLink}:Props){
  const [zoom,setZoom]=useState<Channel|null>(null);
  const body=useRef<HTMLDivElement>(null);
  const beforeZoom=useRef(0);
  const [copied,setCopied]=useState("");
  const [error,setError]=useState("");
  useEffect(()=>{
    if(!copied)return;
    const timer=setTimeout(()=>setCopied(""),2000);
    return ()=>clearTimeout(timer);
  },[copied]);
  async function copy(value:string){
    setError("");
    try{
      if(isAndroidApp()||isMacApp())await writeNativeText(value);
      else if(embedded||!navigator.clipboard?.writeText)copyThroughEvent({text:value});
      else await navigator.clipboard.writeText(value);
      setCopied(value);
    }catch{
      setCopied("");
      setError(tr("复制失败，请手动复制 ")+value);
    }
  }
  async function visit(key:keyof typeof links){
    setError("");
    try{
      if(openLink)await openLink(key,links[key]);
      else window.open(links[key],"_blank","noopener,noreferrer");
    }catch{
      setError(tr("无法打开浏览器，请复制链接后访问 ")+links[key]);
    }
  }
  function changeZoom(next:Channel|null){
    if(next)beforeZoom.current=body.current!.scrollTop;
    setError("");
    setZoom(next);
  }
  useLayoutEffect(()=>{
    body.current!.scrollTop=zoom?0:beforeZoom.current;
  },[zoom]);
  return <div ref={body} className="announcement-body" data-zoom={zoom||undefined} onKeyDown={event=>{
    if(zoom&&event.key==="Escape"&&!event.nativeEvent.isComposing&&event.keyCode!==229){
      event.preventDefault();changeZoom(null);
    }
  }}>
      <div hidden={!!zoom} className="announcement-links" role="group" aria-label={tr("项目链接")}>
        {resources.map(([key,label,glyph])=>{
          const url=links[key],done=copied===url,name=key==="home"?"GitHub "+label:label;
          return <div className="announcement-link" key={key}>
            <button type="button" className="flat" aria-label={name} title={url} onClick={()=>void visit(key)}>
              <HeaderGlyph name={glyph}/>{label}
            </button>
            <button type="button" className="icon-button" aria-label={(done?tr("已复制{name}链接"):tr("复制{name}链接")).replace("{name}",name)}
              title={done?tr("已复制"):tr("复制链接")} onClick={()=>void copy(url)}>
              <HeaderGlyph name={done?"check":"copy"}/>
            </button>
          </div>;
        })}
      </div>
      <AnnouncementCommunity zoom={zoom} onZoom={changeZoom}
        copied={copied===qqGroup} copy={()=>void copy(qqGroup)}/>
      <div className="announcement-feedback" role="status">{copied&&(copied===qqGroup?tr("已复制群号"):tr("已复制链接"))}</div>
      <div className="announcement-error" role="alert">{error}</div>
      <UpdateLog hidden={!!zoom}/>
  </div>;
}

export function CanvasAnnouncement(props:Props){
  const [open,setOpen]=useState(false);
  return <>
    <button type="button" id="desktop-announcement-toggle" className="workspace-command" data-canvas-bottom
      aria-label={tr("公告")} title={tr("公告 · 更新日志、项目链接与微信和 QQ 交流群")} aria-expanded={open}
      aria-controls="desktop-announcement" popoverTarget="desktop-announcement">
      <HeaderGlyph name="megaphone"/>
    </button>
    <section id="desktop-announcement" className="workspace-overlay" aria-labelledby="announcement-title" {...autoPopup}
      onKeyDown={event=>event.stopPropagation()}
      onToggleCapture={event=>{if(event.target===event.currentTarget)setOpen(event.newState==="open");}}>
      <div className="overlay-heading">
        <h2 id="announcement-title"><HeaderGlyph name="megaphone"/>{tr("公告")}</h2>
        <button className="icon-button overlay-close" type="button" aria-label={tr("关闭公告")}
          popoverTarget="desktop-announcement" popoverTargetAction="hide"><HeaderGlyph name="close"/></button>
      </div>
      {open&&<AnnouncementBody {...props}/>}
    </section>
  </>;
}
