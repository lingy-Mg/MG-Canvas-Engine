import {useEffect,useState} from "react";
import {openDesktopLink} from "../desktop-bridge.ts";
import type announcements from "../announcements.json";
import links from "../desktop-links.json";
import {HeaderGlyph} from "./HeaderCanvasActions.tsx";
import {QqGroupCode} from "./QqGroupCode.tsx";

const group="1128143826";
const resources=[
  ["home","项目主页","code"],
  ["releases","版本下载","import"],
  ["guide","使用指南","document"],
] as const;

function UpdateLog(){
  const [data,setData]=useState<typeof announcements|null>();
  useEffect(()=>{
    let mounted=true;
    void import("../announcements.json").then(({default:next})=>{if(mounted)setData(next);},()=>{if(mounted)setData(null);});
    return ()=>{mounted=false;};
  },[]);
  if(!data)return <p role="status">{data===null?"更新日志未能加载，请重新打开公告":"正在加载更新日志…"}</p>;
  const updates=data.pending.length?[{version:"",title:"近期改动",changes:data.pending},...data.history]:data.history;
  return <section className="announcement-log" aria-labelledby="announcement-log-title">
    <h3 id="announcement-log-title"><HeaderGlyph name="history"/>更新日志</h3>
    <div className="announcement-entries">
      {updates.map(({version,title,changes},index)=>
        <details key={version} open={index===0}>
          <summary>
            <span>{version?"v"+version:"待发布"}</span>
            <strong>{title}</strong>
            <HeaderGlyph name="chevron"/>
          </summary>
          <ul>{changes.map(change=><li key={change}>{change}</li>)}</ul>
        </details>
      )}
    </div>
  </section>;
}

export function DesktopAnnouncement(){
  const [open,setOpen]=useState(false);
  const [showGroup,setShowGroup]=useState(false);
  const [copied,setCopied]=useState("");
  const [error,setError]=useState("");
  async function copy(value:string){
    setError("");
    try{
      await navigator.clipboard.writeText(value);
      setCopied(value);
    }catch{
      setCopied("");
      setError("复制失败，请手动复制 "+value);
    }
  }
  async function visit(key:keyof typeof links){
    setError("");
    try{
      await openDesktopLink(key);
    }catch{
      setError("无法打开浏览器，请复制链接后访问 "+links[key]);
    }
  }
  return <>
    <button type="button" id="desktop-announcement-toggle" className="workspace-command"
      aria-label="公告" title="公告 · 更新日志、项目链接与 QQ 交流群" aria-expanded={open} aria-controls="desktop-announcement"
      popoverTarget="desktop-announcement">
      <HeaderGlyph name="megaphone"/>
    </button>
    <section id="desktop-announcement" className="workspace-overlay" aria-labelledby="announcement-title" popover="auto"
      onToggle={event=>{
        if(event.target!==event.currentTarget)return;
        setOpen(event.newState==="open");
        setShowGroup(false);
        setCopied("");
        setError("");
      }}>
      <div className="overlay-heading">
        <h2 id="announcement-title"><HeaderGlyph name="megaphone"/>公告</h2>
        <button type="button" className="flat announcement-qq-toggle" aria-expanded={showGroup}
          aria-controls="announcement-qq" onClick={()=>setShowGroup(!showGroup)}>
          {showGroup?"返回更新日志":"QQ 交流群"}
        </button>
        <button className="icon-button overlay-close" type="button" aria-label="关闭公告"
          popoverTarget="desktop-announcement" popoverTargetAction="hide"><HeaderGlyph name="close"/></button>
      </div>
      <div className="announcement-links" role="group" aria-label="项目链接">
        {resources.map(([key,label,glyph])=>{
          const url=links[key],done=copied===url,name=key==="home"?"GitHub "+label:label;
          return <div className="announcement-link" key={key}>
            <button type="button" className="flat" aria-label={name} title={url} onClick={()=>void visit(key)}>
              <HeaderGlyph name={glyph}/>{label}
            </button>
            <button type="button" className="icon-button" aria-label={(done?"已复制":"复制")+name+"链接"}
              title={done?"已复制":"复制链接"} onClick={()=>void copy(url)}>
              <HeaderGlyph name={done?"check":"copy"}/>
            </button>
          </div>;
        })}
      </div>
      <div className="announcement-group" id="announcement-qq">
        <QqGroupCode/>
        <div>
          <strong>软件交流群</strong>
          <p>用手机 QQ 扫码加群</p>
          <span>{group}</span>
          <button className="button primary" type="button" aria-label="复制群号" onClick={()=>void copy(group)}>
            <HeaderGlyph name={copied===group?"check":"copy"}/>{copied===group?"已复制":"复制群号"}
          </button>
        </div>
      </div>
      <div className="announcement-feedback" role="status">{copied&&(copied===group?"已复制群号":"已复制链接")}</div>
      <div className="announcement-error" role="alert">{error}</div>
      {open&&<UpdateLog/>}
    </section>
  </>;
}
