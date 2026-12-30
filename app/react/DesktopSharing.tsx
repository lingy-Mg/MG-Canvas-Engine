import {localized,subscribeLanguage,tr} from "../i18n.ts";
import {createPortal,flushSync} from "react-dom";
import {ViewState} from "./workspace-ui.ts";
import type {WorkspaceUI} from "./workspace-ui.ts";
import type {ShareView} from "../desktop-sharing.ts";
import {invitationLink,webAddresses} from "../share-invitation.ts";
import type {PointerView} from "../share-presence.ts";
import {memo,useEffect,useRef,useState} from "react";
import {viewLink} from "../share-views.ts";
import type {Member,Screens,Sight,ViewAction} from "../share-views.ts";
import {memberColor,memberLabel} from "../share-presence.ts";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./HeaderCanvasActions.tsx";
import {ShareName} from "./ShareName.tsx";

export const idleShare=(autoMap:boolean):ShareView=>({mode:"idle",people:[],autoMap});

const icons={
  pen:"M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1z M14 6l4 4",
  people:"M3 20v-1a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v1 M13 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0 M16 4.5a3.5 3.5 0 0 1 0 6.5 M18 14.5a4.5 4.5 0 0 1 3 4.3V20",
  link:"M10 14l4-4 M8.5 10l-3.3 3.3a4 4 0 1 0 5.5 5.5l3.3-3.3 M10 8.5l3.3-3.3a4 4 0 1 1 5.5 5.5L15.5 14",
  globe:"M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M3 12h18 M12 3c-5 5-5 13 0 18 5-5 5-13 0-18",
  device:"M5 4h14q2 0 2 2v10H3V6q0-2 2-2 M2 20h20",
  send:"M12 15V3m-5 5 5-5 5 5 M5 12H3v6a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6h-2",
  router:"M3 13h18v7H3z M6.5 16.5h.2 M10 16.5h.2 M12 10h.01 M8.5 7.2a5.5 5.5 0 0 1 7 0 M5.5 4.5a10 10 0 0 1 13 0",
  forward:"M3 7h17m-4-4 4 4-4 4 M21 17H4m4 4-4-4 4-4",
  shield:"M12 2.5 20 6v6c0 4-3 7-8 9.5C7 19 4 16 4 12V6z M9 12l2 2 4-4",
  eye:"M2 12Q12 -3 22 12Q12 27 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  info:"M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 11v5 M12 7.5v.3",
  arrow:"M9 6l6 6-6 6",
  copy:"M9 9h11v12H9z M5 15H3V3h11v2",
  add:"M3 20a6 6 0 0 1 12 0 M12.5 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0 M19 8v6m-3-3h6",
  check:"m4 12 5 5L20 6",
  follow:"M4 4l6 16 2-8 8-2z M15 4h5v5",
  present:"M3 4h18v12H3z M12 16v5m-4 0h8 M10 8l5 2-5 2z",
  range:"M8 4H3v5m13-5h5v5M3 15v5h5m8 0h5v-5",
  enter:"M4 12h12m-5-5 5 5-5 5 M15 4h6v16h-6"
};
function Icon({name}:{name:keyof typeof icons}){
  return <svg className={"share-icon share-icon-"+name} viewBox="0 0 24 24" aria-hidden="true"
    fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={icons[name]}/></svg>;
}

function Privacy({active=false}:{active?:boolean}){
  const visibility=tr("成员可见彼此的连接 IP 和视野，可让你跟随其画面，随时可退出。");
  const http=tr("网页通过 HTTP 加载，请仅在可信网络使用。");
  return <details className="share-safety">
    <summary><Icon name="shield"/>{tr("链接含真实 IP 和临时密钥，仅发给信任的人。")}<Icon name="arrow"/></summary>
    <div>{!active&&tr("邀请可能包含内网、IPv6 和公网地址。所有成员都能接收完整画板并复制内容，客户端成员还可保存副本。")}
      {tr("停止共享后，邀请链接立即失效。")}{visibility}{http}</div>
  </details>;
}

function SharePermission({state}:{state:ShareView}){
  return <div className="share-option share-permission">
    <label htmlFor="share-read-only"><Icon name="eye"/>{tr("只读共享")}
      <Control as="input" type="checkbox" role="switch" id="share-read-only" checked={!!state.readOnly}
        aria-describedby="share-permission-help"/>
    </label>
    <div id="share-permission-help">{state.readOnly?tr("只有你可以编辑，其他成员可以查看和复制内容。"):
      tr("所有成员都可以编辑。共享期间可随时切换。")}</div>
  </div>;
}

