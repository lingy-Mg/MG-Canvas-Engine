import {useLayoutEffect,useRef,useState,useSyncExternalStore} from "react";
import {openDesktopLink,openNativeStickyLink,type SoftwareUpdateStatus} from "../desktop-bridge.ts";
import {softwareUpdates as updates,type UpdatePanel,type UpdatePlatform} from "../desktop-software-update.ts";
import {currentBuild,showReadyNotice,transferProgress,updateDisplay,updateError,updateScope} from "../software-update-view.ts";
import {tr} from "../i18n.ts";
import links from "../desktop-links.json" with {type:"json"};
import {BrandMark} from "./BrandMark.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";
import {UpdateNotes} from "./UpdateNotes.tsx";

function Flight(){
  return <svg className="update-flight" aria-hidden="true" viewBox="0 0 420 158" fill="none">
    <defs>
      <linearGradient id="update-wing" x2=".15" y2="1"><stop stopColor="#ffad4c"/><stop offset="1" stopColor="#ff6200"/></linearGradient>
      <linearGradient id="update-fold" x2="1" y2=".15"><stop stopColor="#ef5000"/><stop offset="1" stopColor="#ff922b"/></linearGradient>
    </defs>
    <g fill="var(--update-cloud)">
      <path d="M84 76a12 12 0 0 1 12-13 19 19 0 0 1 36 4 9 9 0 0 1 10 9Z"/>
      <path d="M274 107a9 9 0 0 1 10-10 15 15 0 0 1 29 1 9 9 0 0 1 11 9Z"/>
    </g>
    <path className="update-trail" d="M37 108c47 30 122 26 121-5-.4-21-39-9-15 15 14 14 39 5 54-11"
      stroke="var(--focus)" strokeWidth="1.8" strokeLinecap="round" strokeDasharray="4 6"/>
    <path d="M174 36v12m-6-6h12m129 19v8m-4-4h8m-51 61v8m-4-4h8" stroke="#ff8b29" strokeWidth="2.3" strokeLinecap="round"/>
    <g className="update-plane">
      <path d="m174 76 95-40-65 54-29-9q-6-2-1-5Z" fill="url(#update-wing)"/>
      <path d="m204 90 65-54-55 78c-2 3-5 2-5-1Z" fill="#bd3f03"/>
      <path d="m210 115 5-25 54-54-44 62Z" fill="#ffb464"/>
      <path d="m215 90 54-54-15 72q-1 6-6 3Z" fill="url(#update-fold)"/>
      <path d="m204 90 65-54-54 54-5 25Z" fill="#ffddaa"/>
      <path d="m174 76 95-40-65 54" stroke="#ffad4c" strokeWidth="1.2"/>
    </g>
  </svg>;
}

function Offer({testBuild}:{testBuild:boolean}){
  return <>
    <Flight/>
    <h2 id="update-title" tabIndex={-1}>{tr("开启自动更新？")}</h2>
    <p id="update-description">{testBuild?tr("本机测试版只会检查并下载版本号更高的 GitHub 正式版。"):
      tr("图个明白会从 GitHub 检查并下载新版本。")}<br/>
      {tr("安装前会先询问你，可随时在设置中关闭。")}</p>
    <div className="update-actions">
      <button className="button" type="button" onClick={updates.dismiss}>{tr("保持关闭")}</button>
      <button className="button primary" type="button" onClick={()=>void updates.choose("enable")}>{tr("开启自动更新")}</button>
    </div>
  </>;
}

