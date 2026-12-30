import {tr} from "./i18n.ts";
import {invoke} from "@tauri-apps/api/core";
import {getDesktopVersion} from "./desktop-bridge.ts";
import {allocateId} from "../core/id.ts";
import {isImageAsset} from "../core/document.ts";
import type {BoardDocument} from "../core/document.ts";
import {screenToWorld} from "../core/geometry.ts";
import type {Camera,Point} from "../core/geometry.ts";
import {compactChange,GuestBoard,HostBoard,openSnapshot,probeChange,readShareAccess} from "../platform/shared-board.ts";
import type {Ack,Decision,Proposal,ShareAccess,SharedEditor,Snapshot} from "../platform/shared-board.ts";
import {EditInbox,ShareStream,withinInboxLimit} from "../platform/share-stream.ts";
import {decodeBrowserImage,releaseBitmap} from "./image-cache.ts";
import type {ProjectPackage} from "../platform/project.ts";
import type {WorkspaceUI} from "./react/workspace-ui.ts";
import {idleShare,mountSharing} from "./react/DesktopSharing.tsx";
import {invitationLink} from "./share-invitation.ts";
import {WebPeer,webToken} from "./web-sharing.ts";
import type {WebJoin} from "./workspace-source.ts";
export {sketch} from "./share-presence.ts";
import {decodePointers,encodePointer,memberLabel,PointerTrack,readPresence} from "./share-presence.ts";
import type {Presence} from "./share-presence.ts";
import {shareName} from "./share-name.ts";
import {linkViews,readMembers,readViews,shareVersion,validMember,versionWarning,watchViews} from "./share-views.ts";
import type {Member,ViewAction} from "./share-views.ts";
import type {FilePreviews} from "./file-previews.ts";
import {ShareFileScroll} from "./share-file-scroll.ts";
import {motionAllowed} from "./motion-preference.ts";

type External={ip:string;port:number};
type Forward={address:string;port:number};
type Applied={link:string;forward:Forward};
type Invitation={link?:string|null;webToken?:string;port:number;ips:string[];localOnly:boolean;external?:External;forward?:Forward};
type Report={state:"active";external:External;protocol:string;link:string}
  |{state:"failed";message:string}|{state:"off";warning?:string};
export type ShareView={
  mode:"idle"|"starting"|"invitation"|"joining"|"review"|"host"|"guest";
  versionWarning?:string;replaceBoard?:boolean;webAddress?:string;clientInvite?:boolean;readOnly?:boolean;
  people:Member[];me?:number;info?:Invitation;message?:string;notice?:string;copiedLink?:string;manualCopyLink?:string;
  autoMap?:boolean;localOnly?:boolean;mapping?:Report|{state:"starting"|"stopping"};
  manual?:{address:string;pending?:boolean;error?:string;applied?:Applied};
};
type NativeEvent={kind:"connected";peer:number;realtime:boolean;web?:boolean;ip?:string;localIp?:string}|{kind:"left";peer:number}|{kind:"data"|"preview"|"view";peer:number;data:string}
  |{kind:"mapping";report:Report};
type Hooks=SharedEditor&{
  webJoin?:WebJoin;
  files:FilePreviews;
  ui:WorkspaceUI;canvas:HTMLCanvasElement;viewport:HTMLElement;signal:AbortSignal;
  boardCamera:()=>Camera;
  copyLink:(link:string)=>Promise<void>;saveBeforeJoin:()=>Promise<boolean>;
  blocked:()=>boolean;blank:()=>boolean;adopt:(project:ProjectPackage)=>void;
  setReadOnly:(value:boolean)=>void;
  preview:(at:Point,pressed:boolean)=>Presence;
};
type Message=Record<string,unknown>;
type Room={
  preferences:Map<number,()=>void>;
  web?:WebPeer;
  files:ShareFileScroll;
  events:AbortController;
  id:string;generation:symbol;host?:HostBoard;guest?:GuestBoard;
  version?:string;name?:string;accessRevision?:number;
  review?:{welcome:Message;queued:{message:Message;size:number}[];size:number};
  streams:Map<number,ShareStream>;pointers:Map<number,PointerTrack>;
  views:ReturnType<typeof watchViews>;offered?:boolean;ip?:string;localIp?:string;stopping?:number;
  inbox:EditInbox<Message>;outgoing:Map<number,string>;lastPointer?:string;
};
const command=<T=void>(kind:string,args:object={})=>invoke<T>("desktop_share",{action:{kind,...args}});