function NetworkSettings({state}:{state:ShareView}){
  const ui=useWorkspace();
  const {autoMap,manual,mode,info,mapping}=state,host=mode==="host";
  const local=host?info?.localOnly:state.localOnly;
  const stopping=mapping?.state==="stopping";
  return <section className="share-network" aria-label={tr("连接设置")}>
    {!host&&!ui.android&&<div className="share-rules share-scope">
      <label htmlFor="share-scope">{tr("连接范围")}
        <Control as="select" id="share-scope" value={local?"local":"network"}>
          <option value="network">{tr("允许网络连接")}</option><option value="local">{tr("仅此电脑")}</option>
        </Control>
      </label>
    </div>}
    {!local&&<>
      {ui.android?<p>{tr("与电脑或其他设备连接同一局域网，共享时请保持应用在前台。")}</p>:<div className="share-option">
        <label htmlFor="share-map"><Icon name="router"/>{tr("自动映射路由器端口")}<Control as="input" type="checkbox" role="switch" id="share-map" checked={!!autoMap}
            disabled={stopping} aria-describedby="share-map-help"/>
        </label>
        <div id="share-map-help">{manual?tr("使用已有转发，开启自动映射将退出手动设置。"):autoMap?
          tr("共享期间申请临时公网端口。映射失败时仍可在局域网协作。"):tr("使用本机地址直连，不向路由器申请端口。")}</div>
      </div>}
      <div className="share-manual">
        <Control as="button" type="button" id="share-manual" disabled={stopping}
          aria-expanded={!!manual} aria-controls="share-manual-fields">
          <Icon name="forward"/>{tr("frp 端口转发")}<span>{manual?tr("取消手动设置"):tr("手动设置")}</span><Icon name="arrow"/>
        </Control>
        {manual&&<div id="share-manual-fields">
          <label htmlFor="share-address">{tr("外网地址和端口")}</label>
          <form className="share-link-row" onSubmit={e=>{
            e.preventDefault();
            if(!stopping&&!manual.pending&&!manual.applied)ui.dispatch(host?"share-forward-apply":"share-host","click",e.nativeEvent);
          }}>
            <Control as="input" id="share-address" value={manual.address} type="text" autoComplete="off"
              spellCheck={false} maxLength={265} placeholder="frp.example.com:6000" autoFocus
              aria-invalid={!!manual.error} aria-describedby="share-forward-help share-forward-target"/>
            {host&&<button className="button" type="submit" id="share-forward-apply"
              disabled={stopping||!manual.address.trim()||manual.pending||!!manual.applied}>{manual.applied?tr("已应用"):tr("应用地址")}</button>}
          </form>
          {manual.error&&<div className="share-message" role="alert">{manual.error}</div>}
          <div id="share-forward-help">{tr("填写 frps 域名、IPv4 或 [IPv6] 和 ")}<code>remotePort</code>{tr("，请勿填控制端口 ")}<code>serverPort</code>。</div>
          <div id="share-forward-target">{host&&info?
            <>{tr("请核对 ")}<strong>localPort = {info.port}</strong>{info.port!==45870?tr("，本窗口未使用默认端口"):""}。</>:
            tr("外部端口支持 1024–65535，开始共享后请核对本机端口。")}</div>
        </div>}
      </div>
    </>}
    <details className="share-firewall">
      <summary><Icon name="shield"/>{tr("防火墙与端口")}<span>{local?tr("仅此电脑"):"TCP "+(info?.port??"45870–45889")}</span><Icon name="arrow"/></summary>
      <div className="share-rules">
        {local?<p>{tr("只监听 127.0.0.1，无需放行防火墙。共享后可在本机添加成员。")}</p>:<>
          <p><strong>{tr("本机端口")}</strong>{tr("　优先用 TCP 45870，多开或占用时依次尝试至 45889。")}</p>
          {!ui.android&&<>
          <p><strong>{tr("入站规则")}</strong>{ui.mac?tr("　请仅在可信网络中共享。若无法连接，请检查 macOS 的本地网络权限和防火墙入站设置。软件不会修改防火墙。"):tr("　在 Windows 防火墙中选 mg-canvas-desktop.exe，仅对可信网络和来源放行当前端口，多开可用 45870–45889。软件不会修改防火墙。")}</p>
          <p><strong>{tr("自动映射")}</strong>{tr("　通过 PCP、NAT-PMP 或 UPnP 申请端口。外部端口可能不同。关闭映射不会撤销已发邀请，撤销请停止共享。")}</p>
          </>}
        </>}
      </div>
    </details>
  </section>;
}

function ConnectionStatus({state}:{state:ShareView}){
  const {mapping,manual,info}=state;
  return <div className="share-map-status" role="status" data-state={mapping?.state}>
    {mapping?.state==="starting"&&tr("正在申请临时公网端口…")}
    {mapping?.state==="stopping"&&tr("正在撤销路由器映射…")}
    {mapping?.state==="failed"&&mapping.message}
    {mapping?.state==="off"&&mapping.warning}
    {mapping?.state==="active"&&<>
      <strong>{mapping.protocol}{tr(" 已映射")}</strong> <code>{mapping.external.ip}:{mapping.external.port}{tr(" → 本机 ")}{info?.port}</code>
    </>}
    {manual?.applied&&<>{tr("优先连接 ")}<code>{manual.applied.forward.address}</code>{tr(" → 本机 ")}{info?.port}{tr("。未检测转发是否可达，请复制新邀请。")}</>}
  </div>;
}

