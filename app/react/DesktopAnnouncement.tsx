import {useState} from "react";
import {openDesktopLink} from "../desktop-bridge.ts";
import links from "../desktop-links.json";
import {HeaderGlyph} from "./HeaderCanvasActions.tsx";
import {QqGroupCode} from "./QqGroupCode.tsx";

const group="1128143826";
const resources=[
  ["home","GitHub 项目主页","code"],
  ["releases","版本下载","import"],
  ["guide","使用指南","document"],
] as const;

export function DesktopAnnouncement(){
  const [open,setOpen]=useState(false);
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
      aria-label="公告" title="公告 · QQ 交流群与版本下载" aria-expanded={open} aria-controls="desktop-announcement"
      popoverTarget="desktop-announcement">
      <HeaderGlyph name="megaphone"/>
    </button>
    <section id="desktop-announcement" className="workspace-overlay" aria-labelledby="announcement-title" popover="auto"
      onToggle={event=>{
        setOpen(event.newState==="open");
        if(event.newState==="open")event.currentTarget.scrollTop=0;
        setCopied("");
        setError("");
      }}>
      <div className="overlay-heading">
        <h2 id="announcement-title"><HeaderGlyph name="megaphone"/>公告</h2>
        <button className="icon-button overlay-close" type="button" aria-label="关闭公告"
          popoverTarget="desktop-announcement" popoverTargetAction="hide"><HeaderGlyph name="close"/></button>
      </div>
      <div className="announcement-group">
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
      {resources.map(([key,label,glyph])=>{
        const url=links[key],done=copied===url;
        return <div className="announcement-link" key={key}>
          <button type="button" className="flat" title={url} onClick={()=>void visit(key)}>
            <HeaderGlyph name={glyph}/>{label}<HeaderGlyph name="arrow"/>
          </button>
          <button type="button" className="icon-button" aria-label={(done?"已复制":"复制")+label+"链接"}
            title={done?"已复制":"复制链接"} onClick={()=>void copy(url)}>
            <HeaderGlyph name={done?"check":"copy"}/>
          </button>
        </div>;
      })}
      <div className="announcement-feedback" role="status">{copied&&(copied===group?"已复制群号":"已复制链接")}</div>
      <div className="announcement-error" role="alert">{error}</div>
    </section>
  </>;
}