export function attachSharing(hooks:Hooks){
  const {ui,editor,signal,canvas,webJoin}=hooks;
  const {view,pointers,screens,selectInvite,dispose}=mountSharing(ui,hooks.viewport,control,()=>show());
  const dialog=document.getElementById("desktop-share-panel") as HTMLDialogElement;
  let room:Room|undefined,applying=false,pendingGeneration=editor.generation;
  let pendingRevision=editor.history.revision;
  const canJoin=()=>ui.android?editor.history.revision===pendingRevision:hooks.blank();
  let noticeTimer=0,joinTimer=0,pointerFrame=0,paintFrame=0,copyTimer=0,lastSample=0;
  let followNotice=false;
  let mouse:Point|undefined,pressed=false;
  const display=(changes:Partial<ShareView>)=>view.set({...view.read(),...changes});
  const notify=(notice:string,tracking=false)=>{
    followNotice=tracking;
    clearTimeout(noticeTimer);display({notice});
    noticeTimer=window.setTimeout(()=>display({notice:undefined}),5500);
  };
  const show=()=>{if(!dialog.open)dialog.showModal();};
  const paint=()=>{
    if(!room||paintFrame)return;
    paintFrame=requestAnimationFrame(()=>{
      paintFrame=0;
      if(!room)return;
      const now=performance.now(),camera=editor.camera,smooth=motionAllowed();
      let moving=false;
      const positions=Array.from(room.pointers.values(),track=>{
        const pointer=track.project(camera,now,smooth);
        moving||=track.moving;
        return pointer;
      });
      const old=pointers.read();
      if(old.length!==positions.length||positions.some((p,i)=>p!==old[i]))pointers.set(positions);
      if(moving)paint();
    });
  };
  function stop(reason?:string){
    const old=room;
    if(webJoin)webJoin.token="";
    else if(view.read().mode==="invitation"||ui.android&&view.read().mode==="joining")void command("cancel").catch(()=>{});
    room=undefined;clearTimeout(joinTimer);clearTimeout(copyTimer);clearTimeout(noticeTimer);followNotice=false;
    cancelAnimationFrame(pointerFrame);cancelAnimationFrame(paintFrame);pointerFrame=paintFrame=lastSample=0;
    old?.inbox.close();old?.outgoing.clear();
    old?.preferences.forEach(unsubscribe=>unsubscribe());
    old?.events.abort();mouse=undefined;pressed=false;
    if(old?.guest)hooks.setReadOnly(false);
    for(const stream of old?.streams.values()??[])stream.close();
    if(old){
      old.review=undefined;
      if(webJoin)old.web?.close();
      else void command("stop",{id:old.id}).catch(()=>{});
    }
    pointers.set([]);screens.set(new Map());view.set({...idleShare(ui.windows),message:reason});
    if(reason&&!signal.aborted)notify(reason);
  }
  function fail(r:Room){
    if(room!==r)return;
    stop(r.host?tr("共享连接已关闭。"):r.guest?tr("连接已断开，当前窗口保留本地副本。"):tr("无法加入。请检查邀请是否有效、网络是否互通，以及防火墙是否允许连接。"));
  }
  function local(){
    const r=room;
    if(!r||applying)return;
    if(r.generation!==editor.generation){stop(tr("已切换画板，共享已结束。"));return;}
    try{
      if(r.host){
        const before=r.host.document,decision=r.host.local();
        if(decision?.kind==="commit")publish(r,before,decision);
      }
      const edit=r.guest?.local();
      if(edit)r.streams.get(0)?.send(edit);
    }catch{stop(tr("无法同步这次修改。已停止共享并保留当前画板。"));}
  }
  function changed(){
    if(applying)return;
    local();
    if(room?.pointers.size)paint();
    schedulePointer();
  }

  function publish(r:Room,before:BoardDocument,message:Extract<Decision,{kind:"commit"}>,ticket?:number){
    let legacy:string|undefined,compact:string|undefined;
    for(const [id,stream] of r.streams){
      if(!stream.realtime)stream.sendJSON(legacy??=JSON.stringify(message));
      else if(id===message.author)stream.send({kind:"ack",seq:message.seq,ticket});
      else stream.sendJSON(compact??=JSON.stringify(compactChange(before,message)));
    }
  }
  function updatePeople(r:Room,people:Member[]){
    const {me,people:previous}=view.read();
    const leader=people.find(p=>p.id===me)?.following;
    if(followNotice&&leader===undefined){
      followNotice=false;clearTimeout(noticeTimer);display({people,notice:undefined});
    }else display({people});
    r.views.update(me!,people);
    if(leader!==undefined&&previous.find(p=>p.id===me)?.following!==leader)
      notify(tr("正在跟随")+memberLabel(leader,people)+tr("，平移、缩放或按 Esc 退出。"),true);
    for(const id of r.pointers.keys())if(!people.some(p=>p.id===id))r.pointers.delete(id);
    paint();
  }
  function roster(r:Room,people:Member[]){
    updatePeople(r,people);
    const base={kind:"members",people:people.map(p=>p.id),access:r.host!.access};
    const legacy=JSON.stringify(base);
    const details=people.map(({id,views,ip,following,name})=>views?{id,views,ip,following,name}:{id,views});
    const views=Array.from(r.views.screens,([id,sample])=>[id,...sample]);
    const current=JSON.stringify({...base,details,views});
    for(const {id,views} of people)r.streams.get(id)?.sendJSON(views?current:legacy);
  }
  function control(action:ViewAction,target:number){
    const r=room,{people,me}=view.read();
    if(!r||me===undefined)return;
    const next=linkViews(people,me,action,target);
    if(next===people)return;
    if(r.host)roster(r,next);
    else{
      if(action==="stop"){r.stopping=target;updatePeople(r,next);}
      r.streams.get(0)?.send({kind:"link",action,target});
    }
  }
  function drop(r:Room,peer:number){
    if(room!==r)return;
    if(!r.host){fail(r);return;}
    r.streams.get(peer)?.close();
    if(r.streams.delete(peer)){
      r.preferences.get(peer)?.();r.preferences.delete(peer);
      r.files.leave(peer);
      r.host.leave(peer);r.inbox.remove(peer);r.outgoing.delete(peer);
      roster(r,view.read().people.filter(p=>p.id!==peer).map(p=>p.following===peer?{...p,following:undefined}:p));
      void command("disconnect",{id:r.id,peer}).catch(()=>{});
    }
  }
  function connect(r:Room,{peer,realtime,web,ip,localIp}:Extract<NativeEvent,{kind:"connected"}>){
    const stream=new ShareStream(data=>r.web?r.web.send(data):command("send",{id:r.id,peer,data}),()=>drop(r,peer),realtime);
    r.streams.set(peer,stream);
    if(r.host){
      // The transport identifies browser peers. A native client cannot opt in
      // through a ready message. Send settings before rendering the first board.
      if(web)r.preferences.set(peer,ui.preferences.follow(values=>stream.send({kind:"preferences",values})));
      stream.send({kind:"welcome",me:peer,people:[0,...r.streams.keys()],version:r.version,access:r.host.access,
        views:realtime?1:undefined,names:realtime?1:undefined,fileScroll:realtime?1:undefined,
        filePositions:realtime?hooks.files.snapshot(r.host.document):undefined,snapshot:r.host.snapshot()});
      const warning=realtime?undefined:versionWarning(r.version,undefined,tr("成员 ")+peer);
      roster(r,[...view.read().people,{id:peer,ip,views:false,versionWarning:warning}]);
      if(warning&&!dialog.open)notify(warning);
      if(!realtime){
        for(const [member,track] of r.pointers)stream.send({kind:"pointer",member,presence:track.target},member);
        r.lastPointer=undefined;schedulePointer();
      }
    }else{r.ip=ip;r.localIp=localIp;}
  }
  function apply(r:Room,peer:number,message:Message){
    if(message.kind==="fileScroll"){
      r.files.receive(peer,editor.doc,message);
      return;
    }
    applying=true;
    try{
      if(r.host){
        const stream=r.streams.get(peer);
        if(!stream)return;
        const before=r.host.document,proposal=message as Proposal;
        const decision=r.host.receive(peer,proposal,stream.realtime);
        if(decision.kind==="reject")stream.send(decision);
        else publish(r,before,decision,proposal.ticket);
      }else if(r.guest&&message.kind==="access"){
        const access=message.access as ShareAccess;
        r.guest.setAccess(access);
        if(!access.readOnly&&r.accessRevision===access.revision){
          hooks.setReadOnly(false);display({readOnly:false});
          notify(tr("发起人已允许成员编辑画板。"));
        }
      }else if(r.guest){
        const {conflict,next}=r.guest.receive(message as Decision|Ack);
        if(conflict)notify(tr("同一内容已有新修改，未能合并这次操作。已显示主持人确认的版本。"));
        if(next)r.streams.get(0)?.send(next);
      }
    }finally{applying=false;}
  }
  async function checkImages(r:Room,assets:ProjectPackage["assets"]){
    for(const {meta,bytes} of assets){
      if(r!==room)return;
      if(!isImageAsset(meta))continue;
      const image=await decodeBrowserImage(bytes,{mime:meta.mime,width:meta.pixelWidth,height:meta.pixelHeight},{signal:r.events.signal});
      releaseBitmap(image.handle);
      if(image.width!==meta.pixelWidth||image.height!==meta.pixelHeight)throw Error(tr("图片尺寸不一致。"));
    }
  }
  async function welcome(r:Room,peer:number,message:Message,stream:ShareStream){
    if(message.kind!=="welcome"||!validMember(message.me)||!message.me)return fail(r);
    const warning=versionWarning(r.version,message.version);
    if(warning&&!r.review){
      clearTimeout(joinTimer);
      r.review={welcome:message,queued:[],size:0};
      display({mode:"review",versionWarning:warning});
      show();
      return;
    }
    const access=readShareAccess(message.access);
    const snapshot=message.snapshot as Snapshot;
    const project=openSnapshot(snapshot);
    await checkImages(r,project.assets);
    if(room!==r)return;
    if(!canJoin()||hooks.blocked()||editor.generation!==r.generation)return stop(tr("当前窗口已有修改，未替换画板。请重新打开邀请。"));
    const people=readMembers(message.people,undefined,message.me,r.ip,r.localIp);
    if(ui.android){
      const saved=await hooks.saveBeforeJoin();
      if(room!==r)return;
      if(!saved||!canJoin()||hooks.blocked()||editor.generation!==r.generation)
        return stop(tr("未能保留当前画板，已取消加入。"));
    }
    r.offered=stream.realtime&&message.views===1;
    applying=true;
    try{
      hooks.adopt(project);r.generation=editor.generation;
      r.guest=new GuestBoard(hooks,message.me,snapshot.seq,stream.realtime,access);
      r.accessRevision=access?.revision;
      hooks.setReadOnly(!!access?.readOnly);
    }finally{applying=false;}
    clearTimeout(joinTimer);
    display({mode:"guest",me:message.me,message:undefined,info:undefined,people,readOnly:!!access?.readOnly});
    r.views.update(message.me,people);
    if(stream.realtime&&message.fileScroll===1){
      r.files.enable(peer,stream,editor.doc);
      r.files.receive(peer,editor.doc,{initial:message.filePositions});
    }
    if(stream.realtime)stream.send({kind:"ready",views:r.offered?1:undefined,version:r.version,fileScroll:r.files.enabled(peer)?1:undefined,
      name:r.offered&&message.names===1?r.name:undefined});
    dialog.close();canvas.focus({preventScroll:true});notify(access?.readOnly?tr("已加入只读共享。"):tr("已加入共享画板。"));
  }
  function updateMembers(r:Room,peer:number,message:Message,size:number){
    const me=view.read().me!;
    const people=readMembers(message.people,r.offered?message.details:undefined,me,r.ip,r.localIp);
    const access=readShareAccess(message.access);
    if(access&&access.revision!==r.accessRevision){
      if(r.accessRevision===undefined||access.revision!==r.accessRevision+1)throw Error();
      r.accessRevision=access.revision;
      // Stop input immediately, even during a gesture. Reconcile outstanding
      // proposals and resume editing in order with commits already in the inbox.
      if(access.readOnly){
        hooks.setReadOnly(true);display({readOnly:true});
        notify(tr("发起人已开启只读共享，未确认的修改不会同步。"));
      }
      r.inbox.push({peer,message:{kind:"access",access},size});
      if(room!==r)return;
    }
    const self=people.find(p=>p.id===me)!;
    if(r.stopping!==undefined&&self.following===r.stopping)self.following=undefined;
    else r.stopping=undefined;
    updatePeople(r,people);
    // Seed newly visible members. Do not rewind a preview that overtook the roster.
    if(r.offered)for(const [member,sample] of readViews(message.views,0))
      if(!r.views.screens.has(member))r.views.accept(member,sample);
  }
  function enqueueEdit(r:Room,peer:number,message:Message,stream:ShareStream,size:number){
    if(r.host?message.kind!=="edit":message.kind!=="commit"&&message.kind!=="reject"&&message.kind!=="ack")throw Error();
    const edit=message as Proposal;
    // Stamp legacy proposals on arrival so queued edits cannot cross a lock/unlock.
    if(r.host){
      if(edit.accessRevision===undefined)edit.accessRevision=r.host.access.revision;
      const denied=r.host.denied(edit);
      if(denied){stream.send(denied);return;}
    }
    const images=(message.kind==="edit"||message.kind==="commit")&&edit.delta.assets.some(isImageAsset);
    r.inbox.push({peer,message,size,
      prepare:images?()=>probeChange(edit,assets=>checkImages(r,assets)):undefined});
  }
  function peerReady(r:Room,peer:number,message:Message,stream:ShareStream){
    if(room!==r||!r.host||!r.streams.has(peer))return;
    if(message.fileScroll===1)r.files.enable(peer,stream,r.host.document);
    const warning=versionWarning(r.version,message.version,tr("成员 ")+peer);
    const views=message.views===1,name=views?shareName(message.name):undefined;
    roster(r,view.read().people.map(p=>p.id===peer?{...p,views,name,versionWarning:warning}:p));
    if(warning&&!dialog.open)notify(warning);
    // The initial snapshot may have taken seconds. Seed the latest positions,
    // never the ones that were current when encoding started.
    for(const [member,track] of r.pointers)if(!r.streams.get(member)?.realtime){
      void sendPreview(r,member,encodePointer(member,track.target));
    }
    r.lastPointer=undefined;schedulePointer();
  }
  async function receive(r:Room,peer:number,message:Message,stream:ShareStream,size=stream.receivedLength){
    if(r.web&&peer===0&&message.kind==="preferences"){
      ui.preferences.receive(message.values);
      return;
    }
    if(!r.host&&!r.guest)return welcome(r,peer,message,stream);
    if(message.kind==="ready"&&r.host&&stream.realtime){
      await command("ready",{id:r.id,peer});
      return peerReady(r,peer,message,stream);
    }
    if(message.kind==="fileScroll"){
      if(r.files.enabled(peer)){
        const value=message.value as {id?:unknown}|undefined;
        r.inbox.push({peer,message,size,latest:typeof value?.id==="string"?value.id:undefined});
      }
      return;
    }
    if(message.kind==="pointer"){
      const member=r.host?peer:message.member;
      if(!validMember(member)||!view.read().people.some(p=>p.id===member)||member===view.read().me)return;
      pointer(r,member,readPresence(message.presence));return;
    }
    if(!r.host&&message.kind==="members")return updateMembers(r,peer,message,size);
    if(r.host&&message.kind==="link"){
      const people=view.read().people;
      const next=linkViews(people,peer,message.action,message.target);
      if(next!==people)roster(r,next);
      return;
    }
    enqueueEdit(r,peer,message,stream,size);
  }
  async function continueJoin(){
    const r=room,review=r?.review,stream=r?.streams.get(0);
    if(!r||!review||!stream||view.read().mode!=="review")return;
    display({mode:"joining"});
    joinDeadline(r);
    try{
      await receive(r,0,review.welcome,stream);
      for(const {message,size} of review.queued){
        if(room!==r)return;
        await receive(r,0,message,stream,size);
      }
      r.review=undefined;
    }catch{fail(r);}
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
        error:typeof error==="string"?error:tr("无法更新外网邀请，请检查地址和端口。")}});
    }
  }
  async function mapPort(r:Room,enabled:boolean,manual?:ShareView["manual"]){
    const previous=view.read();
    if(!r.host||previous.info?.localOnly||previous.mapping?.state==="stopping")return;
    display({autoMap:enabled,manual,webAddress:undefined,mapping:{state:enabled?"starting":"stopping"},message:undefined});
    try{await command("mapping",{id:r.id,enabled});}
    catch{
      if(room===r)display({autoMap:!enabled,manual:previous.manual,mapping:previous.mapping,message:tr("更改映射失败，请重试。")});
    }
  }
  function mapped(report:Report){
    const previous=view.read().mapping;
    if(previous?.state==="stopping"&&report.state!=="off")return;
    const changed=report.state==="active"&&previous?.state==="active"&&previous.link!==report.link;
    const message=changed?tr("外网地址或端口已更改，请重新复制邀请。"):undefined;
    display({mapping:report,autoMap:report.state==="active",message,...changed&&{webAddress:undefined}});
    if(!dialog.open){
      const text=message??(report.state==="failed"?report.message:report.state==="off"?report.warning:undefined);
      if(text)notify(text);
    }
  }
  function joinDeadline(r:Room){
    clearTimeout(joinTimer);
    joinTimer=window.setTimeout(()=>{if(room===r&&!r.guest)fail(r);},45_000);
  }
  function previewPointers(r:Room,peer:number,stream:ShareStream,data:string){
    if(!stream.realtime||!r.host&&!r.guest)return;
    const samples=decodePointers(data);
    if(r.host&&(samples.length!==1||samples[0].member!==peer))throw Error();
    for(const {member,presence} of samples){
      if(view.read().people.some(p=>p.id===member)&&member!==view.read().me)pointer(r,member,presence,true);
    }
  }
  async function poll(r:Room){
    try{
      while(room===r){
        const events:NativeEvent[]=await (r.web?r.web.receive():command<NativeEvent[]>("receive",{id:r.id}));
        let deadline=performance.now()+6;
        for(const event of events){
          if(performance.now()>=deadline){
            // Do not monopolize the UI thread on a burst of validated edits.
            await new Promise(resolve=>setTimeout(resolve,0));
            deadline=performance.now()+6;
          }
          if(room!==r)return;
          if(event.kind==="mapping"){mapped(event.report);continue;}
          const {peer}=event;
          if(event.kind==="connected")connect(r,event);
          else if(event.kind==="left")drop(r,peer);
          else try{
            const stream=r.streams.get(peer);
            if(!stream)continue;
            if(event.kind==="view"){
              if(!stream.realtime||!(r.host?view.read().people.some(p=>p.id===peer&&p.views):r.offered))continue;
              for(const [id,sample] of readViews(JSON.parse(event.data),peer))r.views.accept(id,sample);
            }else if(event.kind==="preview"){
              previewPointers(r,peer,stream,event.data);
            }else{
              const message=stream.receive(event.data);
              if(!r.host&&!r.guest&&!r.review&&event.data.length>=16*1024)joinDeadline(r);
              if(!message)continue;
              // Keep reading disconnects during version review. Preserve reliable updates
              // in order, within the same limits as the editor inbox.
              if(r.review){
                if(message.kind==="pointer")continue; // Legacy previews also travel on this channel.
                const size=stream.receivedLength;
                if(!withinInboxLimit(r.review.queued.length+1,r.review.size+size))
                  return stop(tr("等待确认期间画板修改过多，请重新打开邀请。"));
                r.review.size+=size;
                r.review.queued.push({message,size});
              }else await receive(r,peer,message,stream);
            }
          }catch{drop(r,peer);}
        }
      }
    }catch{fail(r);}
  }
  function prepareStart(invitation?:Invitation){
    if(!invitation&&editor.doc.schemaVersion===16)return display({message:tr("共享前请将外部引用转为附加。")});
    if(room||signal.aborted)return;
    const name=invitation?shareName(dialog.querySelector<HTMLInputElement>("#share-name")?.value):undefined;
    if(invitation&&!name)return display({message:tr("请输入加入共享时使用的名称。")});
    if(hooks.blocked())return display({message:tr("请先完成当前编辑或文件操作。")});
    if(invitation&&(!canJoin()||editor.generation!==pendingGeneration))return stop(tr("画板已更改，请重新打开邀请。"));
    const draft=view.read(),localOnly=!invitation&&!!draft.localOnly;
    const manual=localOnly||invitation?undefined:draft.manual;
    if(manual&&!manual.address.trim())return display({manual:{...manual,error:tr("请填写服务器地址和外部端口。")}});
    return {name,draft,localOnly,manual};
  }
  async function start(invitation?:Invitation){
    const ready=prepareStart(invitation);
    if(!ready)return;
    const {name,draft,localOnly,manual}=ready;
    const id=allocateId("share");
    const events=new AbortController();
    const r:Room={id,events,name,generation:editor.generation,streams:new Map(),pointers:new Map(),outgoing:new Map(),preferences:new Map(),
      files:new ShareFileScroll(hooks.files,events.signal),
      views:watchViews({editor,canvas,signal:events.signal,boardCamera:hooks.boardCamera,
        blocked:()=>!!ui.boardSearch.read()||hooks.blocked(),leave:id=>control("stop",id),
        render:value=>screens.set(value),send:async(member,recipients,sample)=>{
          const data=JSON.stringify([member,...sample]);
          try{
            if(r.web)r.web.sample("view",data);
            else await command("view",{id,member,recipients,data});
          }catch{fail(r);}
        }}),
      // Reading positions can change during local text input. Keep them behind prior edits
      // from the same stream so a newly added attachment exists before applying its scroll.
      inbox:new EditInbox<Message>({blocked:message=>message.kind!=="fileScroll"&&hooks.blocked(),
        apply:(peer,message)=>apply(r,peer,message),failed:peer=>drop(r,peer)})};
    room=r;
    watch(r.events.signal);
    const autoMap=!ui.android&&!localOnly&&!invitation&&!manual&&!!draft.autoMap;
    display({mode:invitation?"joining":"starting",message:undefined,autoMap,manual});
    try{
      if(webJoin){
        const token=webToken(webJoin.token);
        if(!invitation||!token)return fail(r);
        webJoin.token="";
        r.web=new WebPeer(token);
        r.version=shareVersion(webJoin.version);
        joinDeadline(r);
        void poll(r);
        return;
      }
      const [info,version]=await Promise.all([
        invitation?command("join",{id}):command<Invitation&{manual?:Applied}>("host",{id,localOnly,forward:manual?.address.trim()}),
        getDesktopVersion().then(shareVersion,()=>undefined),
      ]);
      if(room!==r){await command("stop",{id});return;}
      r.version=version;
      if(info){
        r.host=new HostBoard(hooks,!!draft.readOnly);
        const {manual:applied,...base}=info;
        const people=[{id:0,ip:base.ips[0],views:true}];
        display({mode:"host",people,me:0,info:base,manual:applied?{address:applied.forward.address,applied}:undefined});
        r.views.update(0,people);
        if(autoMap)void mapPort(r,true);
      }else joinDeadline(r);
      void poll(r);
    }catch(error){
      if(room!==r)return;
      const message=error==="LOCAL_NETWORK_PERMISSION"?tr("请在系统设置中允许访问本地网络，然后重试。"):
        typeof error==="string"?error:tr("无法启动共享。");
      stop(message);
      // A retry must not silently turn an explicitly disabled mapping back on.
      if(!invitation)view.set({...draft,message});
    }
  }

  // At most one pending IPC call per source, regardless of fan-out or input Hz.
  async function sendPreview(r:Room,member:number,data:string){
    const busy=r.outgoing.has(member);
    r.outgoing.set(member,data);
    if(busy)return;
    try{
      while(room===r){
        if(r.web)r.web.sample("preview",data);
        else await command("preview",{id:r.id,member,data});
        const next=r.outgoing.get(member);
        if(!next||next===data)break;
        data=next;
      }
    }catch{fail(r);}
    finally{r.outgoing.delete(member);}
  }
  function relay(r:Room,member:number,presence:Presence|null,encoded?:string,nativeRelayed=false){
    let legacy:string|undefined,fast=false;
    for(const [peer,stream] of r.streams){
      if(peer===member)continue;
      if(stream.realtime)fast=true;
      else stream.sendJSON(legacy??=JSON.stringify({kind:"pointer",member,presence}),member);
    }
    if(fast&&!nativeRelayed)void sendPreview(r,member,encoded??encodePointer(member,presence));
  }
  function pointer(r:Room,member:number,presence:Presence|null,nativeRelayed=false){
    const track=r.pointers.get(member),now=performance.now();
    if(!presence)r.pointers.delete(member);
    else if(track)track.update(presence,now,motionAllowed());
    else r.pointers.set(member,new PointerTrack(member,presence,now));
    if(r.host)relay(r,member,presence,undefined,nativeRelayed);
    paint();
  }
  function sample(time:number){
    pointerFrame=0;
    const r=room,member=view.read().me;
    if(!r?.streams.size||member===undefined||!mouse||ui.boardSearch.read())return;
    if(time-lastSample<14){schedulePointer();return;}
    lastSample=time;
    const bounds=canvas.getBoundingClientRect();
    const at=screenToWorld({x:mouse.x-bounds.left,y:mouse.y-bounds.top},editor.camera);
    const presence=hooks.preview(at,pressed),encoded=encodePointer(member,presence);
    if(encoded===r.lastPointer)return;
    r.lastPointer=encoded;
    relay(r,member,presence,encoded);
  }
  function schedulePointer(){
    if(!pointerFrame&&mouse&&room?.streams.size)pointerFrame=requestAnimationFrame(sample);
  }
  const hide=()=>{
    if(!mouse)return;
    mouse=undefined;pressed=false;
    cancelAnimationFrame(pointerFrame);pointerFrame=0;
    const member=view.read().me;
    if(room&&member!==undefined){
      room.lastPointer=undefined;relay(room,member,null);
    }
  };
  function watch(signal:AbortSignal){
    signal.addEventListener("abort",editor.listen(changed),{once:true});
    window.addEventListener("keydown",event=>{
      if(event.key!=="Escape"||event.defaultPrevented||event.isComposing||event.keyCode===229||
        event.target!==canvas&&event.target!==document.body||hooks.blocked()||dialog.open)return;
      const {people,me}=view.read(),leader=people.find(p=>p.id===me)?.following;
      if(leader===undefined)return;
      event.preventDefault();control("stop",leader);
    },{capture:true,signal});
    for(const type of ["pointerdown","pointermove","pointerup"] as const)canvas.addEventListener(type,event=>{
      if(event.type==="pointerup"&&event.pointerType==="touch"){hide();return;}
      mouse={x:event.clientX,y:event.clientY};pressed=!!event.buttons;schedulePointer();
    },{capture:true,signal});
    for(const type of ["pointerleave","pointercancel"])canvas.addEventListener(type,hide,{signal});
    window.addEventListener("blur",hide,{signal});
  }
  ui.on("share-host","click",()=>{if(view.read().mode==="idle")void start();});
  ui.on("share-read-only","change",event=>{
    const readOnly=(event.target as HTMLInputElement).checked;
    if(view.read().mode==="idle")display({readOnly});
    else if(room?.host){
      room.host.setReadOnly(readOnly);
      display({readOnly});
      roster(room,view.read().people);
    }
  });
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
    display({manual,autoMap:false,message:undefined,webAddress:undefined,
      mapping:state.mapping?.state==="failed"?undefined:state.mapping});
  });
  ui.on("share-address","change",event=>{
    if(view.read().manual)display({manual:{address:(event.target as HTMLInputElement).value},message:undefined,webAddress:undefined});
  });
  ui.on("share-web-address","change",event=>display({webAddress:(event.target as HTMLSelectElement).value,message:undefined,manualCopyLink:undefined}));
  ui.on("share-forward-apply","click",()=>{if(room)void applyForward(room);});
  ui.on("share-add-local","click",async()=>{
    const r=room;
    if(!r?.host)return;
    try{
      await command("openLocal",{id:r.id});
      if(room===r)dialog.close();
    }catch{
      if(room!==r)return;
      const message=tr("无法打开成员窗口，请重试。");
      if(dialog.open)display({message});else notify(message);
    }
  });
  ui.on("share-join","click",()=>{if(view.read().mode==="invitation")void start(view.read().info);});
  ui.on("share-continue","click",()=>void continueJoin());
  ui.on("share-stop","click",()=>{
    const pending=room?.guest?.waiting;
    stop();dialog.close();
    if(pending)notify(tr("离开时仍有修改未确认同步，请保留本地副本。"));
  });
  ui.on("share-open","click",()=>{
    const input=dialog.querySelector<HTMLInputElement>("#share-input");
    if(!input?.value.trim())return;
    if(input.disabled)return;
    input.disabled=true;
    void command<Invitation>("open",{link:input.value.trim().replace(/^mgcanvas:/i,"mgcanvas:")}).then(info=>{
      if(!input.isConnected||!dialog.open||signal.aborted||room)return;
      if(!ui.android){dialog.close();return;}
      pendingGeneration=editor.generation;pendingRevision=editor.history.revision;
      display({mode:"invitation",info,replaceBoard:!hooks.blank(),message:undefined});
    },
      ()=>{if(input.isConnected)display({message:tr("无法打开邀请，请检查链接是否完整。")});}).finally(()=>{input.disabled=false;});
  });
  async function copy(web:boolean){
    const link=invitationLink(view.read(),web);
    if(!link)return;
    try{
      await hooks.copyLink(link);
      if(invitationLink(view.read(),web)!==link)return;
      display({copiedLink:link,manualCopyLink:undefined,message:undefined});
      clearTimeout(copyTimer);
      copyTimer=window.setTimeout(()=>display({copiedLink:undefined}),2000);
    }catch{
      if(invitationLink(view.read(),web)!==link)return;
      show();
      selectInvite(web,link);
    }
  }
  ui.on("share-copy","click",()=>void copy(false));
  ui.on("share-web-copy","click",()=>void copy(true));
  signal.addEventListener("abort",()=>{clearTimeout(noticeTimer);stop();dispose();},{once:true});
  if(webJoin)window.addEventListener("pagehide",()=>stop(),{signal});
  return async (invited:boolean)=>{
    if(invited&&webJoin){
      if(webToken(webJoin.token))display({mode:"invitation",info:{port:Number(location.port)||80,ips:[location.hostname],localOnly:false}});
      else display({message:tr("网页邀请不完整，请重新打开主持人发来的链接。")});
    }else if(invited){
      const info=await command<Invitation|null>("pending");
      if(!info||signal.aborted||room)return;
      pendingGeneration=editor.generation;
      display({mode:"invitation",info});
    }
    document.querySelector<HTMLDialogElement>("#desktop-file-center")?.close();
    show();
  };
}