function StartOptions({state,view}:{state:ShareView;view:ViewState<ShareView>}){
  const ui=useWorkspace();
  const {manual,localOnly,autoMap}=state;
  const [expanded,expand]=useState(!!manual&&!localOnly);
  const connection=localOnly?tr("仅此电脑"):manual?tr("frp 端口转发"):ui.android?tr("局域网"):
    autoMap?tr("自动映射公网端口"):tr("本机地址直连");
  function permission(readOnly:boolean){
    return <label>
      <input type="radio" name="share-access" id={readOnly?"share-read-only":"share-edit"}
        checked={!!state.readOnly===readOnly} onChange={()=>view.set({...view.read(),readOnly})}/>
      <Icon name={readOnly?"eye":"pen"}/>
      <strong>{readOnly?tr("只读共享"):tr("共同编辑")}</strong>
      <small>{readOnly?tr("只有你能编辑"):tr("所有成员都能编辑")}</small>
    </label>;
  }
  return <div className="share-setup">
    <fieldset className="share-access">
      <legend>{tr("成员权限")}<span>{tr("共享中可随时更改")}</span></legend>
      <div>{permission(false)}{permission(true)}</div>
    </fieldset>
    <details className="share-settings" open={expanded} onToggle={e=>expand(e.currentTarget.open)}>
      <summary><Icon name="router"/>{tr("连接设置")}<span>{connection}</span><Icon name="arrow"/></summary>
      <NetworkSettings state={state}/>
    </details>
    {localOnly?<div className="share-local-note"><Icon name="shield"/>{tr("仅此电脑可以加入，不生成对外邀请。")}</div>:<Privacy/>}
    <Control as="button" type="button" id="share-host" className="button primary share-main"
      disabled={!localOnly&&!!manual&&!manual.address.trim()}><Icon name="send"/>{ui.android?tr("共享此画板"):tr("共享此窗口")}</Control>
  </div>;
}

function StartShare({state,view,join,setJoin}:{state:ShareView;view:ViewState<ShareView>;join:boolean;setJoin:(next:boolean)=>void}){
  const ui=useWorkspace();
  const [link,setLink]=useState("");
  const input=useRef<HTMLInputElement>(null);
  const browserLink=/^https?:\/\//i.test(link.trim());
  function change(value:string){
    setLink(value);
    if(view.read().message)view.set({...view.read(),message:undefined});
  }
  return <>
    <div className="share-tabs share-start-tabs" role="group" aria-label={tr("共享方式")}>
      <button type="button" aria-pressed={!join} onClick={()=>setJoin(false)}><Icon name="add"/>{tr("发起共享")}</button>
      <button type="button" aria-pressed={join} id="share-join-tab" onClick={()=>setJoin(true)}><Icon name="link"/>{tr("加入共享")}</button>
    </div>
    {join?<form className="share-join" onSubmit={e=>{
      e.preventDefault();
      if(link.trim()&&!browserLink)ui.dispatch("share-open","click",e.nativeEvent);
    }}>
      <label htmlFor="share-input">{tr("客户端邀请")}</label>
      <div className="share-entry">
        <Icon name="link"/>
        <input ref={input} id="share-input" value={link} type="text" inputMode="url" autoCapitalize="none" autoCorrect="off"
          spellCheck={false} autoComplete="off" autoFocus aria-describedby="share-join-help" aria-invalid={browserLink||!!state.message}
          placeholder={tr("粘贴 mgcanvas:// 邀请链接")} onChange={e=>change(e.currentTarget.value)}/>
        {link&&<button type="button" aria-label={tr("清空")} onClick={()=>{change("");input.current?.focus();}}><HeaderGlyph name="close"/></button>}
      </div>
      <div id="share-join-help">
        <div><Icon name="shield"/><div><strong>{tr("核对邀请")}</strong>
          {ui.android?tr("核对地址并填写名称后，确认加入才会连接。"):tr("在新窗口核对地址、填写名称并确认加入，当前画板会保留。")}
        </div></div>
        <div data-highlight={browserLink||undefined} role="status"><Icon name="globe"/><div><strong>{tr("网页邀请")}</strong>
          {browserLink?tr("这是网页链接，请复制到浏览器地址栏打开。"):tr("收到网页链接？直接在浏览器中打开即可。")}
        </div></div>
      </div>
      <button type="submit" className="button primary share-main" disabled={!link.trim()||browserLink}><Icon name="enter"/>{ui.android?tr("核对邀请"):tr("在新窗口打开")}</button>
    </form>:<StartOptions state={state} view={view}/>}
  </>;
}