function Confirm({status,save}:{status:SoftwareUpdateStatus;save:boolean}){
  const [armed,arm]=useState(false);
  const {platform}=updates.snapshot(),mac=platform==="mac",android=platform==="android";
  const title=save?tr("保存画板后继续？"):mac?tr("打开 {version} 安装包？"):
    android?tr("安装 {version} 更新？"):tr("现在重启并更新？");
  useLayoutEffect(()=>{
    // A double click on “Review and install” must not also authorize a restart.
    const timer=setTimeout(()=>arm(true),500);
    return ()=>clearTimeout(timer);
  },[]);
  return <>
    <div className="update-restart"><HeaderGlyph name={save?"save":mac?"file":"rotate"}/></div>
    <h2 id="update-title" tabIndex={-1}>{title.replace("{version}",status.version??"")}</h2>
    <p id="update-description">{save?(android?
      tr("将把当前画板保存到应用内。取消后会返回画板，保留这次下载。"):
      tr("有未保存的更改。取消后会返回画板，保留这次下载。")):
      mac?tr("请先保存其他画板并退出图个明白，再将 DMG 中的应用拖到「应用程序」并替换旧版。重新打开后可回顾新功能。"):
      android?tr("系统将打开 APK 安装界面。如需授权，请允许此来源安装应用，再返回这里重试。安装后重新打开即可回顾新功能。"):
      <>{tr("即将安装 {version}。").replace("{version}",status.version??"")}
      {(status.windows===1?tr("还有 1 张画板打开，保存后将重启图个明白。"):
        tr("还有 {count} 张画板打开，保存后将重启图个明白。")).replace("{count}",String(status.windows))}</>}</p>
    <div className="update-actions">
      <button className="button" type="button" onClick={updates.dismiss}>{save?tr("取消更新"):tr("稍后再说")}</button>
      <button className="button primary" type="button" disabled={!armed} onClick={event=>{
        // The regular close/save coordinator needs a workbench without modals.
        if(save||!updates.snapshot().dirty)event.currentTarget.closest("dialog")?.close();
        void updates.choose("install");
      }}>{save?tr("保存并继续"):mac?tr("打开 DMG"):android?tr("继续安装"):tr("重启并更新")}</button>
    </div>
  </>;
}

function Recap({status}:{status:SoftwareUpdateStatus}){
  return <>
    <div className="recap-heading">
      <Flight/>
      <h2 id="update-title" tabIndex={-1}>{tr("新功能回顾")}</h2>
      <small>{currentBuild(status)}</small>
    </div>
    <UpdateNotes key={status.current} version={status.current} installed/>
    <div className="update-actions">
      <button type="button" className="button" onClick={updates.settings}>{tr("软件更新")}</button>
      <button type="button" className="button primary recap-done" onClick={updates.dismiss}>{tr("返回画板")}</button>
    </div>
  </>;
}

function targetVersion({phase,version}:SoftwareUpdateStatus){
  if(phase==="available"||phase==="downloading"||phase==="verifying"||phase==="ready")return version;
}

function UpdateSettings({status}:{status:SoftwareUpdateStatus}){
  const {pending,warning,platform,review}=updates.snapshot();
  const [linkError,setLinkError]=useState(false);
  const {title,detail,label,action}=updateDisplay(status,warning,platform);
  const {percent,total,amount}=transferProgress(status);
  const {phase,enabled,error}=status;
  const downloading=phase==="downloading";
  const issue=warning??error;
  const target=targetVersion(status);
  return <>
    <div className="update-heading">
      <BrandMark/>
      <div><h2 id="update-title" tabIndex={-1} aria-live="polite">{target?title:tr("软件更新")}</h2>
        <div className="update-version">
          <small>{currentBuild(status)}</small>
          <button type="button" className="flat update-recap" onClick={updates.recap}>
            <HeaderGlyph name="history"/>{tr("回顾新功能")}
          </button>
        </div>
      </div>
    </div>
    {target&&<UpdateNotes key={target+"/"+status.notesId} version={target} id={status.notesId}/>}
    <div className="update-status" data-phase={phase}>
      {target?<div className="update-transfer">
        {downloading?<><div><span>{amount}</span>{percent!==undefined&&<span>{percent}%</span>}</div>
          <div className="update-track" role="progressbar" aria-label={tr("下载进度")} aria-valuenow={percent}>
            {percent!==undefined&&<div style={{transform:"scaleX("+percent/100+")"}}/>}
          </div></>:phase==="ready"?<span className="update-verified"><HeaderGlyph name="check"/>{tr("安装包已通过验证")}</span>:
          <span>{phase==="available"&&total?tr("安装包 {size}").replace("{size}",total):detail}</span>}
      </div>:<><div><strong role="status">{title}</strong></div><p>{detail}</p></>}
      {action!=="disable"&&(warning||error&&phase!=="error")&&<p role="alert">{updateError(issue,total,platform)}</p>}
      {action&&<button className={"button"+(action==="cancel"||phase==="latest"?"":" primary")}
        aria-disabled={!!pending||!!review} aria-busy={review?true:undefined} type="button" onClick={()=>{
          if(action==="confirm")void updates.confirm();
          else void updates.choose(action);
        }}>{label}</button>}
      {(issue==="unavailable"||issue==="install")&&<button type="button" className="flat" onClick={()=>{
        const open=platform==="windows"?openDesktopLink("releases"):openNativeStickyLink(links.releases);
        void open.catch(()=>setLinkError(true));
      }}>{tr("在 GitHub 查看正式版")}</button>}
      {linkError&&<p role="alert">{tr("无法打开浏览器，请复制链接后访问 ")}{links.releases}</p>}
    </div>
    <button type="button" className="view-snap" role="switch" aria-checked={enabled} aria-disabled={!!pending}
      aria-label={tr("自动更新")} aria-describedby="update-scope" onClick={()=>void updates.choose(enabled?"disable":"enable")}>
      <span>{tr("自动更新")}<small id="update-scope">{updateScope(status)}</small></span>
      <span className="view-switch" aria-hidden="true"/>
    </button>
  </>;
}

