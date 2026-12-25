import {autoPopup} from "../popovers.ts";
import {localized,tr} from "../i18n.ts";
import {useEffect,useState} from "react";
import {copyThroughEvent} from "../selection-clipboard.ts";
import {isMacApp,writeNativeText} from "../native-clipboard.ts";
import {isAndroidApp} from "../android-files.ts";
import type announcements from "../announcements.json";
import links from "../desktop-links.json";
import {HeaderGlyph} from "./HeaderCanvasActions.tsx";
import {QqGroupCode} from "./QqGroupCode.tsx";

const group="1128143826";
const resources=localized(()=>([
  ["home",tr("项目主页"),"code"],
  ["releases",tr("版本下载"),"import"],
  ["guide",tr("使用指南"),"document"],
] as const));

function UpdateLog(){
  const [data,setData]=useState<typeof announcements|null>();
  useEffect(()=>{
    let mounted=true;
    void import("../announcements.json").then(({default:next})=>{if(mounted)setData(next);},()=>{if(mounted)setData(null);});
    return ()=>{mounted=false;};
  },[]);
  if(!data)return <p role="status">{data===null?tr("更新日志未能加载，请重新打开公告"):tr("正在加载更新日志…")}</p>;
  const updates=data.pending.length?[{version:"",title:tr("近期改动"),changes:data.pending},...data.history]:data.history;
  return <section className="announcement-log" aria-labelledby="announcement-log-title">
    <h3 id="announcement-log-title"><HeaderGlyph name="history"/>{tr("更新日志")}</h3>
    <div className="announcement-entries">
      {updates.map(({version,title,changes},index)=>
        <details key={version} open={index===0}>
          <summary>
            <span>{version?"v"+version:tr("待发布")}</span>
            <strong>{title}</strong>
            <HeaderGlyph name="chevron"/>
          </summary>
          <ul>{changes.map(change=><li key={change}>{change}</li>)}</ul>
        </details>
      )}
    </div>
  </section>;
}

export function CanvasAnnouncement({embedded,openLink}:{
  embedded:boolean;
  openLink?:(key:keyof typeof links,url:string)=>void|Promise<void>;
}){
  const [open,setOpen]=useState(false);
  const [showGroup,setShowGroup]=useState(false);
  const [copied,setCopied]=useState("");
  const [error,setError]=useState("");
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
  return <>
    <button type="button" id="desktop-announcement-toggle" className="workspace-command" data-canvas-bottom
      aria-label={tr("公告")} title={tr("公告 · 更新日志、项目链接与 QQ 交流群")} aria-expanded={open} aria-controls="desktop-announcement"
      popoverTarget="desktop-announcement">
      <HeaderGlyph name="megaphone"/>
    </button>
    <section id="desktop-announcement" className="workspace-overlay" aria-labelledby="announcement-title" {...autoPopup}
      onToggleCapture={event=>{
        if(event.target!==event.currentTarget)return;
        setOpen(event.newState==="open");
        setShowGroup(false);
        setCopied("");
        setError("");
      }}>
      <div className="overlay-heading">
        <h2 id="announcement-title"><HeaderGlyph name="megaphone"/>{tr("公告")}</h2>
        <button type="button" className="flat announcement-qq-toggle" aria-expanded={showGroup}
          aria-controls="announcement-qq" onClick={()=>setShowGroup(!showGroup)}>
          {showGroup?tr("返回更新日志"):tr("QQ 交流群")}
        </button>
        <button className="icon-button overlay-close" type="button" aria-label={tr("关闭公告")}
          popoverTarget="desktop-announcement" popoverTargetAction="hide"><HeaderGlyph name="close"/></button>
      </div>
      <div className="announcement-links" role="group" aria-label={tr("项目链接")}>
        {resources.map(([key,label,glyph])=>{
          const url=links[key],done=copied===url,name=key==="home"?"GitHub "+label:label;
          return <div className="announcement-link" key={key}>
            <button type="button" className="flat" aria-label={name} title={url} onClick={()=>void visit(key)}>
              <HeaderGlyph name={glyph}/>{label}
            </button>
            <button type="button" className="icon-button" aria-label={(done?tr("已复制"):tr("复制"))+name+tr("链接")}
              title={done?tr("已复制"):tr("复制链接")} onClick={()=>void copy(url)}>
              <HeaderGlyph name={done?"check":"copy"}/>
            </button>
          </div>;
        })}
      </div>
      <div className="announcement-group" id="announcement-qq">
        <QqGroupCode/>
        <div>
          <strong>{tr("软件交流群")}</strong>
          <p>{tr("用手机 QQ 扫码加群")}</p>
          <span>{group}</span>
          <button className="button primary" type="button" aria-label={tr("复制群号")} onClick={()=>void copy(group)}>
            <HeaderGlyph name={copied===group?"check":"copy"}/>{copied===group?tr("已复制"):tr("复制群号")}
          </button>
        </div>
      </div>
      <div className="announcement-feedback" role="status">{copied&&(copied===group?tr("已复制群号"):tr("已复制链接"))}</div>
      <div className="announcement-error" role="alert">{error}</div>
      {open&&<UpdateLog/>}
    </section>
  </>;
}