function InviteRow({state,web=false,hidden}:{state:ShareView;web?:boolean;hidden:boolean}){
  const ui=useWorkspace();
  const link=invitationLink(state,web),copied=!!link&&state.copiedLink===link;
  const input=web?"share-web-link":"share-link",addresses=web?webAddresses(state):[];
  const label=web?tr("网页邀请"):tr("客户端邀请");
  return <div className="share-invitation" aria-hidden={hidden}>
    <div className="share-link-title">
      <span>{web?(state.info?.localOnly?tr("仅限本机浏览器"):tr("仅在可信网络打开 · HTTP")):tr("在图个明白中打开，自动尝试多个地址")}</span>
      {addresses.length>1&&<Control as="select" id="share-web-address" aria-label={tr("网页访问地址")}
        value={addresses.find(address=>address===state.webAddress)??addresses[0]}>
        {addresses.map(address=><option key={address}>{address}</option>)}
      </Control>}
    </div>
    <div className="share-link-row">
      <Icon name="link"/>
      <input id={input} aria-label={label} type="text" readOnly value={link??""} spellCheck={false}
        placeholder={state.manual?tr("请先应用外网地址"):!web||state.mapping?.state==="starting"||state.mapping?.state==="stopping"?tr("正在更新邀请…"):tr("暂无可用的网页地址")} onFocus={e=>e.currentTarget.select()}/>
      <Control as="button" type="button" id={web?"share-web-copy":"share-copy"} aria-live="polite" aria-label={copied?tr("已复制"):web?tr("复制网页邀请"):tr("复制客户端邀请")}
        disabled={!link} className="button primary" data-copied={copied||undefined}>
        <Icon name={copied?"check":"copy"}/>{copied?tr("已复制"):tr("复制链接")}
      </Control>
    </div>
    {link&&state.manualCopyLink===link&&<div role="status" className="share-message">
      {ui.android?tr("请长按选中的链接进行复制。"):ui.mac?tr("请按 ⌘C 复制选中的链接。"):tr("请按 Ctrl+C 复制选中的链接。")}
    </div>}
  </div>;
}

function Invitations({state,view}:{state:ShareView;view:ViewState<ShareView>}){
  const {info}=state;
  if(!info||info.localOnly&&!info.webToken)return null;
  const both=!!info.webToken&&!info.localOnly;
  const client=!info.webToken||both&&!!state.clientInvite;
  const choose=(clientInvite:boolean)=>view.set({...view.read(),clientInvite,manualCopyLink:undefined});
  return <>
    {both?<div className="share-tabs" role="group" aria-label={tr("邀请链接")}>
      <button type="button" id="share-web-tab" aria-pressed={!client} onClick={()=>choose(false)}>
        <Icon name="globe"/>{tr("网页邀请")}
      </button>
      <button type="button" id="share-client-tab" aria-pressed={client} onClick={()=>choose(true)}>
        <Icon name="device"/>{tr("客户端邀请")}
      </button>
    </div>:<strong>{client?tr("客户端邀请"):tr("网页邀请")}</strong>}
    <div className="share-invites">
      {info.webToken&&<InviteRow state={state} web hidden={client}/>}
      {!info.localOnly&&<InviteRow state={state} hidden={!client}/>}
    </div>
    {!info.localOnly&&<Privacy active/>}
  </>;
}

function Addresses({info,open=false}:{info:NonNullable<ShareView["info"]>;open?:boolean}){
  return <details className="share-addresses" open={open}>
    <summary><Icon name="link"/>{tr("端口 ")}{info.port} · {info.ips.length}{tr(" 个网络地址")}<Icon name="arrow"/></summary>
    {info.ips.map(ip=><code key={ip}>{ip}</code>)}
  </details>;
}

function HostSettings({state}:{state:ShareView}){
  const {info,manual,mapping}=state;
  const [expanded,setExpanded]=useState(!!manual);
  if(!info)return null;
  if(info.localOnly)return <Addresses info={info}/>;
  const mapped=mapping?.state==="active";
  return <>
    {!mapped&&<ConnectionStatus state={state}/>}
    <details className="share-settings" open={expanded} onToggle={event=>setExpanded(event.currentTarget.open)}>
      <summary><Icon name="router"/>{tr("连接设置")}
        <span data-mapped={mapped||undefined}>{manual?"frp":mapped?mapping.protocol+tr(" 已映射"):"TCP"} · {info.port}</span><Icon name="arrow"/>
      </summary>
      {mapped&&<ConnectionStatus state={state}/>}
      <NetworkSettings state={state}/>
      <Addresses info={info}/>
    </details>
  </>;
}

