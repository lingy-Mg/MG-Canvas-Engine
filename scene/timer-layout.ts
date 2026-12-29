import {maxTimerSplits,type TimerObject} from "../core/timer.ts";
import {boxBounds,worldToLocal,type Point} from "../core/geometry.ts";
import {center} from "../core/similarity.ts";
import {canAdjust,clockText,minute,overtime,reading,type Round} from "../features/timer.ts";
import type {DrawGroup,Primitive} from "./board.ts";
import {placeTopics} from "./topic-placement.ts";

export type TimerCommand="countdown"|"stopwatch"|"edit"|"sound"|"start"|"pause"|"resume"|"less"|"more"|
  "stop"|"cancel"|"clear"|"extra"|"when"|"rename"|"split"|"details"|"note"|3|5|10|15;
type Control={command:TimerCommand;label:string;x:number;y:number;width:number;height:number};
const ink=["#211f1e","#f9f7f5"],muted=["#6b6560","#c2bdb7"],line=["#e5e1dc","#4c4844"];
const surface=["#ffffff","#272523"],well=["#f6f5f3","#383532"],soft=["#ffebdc","#54321e"];
const accent=["#b24200","#ffa669"],brand=["#ff6800","#ff7b23"],black=["#1f160f","#1f160f"];
const danger=["#b42d22","#ff958e"];
const identity=(s:string)=>s;
const compact=(timer:TimerObject)=>timer.width<264||timer.height<174;
export function timerHeading(timer:TimerObject,world:Point){
  if(compact(timer))return false;
  const p=worldToLocal(world,timer),s=Math.min(timer.width/352,timer.height/264);
  const x=(p.x-timer.width/2)/s+176,y=(p.y-timer.height/2)/s+132;
  return x>=40&&x<239&&y>=12&&y<55;
}

// The same world-space face supplies pointer targets, the live display and
// the initial (stopped) appearance used by static exports.
export function timerFace(timer:TimerObject,round?:Round,t=identity){
  const items:Primitive[]=[],controls:Control[]=[];
  const countdown=timer.mode==="countdown",paused=round?.phase==="paused",finished=!!round&&overtime(round);
  const result=round?.phase==="result",splits=round?.splits,hasSplits=!!splits?.length;
  const {width,height,at}=timer;
  const mini=compact(timer)&&round?.phase!=="stopping";
  const scale=Math.min(width/352,height/(mini?186:264));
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
  const title=timer.title??t(countdown?"倒计时":"正计时");
  const duration=(ms:number)=>ms%minute?clockText(ms/1000):ms/minute+t(" 分钟");
  const face={at,width,height,rotation:0};
  items.push({kind:"box",box:face,shape:"rect",radius:18*scale,fill:surface[0],darkFill:surface[1],
    stroke:line[0],darkStroke:line[1],strokeWidth:1.5*scale});
  function compactFace(){
    text(time,176,100,time.length>6?56:70,finished?accent:ink,650);
    if(!round&&countdown)target("edit",t("设置时长"),24,55,304,86);
    const play=!round?"start":paused||result?"resume":finished?"clear":"pause";
    button(play,t(play==="start"?"开始":play==="resume"?"继续":play==="clear"?"完成":"暂停"),98,151,156,52,"main");
  }
  function roundStatus(round:Round){
    const status=result?t("本次用时"):paused?t("已暂停"):finished?t(time.startsWith("+")?"已超时":"时间到"):title;
    text(round.phase==="stopping"?t("停止倒计时？"):timer.title??status,
      round.phase==="stopping"?176:92,36,17,finished?accent:ink,650,round.phase==="stopping"?260:112);
    if(timer.title&&finished&&!paused)text(status,280,36,14,accent,600,108);
    if(result||paused&&!finished)button("clear",t("重置"),164,16,68,38);
    if(result||paused&&finished)button("resume",t("继续计时"),238,16,96,38,"quiet");
    if(!countdown&&round.phase==="running")
      button("split",t("记一段"),244,16,90,38,(splits?.length??0)>=maxTimerSplits?"disabled":"quiet");
  }
  function heading(){
    for(const col of [20,26])for(const row of [28,34,40])box(col,row,2.8,2.8,1.4,muted,"value");
    if(!round){
      button("countdown",countdown?title:t("倒计时"),42,16,97,38,countdown?"active":"quiet");
      button("stopwatch",countdown?t("正计时"):title,141,16,98,38,countdown?"quiet":"active");
    }else roundStatus(round);
    if(countdown&&!finished&&round?.phase!=="stopping"){
      button("sound",t(timer.audible?"提醒音开":"提醒音关"),242,16,94,38,"quiet");
      box(238,32,7,7,3.5,timer.audible?brand:muted);
    }
  }
  function clock(){
    const middle=countdown||hasSplits?105:125;
    text(time,176,middle,time.length>5?60:70,finished?accent:ink,650);
    if(round&&hasSplits){
      const n=splits.length;
      const summary=result?t("查看记录"):t("第 {n} 段").replace("{n}",String(n))+"  "+
        clockText(Math.floor(splits[n-1]/1000)-Math.floor((splits[n-2]??0)/1000));
      button("details",summary+"  ›",68,150,216,40,"quiet");
    }
    if(!round&&countdown){
      target("edit",t("设置时长"),18,56,316,91);
      for(const [i,n] of ([3,5,10,15] as const).entries())
        button(n,duration(n*minute),18+i*81,156,73,36,timer.seconds===n*60?"active":"normal");
    }
  }
  function actions(){
    if(!round){
      button("start",t(countdown?"开始倒计时":"开始正计时"),18,205,316,43,"main");
    }else if(round.phase==="stopping"){
      button("cancel",t("取消"),18,205,154,43);
      button("clear",t("确认停止"),180,205,154,43,"danger");
    }else if(result){
      button("note",t("贴为便签"),18,205,185,43,"main");
      button("start",t("再来一轮"),211,205,123,43);
    }else if(finished){
      button("start",t("再来一轮")+" · "+duration(timer.seconds*1000),86,153,180,38,"active");
      button("extra",t("再加 1 分钟"),18,205,154,43);
      button("clear",t("完成"),180,205,154,43,"main");
    }else{
      if(round.duration!==null){
        box(18,143,316,5,2.5,line);
        box(18,143,316*(1-round.elapsed/round.duration),5,2.5,paused?muted:brand,"value");
        button("less","− "+duration(minute),18,157,84,36,canAdjust(round,"less")?"normal":"disabled");
        let caption=t("共 ")+duration(round.duration);
        if(round.phase==="running"){
          const end=new Date(round.origin+round.duration);
          const when=t("{time} 结束").replace("{time}",String(end.getHours()).padStart(2,"0")+":"+String(end.getMinutes()).padStart(2,"0"));
          target("when",round.showEnd?caption:when,105,157,142,36);
          if(round.showEnd)caption=when;
        }
        text(caption,176,176,14,muted,500,132);
        button("more","+ "+duration(minute),250,157,84,36,canAdjust(round,"more")?"normal":"disabled");
      }
      button(paused?"resume":"pause",t(paused?"继续":"暂停"),18,205,185,43,"main");
      button("stop",t("停止"),211,205,123,43);
    }
  }
  if(mini)compactFace();
  else{heading();clock();actions();}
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
