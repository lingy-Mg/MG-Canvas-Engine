import {createPortal,flushSync} from "react-dom";
import {ViewState} from "./workspace-ui.ts";
import type {WorkspaceUI} from "./workspace-ui.ts";
import type {ShareView} from "../desktop-sharing.ts";
import type {PointerView} from "../share-presence.ts";
import {useState} from "react";
import {memberColor,memberLabel} from "../share-presence.ts";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./HeaderCanvasActions.tsx";

function ShareDialog({view}:{view:ViewState<ShareView>}){
  const ui=useWorkspace(),{mode,people,me,info,message}=useView(view);
  const [link,setLink]=useState("");
  const invitation=mode==="invitation",joining=mode==="joining",host=mode==="host";
  const close=()=>document.querySelector<HTMLDialogElement>("#desktop-share-panel")?.close();
  return <dialog id="desktop-share-panel" className="workspace-dialog" aria-labelledby="share-heading">
    <div className="workspace-dialog-heading">
      <h2 id="share-heading">{invitation||joining?"加入共享画板":host?(info?.localOnly?"仅本机共享":"正在共享此窗口"):mode==="guest"?"正在协作":"局域网共享"}</h2>
      <button type="button" className="workspace-command" title="关闭" aria-label="关闭共享面板" onClick={close}><HeaderGlyph name="close"/></button>
    </div>
    {mode==="idle"&&<>
      <p>同伴可实时编辑整张画板，查看图片、附件和隐藏图层。邀请含本机网络地址和临时密钥，请只发给信任的人。</p>
      <div className="share-link-row">
        <Control as="button" type="button" id="share-host" className="button primary">共享此窗口</Control>
        <Control as="button" type="button" id="share-local" className="button">仅本机测试</Control>
      </div>
      <form className="share-join" onSubmit={e=>{
        e.preventDefault();
        if(link.trim()){ui.dispatch("share-open","click",e.nativeEvent);setLink("");}
      }}>
        <label htmlFor="share-input">已有邀请链接</label>
        <div className="share-link-row">
          <input id="share-input" value={link} type="text" spellCheck={false} autoComplete="off" placeholder="粘贴 mgcanvas:// 邀请链接"
            onChange={e=>setLink(e.currentTarget.value)}/>
          <button type="submit" className="button" disabled={!link.trim()}>在新窗口打开</button>
        </div>
      </form>
    </>}
    {mode==="starting"&&<p>正在创建邀请…</p>}
    {invitation&&<p>{info?.localOnly?"将以独立成员身份加入本机窗口，编辑和指针会实时同步。":"确认地址来自可信任的同伴后再连接。对方将看到你在这张共享画板上的操作。"}</p>}
    {joining&&<p>正在连接主持人并读取画板…</p>}
    {host&&info&&<>
      <p>{info.localOnly?"仅允许本机窗口加入。每添加一个成员，都会打开一个独立窗口。":"持有邀请的人可以查看和编辑画板。停止共享或切换画板后，链接立即失效。"}</p>
      {info.link&&<div className="share-link-row">
        <input id="share-link" type="text" readOnly value={info.link} aria-label="邀请链接" onFocus={e=>e.currentTarget.select()}/>
        <Control as="button" type="button" id="share-copy" className="button primary">复制链接</Control>
      </div>}
      <Control as="button" type="button" id="share-add-local" className={info.localOnly?"button primary":"button"}>在本机添加成员</Control>
    </>}
    {info&&<details className="share-addresses" open={invitation}>
      <summary>端口 {info.port} · {info.ips.length} 个网络地址</summary>
      {info.ips.map(ip=><code key={ip}>{ip}</code>)}
    </details>}
    {(host||mode==="guest")&&<>
      <ul className="share-people" aria-label="在线成员">{people.map(id=>
        <li key={id}><svg width="10" height="10" aria-hidden="true"><circle cx="5" cy="5" r="5" fill={memberColor(id)}/></svg>
          {memberLabel(id)}{id===me&&"（我）"}</li>)}</ul>
      {!host&&<p>离开后仍可编辑并保存本地副本。</p>}
    </>}
    {message&&<div role="status" className="share-message">{message}</div>}
    {mode!=="idle"&&mode!=="starting"&&<div className="workspace-dialog-actions">
      <Control as="button" type="button" id="share-stop" className="button">{invitation||joining?"取消":host?"停止共享":"离开共享"}</Control>
      {invitation?<Control as="button" type="button" id="share-join" className="button primary">确认加入</Control>:
        !joining&&<button type="button" className="button" onClick={close}>返回画板</button>}
    </div>}
  </dialog>;
}

const actions={select:"",move:" · 拖动",draw:" · 绘制",write:" · 编辑",press:""};

export function mountSharing(ui:WorkspaceUI,viewport:HTMLElement){
  const view=new ViewState<ShareView>({mode:"idle",people:[]});
  const pointers=new ViewState<readonly PointerView[]>([]);
  const panel=<>
    <link rel="stylesheet" href="./app/share.css"/>
    {createPortal(<ShareDialog view={view}/>,viewport.parentElement!)}
    {createPortal(<SharePointers view={view} positions={pointers}/>,viewport)}
  </>;
  const refresh=()=>{
    const {mode,people}=view.read();
    const active=mode==="host"||mode==="guest";
    const caption=active?people.length+" 人在线":mode==="joining"?"连接中":"共享";
    ui.shareButton.set({caption,active,panel});
  };
  flushSync(refresh);
  const unsubscribe=view.subscribe(refresh);
  return {view,pointers,dispose(){unsubscribe();ui.shareButton.set({caption:"共享"});}};
}

function SharePointers({view,positions}:{view:ViewState<ShareView>;positions:ViewState<readonly PointerView[]>}){
  const pointers=useView(positions),{notice}=useView(view);
  return <>
    {!!pointers.length&&<svg id="shared-pointers" aria-hidden="true" width="100%" height="100%">
      {pointers.map(({member,at,action,boxes,stroke})=>{
        const label=memberLabel(member)+actions[action],color=memberColor(member);
        const width=16+Array.from(label).reduce((w,c)=>w+(c===" "?3:c.charCodeAt(0)<256?7:12),0);
        return <g key={member} data-member={member}>
          {boxes.map(({min,max},index)=><rect key={index} x={min.x} y={min.y} width={Math.max(1,max.x-min.x)}
            height={Math.max(1,max.y-min.y)} rx="3" stroke={color} strokeWidth="1.6" fill={color} fillOpacity=".07" strokeDasharray={action==="move"?"5 3":undefined}/>)}
          {stroke.length>1&&<polyline points={stroke.map(p=>p.x+","+p.y).join(" ")} stroke={color} strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round"/>}
          <g transform={"translate("+at.x+" "+at.y+")"}>
            {action==="press"&&<circle r="11" fill={color} fillOpacity=".2" stroke={color}/>}
            <path d="M0 0 6 20 10 11 19 8Z" fill={color} stroke="white" strokeWidth="1.5" strokeLinejoin="round"/>
            <rect x="11" y="15" width={width} height="22" rx="5" fill={color}/>
            <text x="18" y="30" fontSize="12" fontWeight="550" fill="white">{label}</text>
          </g>
        </g>;
      })}
    </svg>}
    {notice&&<div role="status" className="share-notice">{notice}</div>}
  </>;
}