function ShareStatus({state}:{state:ShareView}){
  const ui=useWorkspace();
  const {mode,info}=state,invitation=mode==="invitation",joining=mode==="joining",review=mode==="review",guest=mode==="guest";
  return <>
    {guest&&state.readOnly&&<div className="share-local-note"><Icon name="eye"/>{tr("只读共享")}</div>}
    {invitation&&<p>{info?.localOnly?tr("将以独立成员身份加入本机窗口。"):tr("请核对地址，只加入可信的邀请。")}{tr("其他成员可看到你的名称、连接 IP、画板操作和视野，也可让你跟随其画面。平移、缩放或按 Esc 即可退出跟随。")}</p>}
    {joining&&<p role="status">{tr("正在连接主持人并读取画板…")}</p>}
    {(review||guest)&&state.versionWarning&&<div className="share-version" role="alert"><Icon name="info"/>{state.versionWarning}</div>}
    {invitation&&info?.external&&<div className="share-external">{tr("外网 TCP ")}<code>{info.external.ip}:{info.external.port}</code></div>}
    {invitation&&info?.forward&&<div className="share-external">{tr("优先连接 ")}<code>{info.forward.address}</code>{tr("。中转服务器可看到你的连接 IP。若转发失败，将尝试下列地址。")}</div>}
    {ui.webGuest&&invitation&&<div className="share-external"><code>{location.host}</code> · {tr("网页通过 HTTP 加载，请仅在可信网络使用。")}</div>}
    {info&&mode!=="host"&&!review&&!ui.webGuest&&<Addresses info={info} open={invitation}/>}
  </>;
}

function ShareMembers({state}:{state:ShareView}){
  const ui=useWorkspace();
  const {mode,people,me}=state,host=mode==="host",guest=mode==="guest";
  return <section className="share-members">
    <div><strong>{tr("在线成员 · ")}{people.length}</strong>
      {host&&!ui.android&&<Control id="share-add-local" as="button" type="button"><Icon name="add"/>{tr("在本机添加成员")}</Control>}
    </div>
    <ul className="share-people" aria-label={tr("在线成员")}>{people.map(({id})=>
      <li key={id}><i style={{background:memberColor(id)}}/><bdi>{memberLabel(id,people)}{id===me&&tr("（我）")}</bdi></li>)}</ul>
    {host&&people.map(p=>p.versionWarning&&<div key={p.id} className="share-version"><Icon name="info"/>{p.versionWarning}</div>)}
    {guest&&<p>{ui.webGuest?tr("网页成员的设置跟随主持人，可以复制内容，无法打开、保存或导出文件。"):state.readOnly?tr("你可以浏览画板、跟随成员，也可以保存副本。离开共享后可编辑副本。"):tr("离开后仍可编辑并保存本地副本。")}</p>}
  </section>;
}

function ShareHeading({state,close}:{state:ShareView;close:()=>void}){
  const ui=useWorkspace(),title=useView(ui.control("project-title")).caption;
  const {mode,info}=state;
  const joining=mode==="invitation"||mode==="joining";
  const heading=mode==="review"?tr("确认共享版本"):joining?tr("加入共享画板"):
    mode==="host"?(info?.localOnly?tr("仅本机共享"):tr("正在共享此窗口")):
    mode==="guest"?tr("正在协作"):tr("共享画板");
  return <div className="workspace-dialog-heading">
    <div className="share-avatar" data-live={mode==="host"||mode==="guest"||undefined}><Icon name="people"/></div>
    <div className="share-title"><h2 id="share-heading">{heading}</h2>
      {!joining&&mode!=="review"&&<div dir="auto" title={title}>{title||tr("当前画板")}</div>}
    </div>
    <button type="button" className="workspace-command" title={tr("关闭")} aria-label={tr("关闭共享面板")} onClick={close}><HeaderGlyph name="close"/></button>
  </div>;
}

