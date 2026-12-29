import {tr} from "./i18n.ts";
import type {Camera} from "../core/geometry.ts";
import {ZOOM} from "../core/geometry.ts";
import type {EditorSession} from "../session/editor.ts";
import {shareName} from "./share-name.ts";

export type Member={id:number;ip?:string;views:boolean;following?:number;name?:string;versionWarning?:string};
export type ViewAction="follow"|"present"|"stop"|"release";
// World center, scale and the sender's canvas size in CSS pixels.
export type Sight=[x:number,y:number,zoom:number,width:number,height:number];
export type Screens=ReadonlyMap<number,Sight>;
export const validMember=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0&&v<=0xffffffff;

export const shareVersion=(value:unknown)=>typeof value==="string"&&/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(value)?value:undefined;
export function versionWarning(local:string|undefined,remote:unknown,peer=tr("主持人")){
  const other=shareVersion(remote);
  if(local&&local===other)return;
  const issue=local&&other?tr("版本不同"):tr("无法核对版本");
  return issue+tr("（本机 ")+(local??tr("未知"))+"，"+peer+" "+(other??tr("未知"))+tr("）。部分内容可能显示异常或无法同步，建议双方使用相同版本。");
}

export function sight(camera:Camera,width:number,height:number):Sight{
  const {offset,zoom}=camera;
  return [(width/2-offset.x)/zoom,(height/2-offset.y)/zoom,zoom,width,height];
}
export function centered([x,y,zoom]:Sight,width:number,height:number):Camera{
  return {offset:{x:width/2-x*zoom,y:height/2-y*zoom},zoom};
}
export function validSight(value:unknown):value is Sight{
  if(!Array.isArray(value)||value.length!==5||!value.every(Number.isFinite))return false;
  const [x,y,zoom,w,h]=value;
  return Math.abs(x)<=1e9&&Math.abs(y)<=1e9&&zoom>=1e-8&&zoom<=ZOOM.max&&
    Number.isInteger(w)&&w>0&&w<=65536&&Number.isInteger(h)&&h>0&&h<=65536;
}
export function readViews(batch:unknown,peer:number):[number,Sight][]{
  if(!Array.isArray(batch)||!batch.length||batch.length>(peer?1:17))return [];
  const result:[number,Sight][]=[];
  for(const sample of batch){
    if(!Array.isArray(sample)||sample.length!==6)continue;
    const [member,...view]=sample;
    if(validMember(member)&&(!peer||peer===member)&&validSight(view))result.push([member,view]);
  }
  return result;
}

// Only the host builds the roster. Old clients never get other guests' IPs.
export function readMembers(ids:unknown,details:unknown,me:number,ip?:string,localIp?:string):Member[]{
  if(!Array.isArray(ids)||ids.length>17||!ids.every(validMember)||!ids.includes(me)||
    ids[0]!==0||new Set(ids).size!==ids.length)throw Error(tr("共享成员无效。"));
  const people:Member[]=ids.map((id,i)=>{
    const item=Array.isArray(details)?details[i]:undefined;
    const known=item?.id===id&&item.views===true;
    const address=known&&typeof item.ip==="string"&&/^[a-fA-F0-9.:]{2,45}$/.test(item.ip)?item.ip:undefined;
    return {id,views:known,name:known&&id!==0?shareName(item.name):undefined,ip:id===0?ip??address:address??(id===me?localIp:undefined),
      following:known&&validMember(item.following)?item.following:undefined};
  });
  // Reject chains and cycles even if the other end supplies inconsistent links.
  return people.map(p=>p.following!==undefined&&!people.some(t=>t.id===p.following&&t.views&&t.following===undefined)
    ?{...p,following:undefined}:p);
}

/** One person can present to many viewers. Switching direction between two
 * members is atomic and cannot pull an unrelated group into a follow loop. */
export function viewLink(people:Member[],actor:number,action:unknown,target:unknown){
  const self=people.find(p=>p.id===actor),other=people.find(p=>p.id===target);
  if(!self?.views||!other?.views||self===other)return;
  if(action!=="follow"&&action!=="present"&&action!=="stop"&&action!=="release")return;
  const outgoing=action==="present"||action==="release";
  const [leader,viewer]=outgoing?[self,other]:[other,self];
  if(action==="stop"||action==="release"){
    if(viewer.following===leader.id)return {viewer,leader:undefined};
    return;
  }
  if(viewer.following===leader.id||leader.following!==undefined&&leader.following!==viewer.id||
    people.some(p=>p!==leader&&p.following===viewer.id))return;
  return {viewer,leader};
}
export function linkViews(people:Member[],actor:number,action:unknown,target:unknown):Member[]{
  const link=viewLink(people,actor,action,target);
  if(!link)return people;
  return people.map(p=>p===link.viewer?{...p,following:link.leader?.id}:p===link.leader&&p.following!==undefined?
    {...p,following:undefined}:p);
}

type ViewHooks={
  editor:EditorSession;canvas:HTMLCanvasElement;signal:AbortSignal;boardCamera:()=>Camera;
  blocked:()=>boolean;leave:(id:number)=>void;render:(views:Screens)=>void;
  send:(member:number,recipients:number[],sample:Sight)=>Promise<void>;
};

/** Roster summaries are infrequent. Only the presenter-to-viewer path needs
 * frame-rate updates, and a stationary camera doesn't send a heartbeat. */
