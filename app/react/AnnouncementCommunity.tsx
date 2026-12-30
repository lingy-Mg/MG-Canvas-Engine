import {useEffect,useLayoutEffect,useRef,useState} from "react";
import {language,tr} from "../i18n.ts";
import invite from "../wechat-invite.json";
import {HeaderGlyph} from "./GlyphLibrary.tsx";
import {QqGroupCode} from "./QqGroupCode.tsx";

export const qqGroup="1128143826";
const deadline=Date.parse(invite.expiresOn+"T00:00:00+08:00");

function useInviteExpired(){
  const [expired,setExpired]=useState(()=>!(Date.now()<deadline));
  useEffect(()=>{
    if(expired)return;
    // Recheck after sleep and while a panel stays open across the deadline.
    let timer:number;
    function check(){
      clearTimeout(timer);
      const remaining=deadline-Date.now();
      if(remaining<=0)setExpired(true);
      else timer=window.setTimeout(check,Math.min(remaining,2_147_483_647));
    }
    check();
    document.addEventListener("visibilitychange",check);
    return ()=>{clearTimeout(timer);document.removeEventListener("visibilitychange",check);};
  },[expired]);
  return expired;
}

function WechatCode(){
  return <svg className="announcement-qr" role="img" aria-label={tr("软件交流群微信加群二维码")}
    viewBox={`0 0 ${invite.size} ${invite.size}`} shapeRendering="crispEdges">
    <rect width={invite.size} height={invite.size} fill="white"/>
    <path stroke="black" transform="translate(0 .5)" d={invite.path}/>
  </svg>;
}

function WechatIcon(){
  return <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor" fillRule="evenodd">
    <path d="M9.6 3c4.3 0 7.9 2.8 8.3 6.2-4.4-.7-8.6 2.2-8.6 6.3l.1 1.6a10 10 0 0 1-3.1-.6l-3 1.5.8-2.8C2.3 14 1.2 12.1 1.2 10 1.2 6.1 5 3 9.6 3ZM5.7 8a1.1 1.1 0 1 0 2.2 0 1.1 1.1 0 1 0-2.2 0Zm5.6 0a1.1 1.1 0 1 0 2.2 0 1.1 1.1 0 1 0-2.2 0Z"/>
    <path d="M16.7 10.2c3.6 0 6.4 2.4 6.4 5.3 0 1.6-.8 3-2.1 4l.6 2.1-2.4-1.2a7.5 7.5 0 0 1-2.5.4c-3.5 0-6.3-2.4-6.3-5.3s2.8-5.3 6.3-5.3ZM13.8 14a.9.9 0 1 0 1.8 0 .9.9 0 1 0-1.8 0Zm4.2 0a.9.9 0 1 0 1.8 0 .9.9 0 1 0-1.8 0Z"/>
  </svg>;
}

export type Channel="wechat"|"qq";
type Props={
  zoom:Channel|null;onZoom:(value:Channel|null)=>void;
  copied:boolean;copy:()=>void;
};

export function AnnouncementCommunity({zoom,onZoom,copied,copy}:Props){
  const expired=useInviteExpired();
  const groups=useRef<HTMLDivElement>(null);
  const back=useRef<HTMLButtonElement>(null);
  const previous=useRef<Channel|null>(null);
  useLayoutEffect(()=>{
    if(zoom)back.current?.focus({preventScroll:true});
    else if(previous.current){
      const target=groups.current?.querySelector<HTMLButtonElement>(`[data-channel="${previous.current}"] .announcement-zoom`);
      (target??groups.current?.querySelector<HTMLButtonElement>(".announcement-zoom"))?.focus({preventScroll:true});
    }
    previous.current=zoom;
  },[zoom]);

  function card(channel:Channel){
    const wechat=channel==="wechat",unavailable=wechat&&expired;
    const name=wechat?tr("微信交流群"):tr("QQ 交流群");
    const zoomLabel=wechat?tr("放大微信二维码"):tr("放大 QQ 二维码");
    const code=wechat?<WechatCode/>:<QqGroupCode/>;
    return <section data-channel={channel} aria-label={name} className="announcement-card" hidden={!!zoom&&zoom!==channel}>
      <h3>{wechat?<WechatIcon/>:<HeaderGlyph name="people"/>}{name}</h3>
      {unavailable?<div className="announcement-expired" role="status">
        <HeaderGlyph name="calendar"/>
        <strong>{tr("微信二维码已过期")}</strong>
        <p>{tr("可通过 QQ 群继续交流")}</p>
      </div>:<>
        {zoom?<div className="announcement-large">{code}</div>:<button className="announcement-zoom" type="button" aria-label={zoomLabel} title={zoomLabel}
          onClick={()=>onZoom(channel)}>
          {code}<HeaderGlyph name="fullscreen"/>
        </button>}
        <div className="announcement-info">
          {zoom&&<p>{wechat?tr("用微信扫一扫加群"):tr("用手机 QQ 扫码加群")}</p>}
          {wechat?<span><HeaderGlyph name="calendar"/>{tr("{date}前有效").replace("{date}",new Date(deadline).toLocaleDateString(
            language(),{timeZone:"Asia/Shanghai",month:"short",day:"numeric"}))}</span>:
            <button className="flat" type="button" aria-label={tr("复制群号")} title={tr("复制群号")} onClick={copy}>
              {copied?tr("已复制"):qqGroup}<HeaderGlyph name={copied?"check":"copy"}/>
            </button>}
        </div>
      </>}
    </section>;
  }
  return <div ref={groups} className="announcement-community" role="group" aria-label={tr("软件交流群")} data-expanded={zoom||undefined}>
    {card("wechat")}
    {card("qq")}
    {zoom&&<button ref={back} className="flat announcement-back" type="button" onClick={()=>onZoom(null)}>
      <HeaderGlyph name="exit-fullscreen"/>{tr("返回更新日志")}
    </button>}
  </div>;
}