function ShareDialog({view}:{view:ViewState<ShareView>}){
  const ui=useWorkspace(),state=useView(view);
  const {mode,message}=state;
  const [join,setJoin]=useState(false);
  const invitation=mode==="invitation",joining=mode==="joining",review=mode==="review",host=mode==="host",guest=mode==="guest";
  const close=()=>document.querySelector<HTMLDialogElement>("#desktop-share-panel")?.close();
  const switchPage=(next:boolean)=>{
    setJoin(next);
    if(view.read().message)view.set({...view.read(),message:undefined});
  };
  const cancel=<Control as="button" type="button" id="share-stop" className="button">{host?tr("停止共享"):guest?tr("离开共享"):tr("取消")}</Control>;
  return <dialog id="desktop-share-panel" className="workspace-dialog" aria-labelledby="share-heading"
    onClose={e=>{
      if(review||(ui.android||ui.webGuest)&&(invitation||joining))ui.dispatch("share-stop","click",e.nativeEvent);
      if(mode==="idle")switchPage(false);
      if(view.read().manualCopyLink)view.set({...view.read(),manualCopyLink:undefined});
    }}>
    <ShareHeading state={state} close={close}/>
    {mode==="idle"&&(ui.webGuest?!message&&<p>{tr("如需加入共享，请打开主持人发来的完整网页邀请。")}</p>:<StartShare state={state} view={view} join={join} setJoin={switchPage}/>)}
    {mode==="starting"&&<p role="status">{tr("正在创建邀请…")}</p>}
    {host&&<><Invitations state={state} view={view}/><SharePermission state={state}/></>}
    <ShareStatus state={state}/>
    {(host||guest)&&<ShareMembers state={state}/>}
    {host&&<HostSettings state={state}/>}
    {message&&<div role="status" className="share-message">{message}</div>}
    {invitation&&<form onSubmit={e=>{e.preventDefault();ui.dispatch("share-join","click",e.nativeEvent);}}>
      {state.replaceBoard&&<p className="share-replace">{tr("加入成功后，当前画板会保存在应用内，可从最近画板重新打开。")}</p>}
      <ShareName temporary={ui.webGuest}>{name=><div className="workspace-dialog-actions">
        {cancel}<button type="submit" id="share-join" disabled={!name} className="button primary">{tr("确认加入")}</button>
      </div>}</ShareName>
    </form>}
    {(review||joining||host||guest)&&<div className="workspace-dialog-actions">
      {cancel}
      {review?<Control as="button" type="button" id="share-continue" className="button primary">{tr("继续加入")}</Control>:
        !joining&&<button type="button" className="button share-return" onClick={close}>{tr("返回画板")}</button>}
    </div>}
  </dialog>;
}

const actions=localized(()=>({select:"",move:tr(" · 拖动"),draw:tr(" · 绘制"),write:tr(" · 编辑"),press:""}));

type ControlView=(action:ViewAction,target:number)=>void;
export function mountSharing(ui:WorkspaceUI,viewport:HTMLElement,control:ControlView,settings:()=>void){
  const view=new ViewState<ShareView>(idleShare(ui.windows));
  const pointers=new ViewState<readonly PointerView[]>([]);
  const screens=new ViewState<Screens>(new Map());
  const panel=<>
    {createPortal(<link rel="stylesheet" href="./app/share.css"/>,document.head)}
    {createPortal(<ShareDialog view={view}/>,viewport.parentElement!)}
    {createPortal(<SharePointers view={view} positions={pointers}/>,viewport)}
    {createPortal(<SharedRoster view={view} screens={screens} viewport={viewport} control={control} settings={settings}/>,viewport)}
  </>;
  const refresh=()=>{
    const {mode,people,readOnly}=view.read();
    const active=mode==="host"||mode==="guest";
    const caption=active?people.length+tr(" 人在线")+(readOnly?tr(" · 只读"):""):mode==="joining"||mode==="review"?tr("连接中"):tr("共享");
    ui.shareButton.set({caption,active,panel});
  };
  flushSync(refresh);
  const unsubscribe=view.subscribe(refresh);
  const stopLanguage=subscribeLanguage(()=>view.set({...view.read()}));
  // A roster copy can fail while the other invitation is selected in the dialog.
  function selectInvite(web:boolean,link:string){
    flushSync(()=>view.set({...view.read(),clientInvite:!web,manualCopyLink:link,copiedLink:undefined}));
    document.querySelector<HTMLInputElement>(web?"#share-web-link":"#share-link")?.select();
  }
  return {view,pointers,screens,selectInvite,dispose(){stopLanguage();unsubscribe();ui.shareButton.set({caption:tr("共享")});}};
}

type RosterProps={screens:ViewState<Screens>;viewport:HTMLElement;control:ControlView;settings:()=>void};
function SharedRoster({view,...props}:RosterProps&{view:ViewState<ShareView>}){
  const state=useView(view);
  return state.me===undefined?null:<Roster {...props} state={state} me={state.me}/>;
}