export function watchViews({editor,canvas,signal,boardCamera,blocked,leave,render,send}:ViewHooks){
  let me:number|undefined,people:Member[]=[],following:number|undefined,setting=false;
  const screens=new Map<number,Sight>(),summaries=new Map<number,number>();
  const early=new Map<number,Sight>();
  const outgoing=new Map<number,Set<number>>(),lastSummary=new Map<number,number>();
  let last=editor.camera,frame=0,retry=0,refresh=0,sample=0,lastSample=0;
  function publish(){
    if(!refresh)refresh=window.setTimeout(()=>{refresh=0;render(new Map(screens));},80);
  }
  async function deliver(id:number,recipients:number[]){
    if(!recipients.length)return;
    // At most one native call per source. Merge recipients while it is busy
    // and re-read the newest sample after the call completes.
    const pending=outgoing.get(id);
    if(pending){for(const peer of recipients)pending.add(peer);return;}
    const queued=new Set<number>();
    outgoing.set(id,queued);
    try{
      while(!signal.aborted&&screens.has(id)&&recipients.length){
        await send(id,recipients,screens.get(id)!);
        recipients=Array.from(queued).filter(peer=>people.some(p=>p.id===peer&&p.views));
        queued.clear();
      }
    }finally{outgoing.delete(id);}
  }
  function distribute(id:number){
    if(me!==0){
      if(people.some(p=>p.id===me&&p.views))void deliver(id,[0]);
      return;
    }
    const others=people.filter(p=>p.views&&p.id!==id&&p.id!==0);
    const viewers=others.filter(p=>p.following===id);
    if(viewers.length)void deliver(id,viewers.map(p=>p.id));
    if(viewers.length===others.length||summaries.has(id))return;
    const wait=Math.max(0,(lastSummary.get(id)??0)+200-performance.now());
    summaries.set(id,window.setTimeout(()=>{
      summaries.delete(id);
      lastSummary.set(id,performance.now());
      const peers=people.filter(p=>p.views&&p.id!==0&&p.id!==id&&p.following!==id);
      void deliver(id,peers.map(p=>p.id));
    },wait));
  }
  function align(){
    frame=0;
    const target=following===undefined?undefined:screens.get(following);
    if(!target)return;
    if(blocked()){
      retry=window.setTimeout(()=>{retry=0;schedule();},60);
      return;
    }
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h)return;
    setting=true;
    try{editor.setCamera(centered(target,w,h));}finally{setting=false;}
  }
  function schedule(){
    if(!frame&&!retry&&following!==undefined)frame=requestAnimationFrame(align);
  }
  function accept(id:number,current:Sight){
    if(id===me)return;
    if(!people.some(p=>p.id===id&&p.views)){
      // A preview can overtake the reliable roster during a large transfer.
      // Only a guest can receive such a sample from the host. Keep it private
      // until the host confirms the member, with at most one room of samples.
      if(me){
        early.delete(id);early.set(id,current);
        if(early.size>17)early.delete(early.keys().next().value!);
      }
      return;
    }
    screens.set(id,current);publish();
    if(id===following)schedule();
    if(me===0)distribute(id);
  }
  function transmit(){
    sample=0;
    if(me===undefined||!screens.has(me))return;
    lastSample=performance.now();
    distribute(me);
  }
  function capture(){
    // Temporary find and text-edit cameras are local. Remember the published
    // one so confirming an already-previewed position still sends a sample.
    last=boardCamera();
    if(me===undefined)return;
    const next=sight(last,canvas.clientWidth,canvas.clientHeight);
    if(!validSight(next))return;
    const prev=screens.get(me);
    if(prev&&prev.every((v,i)=>v===next[i]))return;
    screens.set(me,next);publish();
    // A resize preserves the center. A real local pan/zoom takes control
    // immediately, even while the stop request is crossing the network.
    if(!setting&&following!==undefined&&prev&&(prev[2]!==next[2]||
      Math.abs(prev[0]-next[0])*next[2]>.001||Math.abs(prev[1]-next[1])*next[2]>.001)){
      leave(following);
    }
    if(!sample){
      const delay=people.some(p=>p.following===me)?16:200;
      sample=window.setTimeout(transmit,Math.max(0,delay+lastSample-performance.now()));
    }
  }
  const resized=new ResizeObserver(()=>{capture();schedule();});
  resized.observe(canvas);
  const unsubscribe=editor.listen(()=>{if(editor.camera!==last)capture();});
  signal.addEventListener("abort",()=>{
    resized.disconnect();unsubscribe();cancelAnimationFrame(frame);
    clearTimeout(retry);clearTimeout(refresh);clearTimeout(sample);
    for(const timer of summaries.values())clearTimeout(timer);
  },{once:true});
  function update(id:number,members:Member[]){
    const previous=people;
    people=members;me=id;
    following=people.find(p=>p.id===id)?.following;
    for(const p of people)if(p.views&&early.has(p.id)){
      screens.set(p.id,early.get(p.id)!);early.delete(p.id);
    }
    for(const key of screens.keys())if(!people.some(p=>p.id===key)){
      screens.delete(key);clearTimeout(summaries.get(key));summaries.delete(key);lastSummary.delete(key);
    }
    capture();
    if(people.some(p=>p.views&&(p.id===me||p.following===me)&&
      !previous.some(old=>old.id===p.id&&old.views&&old.following===p.following))){
      clearTimeout(sample);transmit();
    }
    schedule();render(new Map(screens));
  }
  return {update,accept,screens};
}
