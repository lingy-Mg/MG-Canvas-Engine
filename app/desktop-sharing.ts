import {invoke} from "@tauri-apps/api/core";
import {allocateId} from "../core/id.ts";
import {isImageAsset} from "../core/document.ts";
import {screenToWorld} from "../core/geometry.ts";
import type {Point} from "../core/geometry.ts";
import {changeAssets,GuestBoard,HostBoard,openSnapshot} from "../platform/shared-board.ts";
import type {Decision,Proposal,SharedEditor,Snapshot} from "../platform/shared-board.ts";
import {ShareStream} from "../platform/share-stream.ts";
import {decodeBrowserImage,releaseBitmap} from "./image-cache.ts";
import type {ProjectPackage} from "../platform/project.ts";
import type {WorkspaceUI} from "./react/workspace-ui.ts";
import {idleShare,invitationLink,mountSharing} from "./react/DesktopSharing.tsx";
export {sketch} from "./share-presence.ts";
import {projectPointer,readPresence} from "./share-presence.ts";
import type {Presence} from "./share-presence.ts";

type External={ip:string;port:number};
type Forward={address:string;port:number};
type Applied={link:string;forward:Forward};
type Invitation={link?:string|null;port:number;ips:string[];localOnly:boolean;external?:External;forward?:Forward};
type Report={state:"active";external:External;protocol:string;link:string}
  |{state:"failed";message:string}|{state:"off";warning?:string};
export type ShareView={
  mode:"idle"|"starting"|"invitation"|"joining"|"host"|"guest";
  people:number[];me?:number;info?:Invitation;message?:string;notice?:string;copiedLink?:string;
  autoMap?:boolean;localOnly?:boolean;mapping?:Report|{state:"starting"|"stopping"};
  manual?:{address:string;pending?:boolean;error?:string;applied?:Applied};
};
type NativeEvent={kind:"connected"|"left";peer:number}|{kind:"data";peer:number;data:string}
  |{kind:"mapping";report:Report};
type Hooks=SharedEditor&{
  ui:WorkspaceUI;canvas:HTMLCanvasElement;viewport:HTMLElement;signal:AbortSignal;
  blocked:()=>boolean;blank:()=>boolean;adopt:(project:ProjectPackage)=>void;
  preview:(at:Point,pressed:boolean)=>Presence;
};
type Message=Record<string,unknown>;
type Room={
  events:AbortController;
  id:string;generation:symbol;host?:HostBoard;guest?:GuestBoard;
  streams:Map<number,ShareStream>;pointers:Map<number,Presence>;
  queue:{peer:number;message:Message}[];buffered:number;
};
const command=<T=void>(kind:string,args:object={})=>invoke<T>("desktop_share",{action:{kind,...args}});
const validMember=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0&&v<=0xffffffff;
const disconnected="连接已断开，当前窗口保留本地副本。";
const unavailable="无法加入。请检查邀请是否有效、网络是否互通，以及防火墙是否允许连接。";