function Avatar({id}:{id:number}){
  return <span className="share-person" aria-hidden="true" style={{background:memberColor(id)}}>{id||tr("主")}</span>;
}
function Roster({state,me,...props}:RosterProps&{state:ShareView;me:number}){
  const {people}=state,following=people.find(p=>p.id===me)?.following;
  const viewers=people.filter(p=>p.following===me).length;
  const root=useRef<HTMLElement>(null);
  const [hover,setHover]=useState(false),[pinned,setPinned]=useState(false);
  const open=hover||pinned;
  const dismiss=()=>{setHover(false);setPinned(false);};
  useEffect(()=>{
    const rail=root.current,panel=props.viewport.querySelector("#mind-quick-panel");
    if(!rail||!panel)return;
    const place=()=>{
      // Only compare vertical bounds so moving the rail sideways cannot undo the decision.
      const r=rail.getBoundingClientRect(),p=panel.getBoundingClientRect(),gap=12;
      const clearAbove=r.top-p.bottom-gap;
      const avoid=p.height>0&&clearAbove<0&&p.top<r.bottom+gap;
      rail.toggleAttribute("data-avoid-panel",avoid);
      rail.style.setProperty("--share-inset",avoid?props.viewport.getBoundingClientRect().right-p.left+gap+"px":"");
      // Opening the list must not move the button out from under the pointer.
      rail.style.setProperty("--share-room-above",p.height>0&&clearAbove>=0?clearAbove+r.height/2+"px":"");
    };
    const observer=new ResizeObserver(place);
    for(const element of [props.viewport,panel,rail])observer.observe(element);
    place();
    return ()=>observer.disconnect();
  },[props.viewport]);
  useEffect(()=>{
    if(!open)return;
    const outside=(e:Event)=>{if(!root.current?.contains(e.target as Node))dismiss();};
    document.addEventListener("pointerdown",outside,true);
    document.addEventListener("focusin",outside,true);
    return ()=>{
      document.removeEventListener("pointerdown",outside,true);
      document.removeEventListener("focusin",outside,true);
    };
  },[open]);
  return <aside id="shared-roster" aria-label={tr("在线协作")} ref={root}
    onPointerLeave={()=>setHover(false)}
    onKeyDown={e=>{
      if(e.key!=="Escape"||e.nativeEvent.isComposing)return;
      e.preventDefault();e.stopPropagation();dismiss();
      if(following!==undefined)props.control("stop",following);
      props.viewport.querySelector<HTMLCanvasElement>("#canvas")?.focus({preventScroll:true});
    }}>
    <button type="button" id="share-roster-toggle" aria-expanded={open} aria-pressed={pinned}
      aria-label={tr("在线成员 ")+people.length+tr(" 人，点击")+(pinned?tr("收起"):tr("固定"))+tr("列表")} aria-controls={open?"share-roster-list":undefined}
      onPointerEnter={e=>{if(e.pointerType!=="touch"&&!e.buttons)setHover(true);}}
      onClick={()=>{if(pinned)dismiss();else setPinned(true);}}>
      <span className="share-total"><Icon name="people"/>{people.length}</span>
      {state.readOnly&&<span className="share-view-only" title={tr("只读共享")}><Icon name="eye"/></span>}
      {people.slice(0,4).map(({id})=><Avatar key={id} id={id}/>)}
      {people.length>4&&<span className="share-more">+{people.length-4}</span>}
    </button>
    {!open&&following!==undefined&&<button type="button" className="share-tracking" title={tr("退出跟随（Esc）")} aria-label={tr("退出跟随")+memberLabel(following,people)}
      onClick={()=>props.control("stop",following)}><Icon name="follow"/>{tr("跟随 ")}<bdi>{memberLabel(following,people)}</bdi> ×</button>}
    {!open&&viewers>0&&<span className="share-tracking"><Icon name="present"/>{viewers}{tr(" 人跟随我")}</span>}
    {open&&<RosterList {...props} me={me} state={state}/>}
  </aside>;
}

const percent=(zoom:number)=>zoom<.0001?"<0.01%":Number((zoom*100).toFixed(zoom<.1?2:1))+"%";
function Range({sample}:{sample:Sight}){
  const [x,y,z,w,h]=sample;
  const range=(a:number,size:number)=>Math.round(a-size/z/2)+tr(" 至 ")+Math.round(a+size/z/2);
  return <div className="share-range" title={tr("画布坐标 X ")+range(x,w)+"，Y "+range(y,h)}>
    <Icon name="range"/>{tr("范围 ")}{Math.round(w/z)} × {Math.round(h/z)}<span>{tr("缩放 ")}{percent(z)}</span>
  </div>;
}
function ViewOutline({member,current,target}:{member:number;current:Sight;target:Sight}){
  const [cx,cy,zoom,w,h]=current,[x,y,z,width,height]=target;
  const left=w/2+(x-cx-width/z/2)*zoom,top=h/2+(y-cy-height/z/2)*zoom;
  return <svg id="shared-view-bounds" aria-hidden="true" width="100%" height="100%">
    <rect x={left} y={top} width={width*zoom/z} height={height*zoom/z} stroke={memberColor(member)}
      strokeWidth="2" strokeDasharray="6 4" fill={memberColor(member)} fillOpacity=".045"/>
  </svg>;
}

