import {createPortal,flushSync} from "react-dom";
import {ViewState} from "./workspace-ui.ts";
import type {WorkspaceUI} from "./workspace-ui.ts";
import type {ShareView} from "../desktop-sharing.ts";
import type {PointerView} from "../share-presence.ts";
import {useState} from "react";
import {memberColor,memberLabel} from "../share-presence.ts";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./HeaderCanvasActions.tsx";

export function invitationLink({manual,mapping,info}:ShareView){
  if(manual)return manual.applied?.link;
  if(mapping?.state==="starting"||mapping?.state==="stopping")return;
  return mapping?.state==="active"?mapping.link:info?.link;
}

function ShareDialog({view}:{view:ViewState<ShareView>}){
  const ui=useWorkspace(),state=useView(view);
  const {mode,people,me,info,message,mapping,autoMap,manual}=state;
  const [link,setLink]=useState("");
  const invitation=mode==="invitation",joining=mode==="joining",host=mode==="host";
  const inviteLink=invitationLink(state);
  const external=mapping?.state==="active"?mapping.external:info?.external;
  const network=<section className="share-network" aria-label="网络设置">
    <label className="share-map-row" htmlFor="share-map">
      自动映射路由器端口
      <Control as="input" type="checkbox" role="switch" id="share-map" checked={!!autoMap}
        disabled={!!manual||mapping?.state==="stopping"} aria-describedby="share-map-help"/>
    </label>
    <div id="share-map-help">{manual?"使用已有 TCP 转发，不再申请路由器映射。":autoMap
      ?"共享时仅为此窗口申请临时 TCP 映射。成功后邀请会包含公网 IP 和外部端口。仅本机测试不映射。"
      :"需要跨网络加入时开启。只在共享期间尝试，默认关闭。"}</div>
    <div role="status" className="share-map-status">
      {mapping?.state==="starting"&&"正在向路由器申请临时端口…"}
      {mapping?.state==="stopping"&&"正在撤销路由器映射…"}
      {mapping?.state==="failed"&&mapping.message}
      {mapping?.state==="off"&&mapping.warning}
      {mapping?.state==="active"&&<>
        <strong>{mapping.protocol} 已映射</strong>
        <code>外网 {mapping.external.ip}:{mapping.external.port} → 本机 {info?.port}</code>
        请复制最新邀请。外网能否连接还取决于防火墙和上级网络。
      </>}
    </div>
    <div className="share-manual">
      <label className="share-map-row" htmlFor="share-manual">
        手动指定外网地址（frp）
        <Control as="input" type="checkbox" role="switch" id="share-manual" checked={!!manual}
          disabled={!!autoMap||mapping?.state==="stopping"} aria-describedby="share-forward-help"/>
      </label>
      <div id="share-forward-help">{manual?
        <>填写 frps 服务器的 IP 或域名和 <code>remotePort</code>，请勿填写控制端口 <code>serverPort</code>。</>:
        autoMap?"如已配置 frp，请先关闭自动映射。":"已有 frp 或手动转发规则？用服务器地址和外部端口生成邀请。"}</div>
      {manual&&<>
        <form className="share-link-row" onSubmit={e=>{
          e.preventDefault();ui.dispatch(host?"share-forward-apply":"share-host","click",e.nativeEvent);
        }}>
          <Control as="input" id="share-address" value={manual.address} type="text" autoComplete="off"
            spellCheck={false} maxLength={265} aria-label="外网地址和端口" placeholder="frp.example.com:6000"
            aria-invalid={!!manual.error} aria-describedby="share-forward-help share-forward-target"/>
          {host&&<button className="button" type="submit" id="share-forward-apply"
            disabled={!manual.address.trim()||manual.pending||!!manual.applied}>{manual.applied?"已应用":"应用地址"}</button>}
        </form>
        <div id="share-forward-target">{host&&info?
          <>本窗口 <strong>localPort = {info.port}</strong>，请核对 frpc 的转发目标{info.port!==45870?"，本窗口未使用默认端口":""}。</>:
          "共享后请核对本机端口。支持域名、IPv4 或 [IPv6]:端口，端口范围 1024–65535。"}</div>
        {manual.error&&<div className="share-map-status" role="alert">{manual.error}</div>}
        {manual.applied&&<div className="share-map-status" role="status">
          <strong>优先连接 {manual.applied.forward.address}</strong>。请复制新邀请。未检测转发是否可达，邀请仍含本机真实 IP。
        </div>}
      </>}
    </div>
    <details className="share-firewall">
      <summary>防火墙与端口 · TCP {info?.port??"45870–45889"}</summary>
      <p>默认监听 TCP 45870。多开或端口被占用时，依次尝试 45871–45889。每个共享窗口占用一个端口。</p>
      <p>在 Windows 防火墙中为 mg-canvas-desktop.exe 添加入站规则，选择可信网络和允许的来源。只开当前端口即可，多开可用 45870–45889。仅本机测试无需放行。</p>
      <p>自动映射使用 PCP、NAT-PMP 或 UPnP，外部端口可能不同。软件不会修改防火墙。关闭映射后已有连接仍可继续，撤销邀请请停止共享。</p>
    </details>
  </section>;
  const close=()=>document.querySelector<HTMLDialogElement>("#desktop-share-panel")?.close();
  return <dialog id="desktop-share-panel" className="workspace-dialog" aria-labelledby="share-heading">
    <div className="workspace-dialog-heading">
      <h2 id="share-heading">{invitation||joining?"加入共享画板":host?(info?.localOnly?"仅本机共享":"正在共享此窗口"):mode==="guest"?"正在协作":"共享画板"}</h2>
      <button type="button" className="workspace-command" title="关闭" aria-label="关闭共享面板" onClick={close}><HeaderGlyph name="close"/></button>
    </div>
    {mode==="idle"&&<>
      <p>邀请会分享本机的<strong>真实 IP 地址</strong>（含内网、IPv6，可能含公网或 VPN 地址）、端口和临时密钥。持有者可查看和编辑整张画板，包括附件和隐藏图层。</p>
      {network}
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
    {invitation&&<p>{info?.localOnly?"将以独立成员身份加入本机窗口，编辑和指针会实时同步。":"直连时主持人可看到你的连接 IP 和画板操作。请核对地址，只加入可信的邀请。"}</p>}
    {joining&&<p>正在连接主持人并读取画板…</p>}
    {host&&info&&<>
      <p>{info.localOnly?"仅允许本机窗口加入。每添加一个成员，都会打开一个独立窗口。":"邀请包含真实 IP 地址和临时密钥，只发给信任的人。停止共享或切换画板后，链接失效。"}</p>
      {!info.localOnly&&network}
      {info.link&&<div className="share-link-row">
        <input id="share-link" type="text" readOnly value={inviteLink??""} placeholder={manual?"请先应用外网地址":"正在更新邀请…"} aria-label="邀请链接" onFocus={e=>e.currentTarget.select()}/>
        <Control as="button" type="button" id="share-copy" disabled={!inviteLink} className="button primary">复制链接</Control>
      </div>}
      <Control as="button" type="button" id="share-add-local" className={info.localOnly?"button primary":"button"}>在本机添加成员</Control>
    </>}
    {invitation&&external&&<div className="share-external">外网 TCP <code>{external.ip}:{external.port}</code></div>}
    {invitation&&info?.forward&&<div className="share-external">
      优先连接手动映射的 TCP 地址 <code>{info.forward.address}</code>。中转服务器可看到你的连接 IP。若转发失败，将尝试下列地址。
    </div>}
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
