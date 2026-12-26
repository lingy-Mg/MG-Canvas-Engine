import type {TimerObject} from "../core/timer.ts";
import {boxBounds,worldToLocal,type Point} from "../core/geometry.ts";
import {center} from "../core/similarity.ts";
import {canAdjust,clockText,minute,reading,type Round} from "../features/timer.ts";
import type {DrawGroup,Primitive} from "./board.ts";
import {placeTopics} from "./topic-placement.ts";

export type TimerCommand="countdown"|"stopwatch"|"edit"|"sound"|"start"|"pause"|"resume"|"less"|"more"|
  "stop"|"cancel"|"clear"|"extra"|3|5|10|15;
type Control={command:TimerCommand;label:string;x:number;y:number;width:number;height:number};
const ink=["#211f1e","#f9f7f5"],muted=["#6b6560","#c2bdb7"],line=["#e5e1dc","#4c4844"];
const surface=["#ffffff","#272523"],well=["#f6f5f3","#383532"],soft=["#ffebdc","#54321e"];
const accent=["#b24200","#ffa669"],brand=["#ff6800","#ff7b23"],black=["#1f160f","#1f160f"];
const danger=["#b42d22","#ff958e"];
const identity=(s:string)=>s;

// The same world-space face supplies pointer targets, the live display and
// the initial (stopped) appearance used by static exports.
export function timerFace(timer:TimerObject,round?:Round,t=identity){
  const items:Primitive[]=[],controls:Control[]=[];
  const countdown=timer.mode==="countdown",paused=round?.phase==="paused",finished=round?.phase==="finished";
  const {width,height,at}=timer;
  const scale=Math.min(width/352,height/264);
  const cx=width/2,cy=height/2;
  const x=(n:number)=>cx+(n-176)*scale,y=(n:number)=>cy+(n-132)*scale;
  const point=(a:number,b:number)=>({x:at.x+x(a),y:at.y+y(b)});
  function box(a:number,b:number,w:number,h:number,r:number,fill:string[],role?:Primitive["chartRole"]){
    items.push({kind:"box",shape:"rect",box:{at:point(a,b),width:w*scale,height:h*scale,rotation:0},radius:r*scale,
      fill:fill[0],darkFill:fill[1],stroke:fill[0],darkStroke:fill[1],strokeWidth:0,...(role?{chartRole:role}:{})});
  }
  function text(label:string,a:number,b:number,size:number,color=ink,weight=600,maxWidth=308){
    items.push({kind:"text",at:point(a,b),text:label,size:size*scale,align:"center",weight,
      color:color[0],darkColor:color[1],maxWidth:maxWidth*scale});
  }
  function target(command:TimerCommand,label:string,a:number,b:number,w:number,h:number){
    controls.push({command,label,x:x(a),y:y(b),width:w*scale,height:h*scale});
  }
  function button(command:TimerCommand,label:string,a:number,b:number,w:number,h:number,style:"main"|"normal"|"quiet"|"active"|"danger"|"disabled"="normal"){
    const fill=style==="main"?brand:style==="active"?soft:style==="quiet"?surface:well;
    if(style!=="disabled")target(command,label,a,b,w,h);
    if(style!=="quiet")box(a,b,w,h,9,fill,style==="active"||style==="disabled"?style:undefined);
    text(label,a+w/2,b+h/2+1,h>40?16:14,style==="main"?black:style==="active"?accent:style==="danger"?danger:
      style==="disabled"?["#beb8b3","#79746e"]:style==="quiet"?muted:ink,style==="main"?700:600,w-10);
  }
  const time=round?reading(round):clockText(countdown?timer.seconds:0);
  const title=t(countdown?"倒计时":"正计时");
  const duration=(ms:number)=>ms%minute?clockText(ms/1000):ms/minute+t(" 分钟");
  const face={at,width,height,rotation:0};
  items.push({kind:"box",box:face,shape:"rect",radius:18*scale,fill:surface[0],darkFill:surface[1],
    stroke:line[0],darkStroke:line[1],strokeWidth:1.5*scale});
  for(const col of [20,26])for(const row of [28,34,40])box(col,row,2.8,2.8,1.4,muted,"value");
  if(!round){
    button("countdown",t("倒计时"),42,16,97,38,countdown?"active":"quiet");
    button("stopwatch",t("正计时"),141,16,98,38,countdown?"quiet":"active");
  }else{
    text(round.phase==="stopping"?t(countdown?"停止倒计时？":"停止正计时？"):finished?t("时间到"):paused?t("已暂停"):title,
      round.phase==="stopping"?176:92,36,17,finished?accent:ink,650,round.phase==="stopping"?260:112);
    if(paused)button("clear",t("重置"),164,16,68,38);
  }
  if(countdown&&!finished&&round?.phase!=="stopping"){
    button("sound",t(timer.audible?"提醒音开":"提醒音关"),242,16,94,38,"quiet");
    box(238,32,7,7,3.5,timer.audible?brand:muted);
  }
  const middle=countdown?105:125;
  text(time,176,middle,time.length>5?60:70,finished?accent:ink,650);
  if(!round&&countdown){
    target("edit",t("设置时长"),18,56,316,91);
    for(const [i,n] of ([3,5,10,15] as const).entries())
      button(n,duration(n*minute),18+i*81,156,73,36,timer.seconds===n*60?"active":"normal");
  }
  if(!round){
    button("start",t(countdown?"开始倒计时":"开始正计时"),18,205,316,43,"main");
  }else if(round.phase==="stopping"){
    button("cancel",t("取消"),18,205,154,43);
    button("clear",t("确认停止"),180,205,154,43,"danger");
  }else if(round.phase==="finished"){
    button("start",t("再来一轮")+" · "+duration(timer.seconds*1000),86,153,180,38,"active");
    button("extra",t("再加 1 分钟"),18,205,154,43);
    button("clear",t("完成"),180,205,154,43,"main");
  }else{
    if(round.duration!==null){
      box(18,143,316,5,2.5,line);
      box(18,143,316*(1-round.elapsed/round.duration),5,2.5,paused?muted:brand,"value");
      button("less","− "+duration(minute),18,157,84,36,canAdjust(round,"less")?"normal":"disabled");
      text(t("共 ")+duration(round.duration),176,176,14,muted,500,132);
      button("more","+ "+duration(minute),250,157,84,36,canAdjust(round,"more")?"normal":"disabled");
    }
    button(paused?"resume":"pause",t(paused?"继续":"暂停"),18,205,185,43,"main");
    button("stop",t("停止"),211,205,123,43);
  }
  return {items,controls};
}

// Pointer move can sample the same face many times between two ticks.
const controlCache=new WeakMap<TimerObject,{round?:Round;controls:Control[]}>();
export function timerHit(item:TimerObject,world:Point,round?:Round){
  const p=worldToLocal(world,item);
  let layout=controlCache.get(item);
  if(!layout||layout.round!==round){
    layout={round,controls:timerFace(item,round).controls};
    controlCache.set(item,layout);
  }
  return layout.controls.find(c=>p.x>=c.x&&p.x<c.x+c.width&&p.y>=c.y&&p.y<c.y+c.height)?.command;
}

export function timerGroup(timer:TimerObject,round?:Round,translate=identity):DrawGroup{
  const box={...timer,rotation:0};
  let content:Primitive[]|undefined;
  const group:DrawGroup={id:timer.id,bounds:boxBounds(box),picks:[{box,shape:"rect"}],
    get items(){return content??=timerFace(box,round,translate).items;}};
  return timer.rotation?placeTopics(group,center(timer),{rotation:timer.rotation,scale:1},center(timer)):group;
}