function RosterList({state,me,screens,viewport,control,settings}:RosterProps&{state:ShareView;me:number}){
  const ui=useWorkspace(),samples=useView(screens),{people,mode}=state;
  const [picked,pick]=useState<number>();
  const own=people.find(p=>p.id===me)!,current=samples.get(me),target=picked===undefined?undefined:samples.get(picked);
  const invite=invitationLink(state),copied=!!invite&&invite===state.copiedLink;
  const web=invitationLink(state,true),webCopied=!!web&&web===state.copiedLink;
  function row({id,ip,views,following}:Member){
    const self=id===me,sample=samples.get(id),watching=own.following===id,presenting=following===me;
    const showIp=!(self&&mode==="host");
    const follow=watching?"stop":"follow",present=presenting?"release":"present";
    const label=memberLabel(id,people),enabled=views&&own.views;
    const canFollow=viewLink(people,me,follow,id);
    const canPresent=viewLink(people,me,present,id);
    return <li key={id} data-person={id} data-active={watching||presenting||undefined}
      onPointerEnter={()=>pick(id)} onPointerLeave={()=>pick(undefined)}
      onFocus={()=>pick(id)} onBlur={()=>pick(undefined)}>
      <Avatar id={id}/>
      <div className="share-person-title"><strong dir="auto" title={label}>{label}</strong>{self&&<span>{tr("我")}</span>}
        {!self&&enabled&&<div>
          <button type="button" aria-pressed={watching} onClick={()=>control(follow,id)}
            disabled={!canFollow} title={!canFollow?tr("请先结束主持或等对方退出跟随"):watching?tr("保留当前位置，退出跟随"):tr("我的画布跟随")+label}>
            <Icon name="follow"/>{watching?tr("退出跟随"):tr("跟随")}</button>
          <button type="button" aria-pressed={presenting} onClick={()=>control(present,id)}
            disabled={!canPresent} title={!canPresent?tr("请先退出跟随或等对方结束主持"):presenting?tr("让对方独立浏览"):tr("让")+label+tr("跟随我的画布")}>
            <Icon name="present"/>{presenting?tr("结束主持"):tr("主持")}</button>
        </div>}
      </div>
      {(showIp||following!==undefined)&&<div className="share-ip" title={showIp?tr("连接 IP，经过转发时可能是代理地址"):undefined}>
        {showIp&&<>IP <bdi>{ip||tr("未提供")}</bdi></>}
        {following!==undefined&&<span>{presenting?tr("跟随我"):tr("跟随 ")+memberLabel(following,people)}</span>}
      </div>}
      {sample?<Range sample={sample}/>:<div className="share-range">{enabled?tr("等待视野同步…"):tr("此连接不支持视野同步")}</div>}
    </li>;
  }
  return <>
    {picked!==undefined&&picked!==me&&target&&current&&
      createPortal(<ViewOutline member={picked} current={current} target={target}/>,viewport)}
    <div id="share-roster-list">
      <div className="share-roster-title"><strong>{tr("在线成员")}</strong><span>{people.length}</span>
        <button type="button" onClick={settings}>{ui.webGuest?tr("共享详情"):tr("共享设置")}<Icon name="arrow"/></button>
      </div>
      <ul aria-label={tr("在线成员与视野")}>{people.map(row)}</ul>
      {mode==="host"&&<div className="share-invite-actions">
        {!ui.android&&<button type="button" onClick={e=>ui.dispatch("share-add-local","click",e.nativeEvent)}>
          <Icon name="add"/>{tr("本机加入")}</button>}
        {state.info?.webToken&&<button type="button" disabled={!web} title={tr("复制网页邀请")}
          onClick={e=>ui.dispatch("share-web-copy","click",e.nativeEvent)}>
          <Icon name={webCopied?"check":"link"}/>{webCopied?tr("已复制"):tr("网页邀请")}</button>}
        {!state.info?.localOnly&&<button type="button" disabled={!invite} title={tr("复制客户端邀请")}
          onClick={e=>ui.dispatch("share-copy","click",e.nativeEvent)}>
          <Icon name={copied?"check":"link"}/>{copied?tr("已复制"):tr("客户端邀请")}</button>}
      </div>}
    </div>
  </>;
}

function SharePointers({view,positions}:{view:ViewState<ShareView>;positions:ViewState<readonly PointerView[]>}){
  const pointers=useView(positions),{notice,people,mode,readOnly}=useView(view);
  return <>
    {mode==="guest"&&readOnly&&<div className="share-read-only-hint"><Icon name="eye"/>{tr("只读共享 · 拖动画布平移")}</div>}
    {!!pointers.length&&<svg id="shared-pointers" aria-hidden="true" width="100%" height="100%">
      {pointers.map(pointer=><MemberPointer key={pointer.member} pointer={pointer} name={memberLabel(pointer.member,people)}/>)}
    </svg>}
    {notice&&<div role="status" className="share-notice">{notice}</div>}
  </>;
}

const MemberPointer=memo(function MemberPointer({pointer,name}:{pointer:PointerView;name:string}){
  const {member,at,action,boxes,stroke}=pointer;
  const label=name+actions[action],color=memberColor(member);
  const width=16+Array.from(label).reduce((w,c)=>w+(c===" "?3:c.charCodeAt(0)<256?7:12),0);
  return <g data-member={member}>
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
});