function UpdateDialog({status,panel}:{status:SoftwareUpdateStatus;panel:UpdatePanel}){
  const dialog=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{
    const node=dialog.current!;
    return ()=>node.close();
  },[]);
  useLayoutEffect(()=>{
    if(!dialog.current!.open)dialog.current!.showModal();
    dialog.current!.scrollTop=0;
    dialog.current!.querySelector<HTMLElement>("#update-title")?.focus({preventScroll:true});
    if((panel==="intro"||panel==="recap")&&dialog.current?.open)void updates.shown();
  },[panel]);
  return <dialog ref={dialog} className="workspace-dialog" id="software-update" data-panel={panel}
    data-release={panel==="settings"?targetVersion(status):undefined}
    aria-labelledby="update-title" aria-describedby={panel==="settings"||panel==="recap"?undefined:"update-description"}
    onCancel={event=>{event.preventDefault();updates.dismiss();}}
    onKeyDown={event=>{
      if(event.nativeEvent.isComposing||event.keyCode===229)return;
      if(event.repeat&&(event.key==="Enter"||event.key===" "))event.preventDefault();
      event.stopPropagation();
    }}>
    <button type="button" className="icon-button" onClick={updates.dismiss}
      aria-label={panel==="intro"?tr("保持关闭"):panel==="confirm"?tr("稍后再说"):panel==="save"?tr("取消更新"):
        panel==="recap"?tr("关闭"):tr("收起更新设置")}>
      <HeaderGlyph name="close"/>
    </button>
    {panel==="intro"?<Offer testBuild={status.testBuild}/>:panel==="settings"?<UpdateSettings status={status}/>:panel==="recap"?
      <Recap status={status}/>:<Confirm key={panel} status={status} save={panel==="save"}/>}
  </dialog>;
}

function successMounted(button:HTMLButtonElement|null){
  if(button)void updates.shown();
}

function noticeContent(status:SoftwareUpdateStatus,ready:boolean,updated:boolean,discovered:boolean,platform:UpdatePlatform){
  const {phase,error}=status;
  const problem=ready&&(error==="busy"||error==="permission"||error==="install")||
    error==="preferences"||phase==="error"&&error==="install";
  if(problem)return {title:updateError(error,undefined,platform),link:"",icon:"rotate",recap:false} as const;
  if(updated)return {title:tr("已更新至 {version}").replace("{version}",status.current),
    link:tr("回顾新功能"),icon:"check",recap:true} as const;
  if(!ready&&!discovered&&phase!=="downloading"&&phase!=="verifying")return;
  return {title:updateDisplay(status).title,link:ready||discovered?tr("查看更新"):"",
    icon:ready?"check":discovered?"sparkles":"rotate",recap:false} as const;
}

export function SoftwareUpdate(){
  const {status,panel,updated,discovered,pending,platform}=useSyncExternalStore(updates.subscribe,updates.snapshot);
  if(!status)return null;
  if(panel)return <UpdateDialog status={status} panel={panel}/>;
  const {phase}=status;
  if(phase==="preparing"||platform!=="windows"&&pending==="install")return <div id="update-notice">
    <span className="update-preparing" role="status"><HeaderGlyph name="rotate"/>{tr("正在准备更新…")}</span>
  </div>;
  const ready=showReadyNotice(status)&&pending!=="later"&&pending!=="install";
  const notice=noticeContent(status,ready,!!updated,!!discovered,platform??"windows");
  if(!notice)return null;
  const {title,link,icon,recap}=notice;
  const {percent,amount}=transferProgress(status);
  return <div id="update-notice">
    <button ref={recap?successMounted:undefined} type="button" className="flat" onClick={recap?updates.recap:updates.settings} aria-haspopup="dialog"
      aria-label={title+(link?" · "+link:tr("，打开更新设置"))}>
      <HeaderGlyph name={icon}/>
      <span>{title}{!recap&&phase==="downloading"&&" · "+(percent===undefined?amount:percent+"%")}</span>
      {link&&<span className="update-notice-link">{link}</span>}
      <HeaderGlyph name="chevron"/>
    </button>
    <span className="update-announcement" role="status">{title}</span>
  </div>;
}