export function attachSharing(hooks:Hooks){
  const {ui,editor,signal,canvas}=hooks;
  const {view,pointers,dispose}=mountSharing(ui,hooks.viewport);
  const dialog=document.getElementById("desktop-share-panel") as HTMLDialogElement;
  let room:Room|undefined,applying=false,pendingGeneration=editor.generation;
  let noticeTimer=0,drainTimer=0,joinTimer=0,pointerTimer=0,copyTimer=0;
  let mouse:Point|undefined,pressed=false;
  const display=(changes:Partial<ShareView>)=>view.set({...view.read(),...changes});
  const notify=(notice:string)=>{
    clearTimeout(noticeTimer);display({notice});
    noticeTimer=window.setTimeout(()=>display({notice:undefined}),5500);
  };
  const show=()=>{if(!dialog.open)dialog.showModal();};
  const paint=()=>{
    if(!room)return;
    pointers.set(Array.from(room.pointers,([member,p])=>projectPointer(member,p,editor.camera)));
  };
  function stop(reason?:string){
    const old=room;
    if(view.read().mode==="invitation")void command("cancel").catch(()=>{});
    room=undefined;clearTimeout(drainTimer);clearTimeout(joinTimer);clearTimeout(pointerTimer);clearTimeout(copyTimer);pointerTimer=0;
    old?.events.abort();mouse=undefined;pressed=false;
    for(const stream of old?.streams.values()??[])stream.close();
    if(old)void command("stop",{id:old.id}).catch(()=>{});
    pointers.set([]);view.set({...idleShare(),message:reason});
    if(reason&&!signal.aborted)notify(reason);
  }
  function fail(r:Room){
    if(room!==r)return;
    stop(r.host?"共享连接已关闭。":r.guest?disconnected:unavailable);
  }
  function local(){
    const r=room;
    if(!r||applying)return;
    if(r.generation!==editor.generation){stop("已切换画板，共享已结束。");return;}
    try{
      const decision=r.host?.local();
      if(decision)broadcast(r,decision);
      const edit=r.guest?.local();
      if(edit)r.streams.get(0)?.send(edit);
    }catch{stop("无法同步这次修改。已停止共享并保留当前画板。");}
  }
  function changed(){
    if(applying)return;
    local();
    if(room?.pointers.size)paint();
    schedulePointer();
  }

  function broadcast(r:Room,message:object,pointer?:number){
    for(const [id,stream] of r.streams)if(id!==pointer)stream.send(message,pointer);
  }
  function roster(r:Room){
    const people=[0,...r.streams.keys()];
    display({people});broadcast(r,{kind:"members",people});
  }
  function members(r:Room,value:unknown,me:number){
    if(!Array.isArray(value)||value.length>17||!value.every(validMember)||
      !value.includes(me)||value[0]!==0||new Set(value).size!==value.length)throw Error();
    display({people:value});
    for(const id of r.pointers.keys())if(!value.includes(id))r.pointers.delete(id);
    paint();
  }
  function drop(r:Room,peer:number){
    if(room!==r)return;
    if(!r.host){fail(r);return;}
    r.streams.get(peer)?.close();
    if(r.streams.delete(peer)){
      r.pointers.delete(peer);paint();roster(r);
      void command("disconnect",{id:r.id,peer}).catch(()=>{});
    }
  }
  function connect(r:Room,peer:number){
    const stream=new ShareStream(data=>command("send",{id:r.id,peer,data}),()=>drop(r,peer));
    r.streams.set(peer,stream);
    if(r.host){
      stream.send({kind:"welcome",me:peer,people:[0,...r.streams.keys()],snapshot:r.host.snapshot()});
      roster(r);
      for(const [member,presence] of r.pointers)stream.send({kind:"pointer",member,presence},member);
      schedulePointer();
    }
  }
  function apply(r:Room,peer:number,message:Message){
    applying=true;
    try{
      if(r.host){
        const decision=r.host.receive(peer,message as Proposal);
        if(decision.kind==="reject")r.streams.get(peer)?.send(decision);
        else broadcast(r,decision);
      }else if(r.guest){
        const {conflict,next}=r.guest.receive(message as Decision);
        if(conflict)notify("同一内容已有新修改，未能合并这次操作。已显示主持人确认的版本。");
        if(next)r.streams.get(0)?.send(next);
      }
    }finally{applying=false;}
  }
  function drain(r:Room){
    if(room!==r)return;
    while(r.queue.length){
      if(hooks.blocked()){
        clearTimeout(drainTimer);drainTimer=window.setTimeout(()=>drain(r),60);return;
      }
      const {peer,message}=r.queue.shift()!;
      if(!r.streams.has(peer))continue;
      try{apply(r,peer,message);}catch{drop(r,peer);if(room!==r)return;}
    }
    r.buffered=0;
  }
  async function checkImages(r:Room,assets:ProjectPackage["assets"]){
    for(const {meta,bytes} of assets){
      if(r!==room)return;
      if(!isImageAsset(meta))continue;
      const image=await decodeBrowserImage(bytes,{mime:meta.mime,width:meta.pixelWidth,height:meta.pixelHeight},{signal});
      releaseBitmap(image.handle);
      if(image.width!==meta.pixelWidth||image.height!==meta.pixelHeight)throw Error("图片尺寸不一致。");
    }
  }
  async function receive(r:Room,peer:number,message:Message){
    if(!r.host&&!r.guest){
      if(message.kind!=="welcome"||!validMember(message.me)||!message.me)return fail(r);
      const snapshot=message.snapshot as Snapshot;
      const project=openSnapshot(snapshot);
      await checkImages(r,project.assets);
      if(room!==r)return;
      if(!hooks.blank()||hooks.blocked())return stop("当前窗口已有修改，未替换画板。请重新打开邀请。");
      members(r,message.people,message.me);
      applying=true;
      try{
        hooks.adopt(project);r.generation=editor.generation;
        r.guest=new GuestBoard(hooks,message.me,snapshot.seq);
      }finally{applying=false;}
      clearTimeout(joinTimer);
      display({mode:"guest",me:message.me,message:undefined,info:undefined});
      dialog.close();canvas.focus({preventScroll:true});notify("已加入共享画板。");
      return;
    }
    if(message.kind==="pointer"){
      const member=r.host?peer:message.member;
      if(!validMember(member)||!view.read().people.includes(member)||member===view.read().me)return;
      const presence=readPresence(message.presence);
      if(presence)r.pointers.set(member,presence);else r.pointers.delete(member);
      if(r.host)broadcast(r,{kind:"pointer",member,presence},member);
      paint();return;
    }
    if(!r.host&&message.kind==="members"){members(r,message.people,view.read().me!);return;}
    if(r.host?message.kind!=="edit":message.kind!=="commit"&&message.kind!=="reject")throw Error();
    if(message.kind!=="reject"){
      const edit=message as Proposal;
      if(edit.delta.assets.some(isImageAsset))await checkImages(r,changeAssets(edit));
      if(room!==r||!r.streams.has(peer))return;
    }
    if(r.queue.length||hooks.blocked()){
      r.buffered+=JSON.stringify(message).length;
      if(r.buffered>80*1024*1024||r.queue.length>=256)return drop(r,peer);
      r.queue.push({peer,message});drain(r);
    }else apply(r,peer,message);
  }
  async function applyForward(r:Room){
    const {manual,info,autoMap}=view.read();
    if(!r.host||!manual||manual.pending||autoMap||info?.localOnly)return;
    const pending={address:manual.address.trim(),pending:true};
    display({manual:pending,message:undefined});
    try{
      const applied=await command<Applied>("forward",{id:r.id,address:pending.address});
      if(room===r&&view.read().manual===pending)display({manual:{address:applied.forward.address,applied}});
    }catch(error){
      if(room===r&&view.read().manual===pending)display({manual:{address:pending.address,
        error:typeof error==="string"?error:"无法更新外网邀请，请检查地址和端口。"}});
    }
  }
  async function mapPort(r:Room,enabled:boolean,manual?:ShareView["manual"]){
    const previous=view.read();
    if(!r.host||previous.info?.localOnly||previous.mapping?.state==="stopping")return;
    display({autoMap:enabled,manual,mapping:{state:enabled?"starting":"stopping"},message:undefined});
    try{await command("mapping",{id:r.id,enabled});}
    catch{
      if(room===r)display({autoMap:!enabled,manual:previous.manual,mapping:previous.mapping,message:"更改映射失败，请重试。"});
    }
  }
  function mapped(report:Report){
    const previous=view.read().mapping;
    if(previous?.state==="stopping"&&report.state!=="off")return;
    const changed=report.state==="active"&&previous?.state==="active"&&previous.link!==report.link;
    const message=changed?"外网地址或端口已更改，请重新复制邀请。":undefined;
    display({mapping:report,autoMap:report.state==="active",message});
    if(!dialog.open){
      const text=message??(report.state==="failed"?report.message:report.state==="off"?report.warning:undefined);
      if(text)notify(text);
    }
  }
  async function poll(r:Room){
    try{
      while(room===r){
        const event=await command<NativeEvent>("receive",{id:r.id});
        if(room!==r)return;
        if(event.kind==="mapping"){mapped(event.report);continue;}
        const {peer}=event;
        if(event.kind==="connected")connect(r,peer);
        else if(event.kind==="left")drop(r,peer);
        else try{
          const message=r.streams.get(peer)?.receive(event.data);
          if(message)await receive(r,peer,message);
        }catch{drop(r,peer);}
      }
    }catch{fail(r);}
  }
  async function start(invitation?:Invitation){
    if(room||signal.aborted)return;
    if(hooks.blocked())return display({message:"请先完成当前编辑或文件操作。"});
    if(invitation&&(!hooks.blank()||editor.generation!==pendingGeneration))return stop("画板已更改，请重新打开邀请。");
    const draft=view.read(),localOnly=!invitation&&!!draft.localOnly;
    const manual=localOnly||invitation?undefined:draft.manual;
    if(manual&&!manual.address.trim())return display({manual:{...manual,error:"请填写服务器地址和外部端口。"}});
    const id=allocateId("share");
    const r:Room={id,events:new AbortController(),generation:editor.generation,streams:new Map(),pointers:new Map(),queue:[],buffered:0};
    room=r;
    watch(r.events.signal);
    const autoMap=!localOnly&&!invitation&&!manual&&!!draft.autoMap;
    display({mode:invitation?"joining":"starting",message:undefined,autoMap,manual});
    try{
      const info=invitation?await command("join",{id}):
        await command<Invitation&{manual?:Applied}>("host",{id,localOnly,forward:manual?.address.trim()});
      if(room!==r){await command("stop",{id});return;}
      if(info){
        r.host=new HostBoard(hooks);
        const {manual:applied,...base}=info;
        display({mode:"host",people:[0],me:0,info:base,manual:applied?{address:applied.forward.address,applied}:undefined});
        if(autoMap)void mapPort(r,true);
      }else joinTimer=window.setTimeout(()=>{if(room===r&&!r.guest)fail(r);},45_000);
      void poll(r);
    }catch(error){
      if(room!==r)return;
      const message=typeof error==="string"?error:"无法启动共享。";
      stop(message);
      // A retry must not silently turn an explicitly disabled mapping back on.
      if(!invitation)view.set({...draft,message});
    }
  }

  function schedulePointer(){
    if(pointerTimer||!room?.streams.size)return;
    pointerTimer=window.setTimeout(()=>{
      pointerTimer=0;
      const r=room,member=view.read().me;
      if(!r||member===undefined)return;
      const bounds=canvas.getBoundingClientRect();
      const at=mouse&&screenToWorld({x:mouse.x-bounds.left,y:mouse.y-bounds.top},editor.camera);
      const presence=at?hooks.preview(at,pressed):null;
      broadcast(r,{kind:"pointer",member,presence},member);
    },40);
  }
  const hide=()=>{if(mouse){mouse=undefined;pressed=false;schedulePointer();}};
  function watch(signal:AbortSignal){
    signal.addEventListener("abort",editor.listen(changed),{once:true});
    for(const type of ["pointerdown","pointermove","pointerup"] as const)canvas.addEventListener(type,event=>{
      if(event.type==="pointerup"&&event.pointerType==="touch"){hide();return;}
      mouse={x:event.clientX,y:event.clientY};pressed=!!event.buttons;schedulePointer();
    },{capture:true,signal});
    for(const type of ["pointerleave","pointercancel"])canvas.addEventListener(type,hide,{signal});
    window.addEventListener("blur",hide,{signal});
  }
  ui.on("share-host","click",()=>{if(view.read().mode==="idle")void start();});
  ui.on("share-scope","change",event=>{
    if(view.read().mode==="idle")display({localOnly:(event.target as HTMLSelectElement).value==="local",message:undefined});
  });
  ui.on("share-map","change",()=>{
    const state=view.read();
    if(state.localOnly)return;
    if(state.mode==="idle")display({autoMap:!state.autoMap,manual:undefined,message:undefined});
    else if(room&&state.mode==="host"&&state.mapping?.state!=="stopping")void mapPort(room,!state.autoMap);
  });
  ui.on("share-manual","click",()=>{
    const state=view.read();
    if(state.mapping?.state==="stopping"||state.localOnly||state.info?.localOnly)return;
    const manual=state.manual?undefined:{address:""};
    if(room&&state.mode==="host"&&state.autoMap)return void mapPort(room,false,manual);
    display({manual,autoMap:false,message:undefined,
      mapping:state.mapping?.state==="failed"?undefined:state.mapping});
  });
  ui.on("share-address","change",event=>{
    if(view.read().manual)display({manual:{address:(event.target as HTMLInputElement).value},message:undefined});
  });
  ui.on("share-forward-apply","click",()=>{if(room)void applyForward(room);});
  ui.on("share-add-local","click",async()=>{
    const r=room;
    if(!r?.host)return;
    try{
      await command("openLocal",{id:r.id});
      if(room===r)dialog.close();
    }catch{if(room===r)display({message:"无法打开成员窗口，请重试。"});}
  });
  ui.on("share-join","click",()=>{if(view.read().mode==="invitation")void start(view.read().info);});
  ui.on("share-stop","click",()=>{
    const pending=room?.guest?.waiting;
    stop();dialog.close();
    if(pending)notify("离开时仍有修改未确认同步，请保留本地副本。");
  });
  ui.on("share-open","click",()=>{
    const input=dialog.querySelector<HTMLInputElement>("#share-input");
    if(!input?.value.trim())return;
    void command("open",{link:input.value.trim()}).then(()=>{if(input.isConnected)dialog.close();},
      ()=>{if(input.isConnected)display({message:"无法打开邀请，请检查链接是否完整。"});});
  });
  ui.on("share-copy","click",async()=>{
    const link=invitationLink(view.read());
    if(!link)return;
    try{
      await navigator.clipboard.writeText(link);
      if(invitationLink(view.read())!==link)return;
      display({copiedLink:link,message:undefined});
      clearTimeout(copyTimer);
      copyTimer=window.setTimeout(()=>display({copiedLink:undefined}),2000);
    }catch{
      if(invitationLink(view.read())!==link)return;
      dialog.querySelector<HTMLInputElement>("#share-link")?.select();
      display({copiedLink:undefined,message:"请按 Ctrl+C 复制选中的链接。"});
    }
  });
  signal.addEventListener("abort",()=>{clearTimeout(noticeTimer);stop();dispose();},{once:true});
  return async (invited:boolean)=>{
    if(invited){
      const info=await command<Invitation|null>("pending");
      if(!info||signal.aborted||room)return;
      pendingGeneration=editor.generation;
      display({mode:"invitation",info});
    }
    document.querySelector<HTMLDialogElement>("#desktop-file-center")?.close();
    show();
  };
}
