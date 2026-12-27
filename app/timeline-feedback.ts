import {localized,tr} from "./i18n.ts";
import type {MindMap} from "../core/document.ts";
import {screenToWorld,worldToScreen,type Camera,type Point} from "../core/geometry.ts";
import {similarity} from "../core/similarity.ts";
import type {MindMapInput} from "../features/mindmap-input.ts";
import {mapLocalPoint} from "../features/mindmap-layout.ts";
import {beginTimelineDrag,previewTimelineDrag,type TimelineGrip,type TimelinePreview} from "../features/timeline-drag.ts";
import type {TimelinePick} from "../scene/timeline-picks.ts";

const timelineText=localized(()=>({
  create:tr("新增时间点"),
  untitled:tr("未命名主题"),
  later:tr("推后 "),
  earlier:tr("提前 "),
  days:tr(" 天"),
  original:tr("原日期"),
  period:tr("拖出时间段"),
  drag:tr("拖动改期"),
  assign:tr("拖到轴上排期"),
  milestone:tr("里程碑"),
  undated:tr("未排期"),
  to:tr(" 至 "),
}));

type Feedback={map:MindMap;topicId:string;point:Point;camera:Camera;grip:TimelineGrip;preview:TimelinePreview};
const labels=localized(()=>({move:tr("移动"),start:tr("调整开始"),end:tr("调整结束"),create:tr("新增时间段")}));

export function timelineCursor(map:MindMap,grip:TimelineGrip,moving=false){
  if(grip.mode==="create")return "crosshair";
  if(grip.mode==="move"||grip.mode==="assign")return moving?"grabbing":"grab";
  const angle=(map.boardTransform?.rotation??0)+(grip.along==="y"?Math.PI/2:0);
  return ["ew-resize","nwse-resize","ns-resize","nesw-resize"][(Math.round(angle*4/Math.PI)%4+4)%4];
}

/** CSS-pixel affordances are separate from the persisted map, exports and hit order. */
export class TimelineFeedback{
  private hover?:Feedback;
  private root:HTMLElement;
  private guide:HTMLElement;
  private tip:HTMLElement;
  private title:HTMLElement;
  private action:HTMLElement;
  private dates:HTMLElement;
  constructor(root:HTMLElement){
    this.root=root;
    this.guide=root.querySelector<HTMLElement>(".timeline-guide")!;
    this.tip=root.querySelector<HTMLElement>(".timeline-tip")!;
    this.title=this.tip.querySelector("strong")!;
    this.action=this.tip.querySelector("span")!;
    this.dates=this.tip.querySelector("small")!;
  }
  track(pick:TimelinePick,map:MindMap,point:Point,camera:Camera){
    const {grip,target}=pick;
    if(!grip||!Object.hasOwn(map.topics,target.topicId))return "pointer";
    const local=mapLocalPoint(map,screenToWorld(point,camera));
    const drag=beginTimelineDrag(grip,map.topics[target.topicId],local,target.kind==="add"?target.date:undefined);
    if(!drag)return "pointer";
    this.hover={map,topicId:target.topicId,point,camera,grip,preview:previewTimelineDrag(drag,0)};
    return timelineCursor(map,grip);
  }
  draw(pointer:MindMapInput["pointer"],hoverPoint:Point|undefined,camera:Camera,width:number,height:number,valid:(map:MindMap)=>boolean){
    if(this.hover&&(this.hover.point!==hoverPoint||this.hover.camera!==camera||!valid(this.hover.map)))this.hover=undefined;
    if(pointer?.timeline&&pointer.map&&pointer.ref&&valid(pointer.map)){
      this.show({map:pointer.map,topicId:pointer.ref.topicId,point:pointer.current,camera,
        grip:pointer.timeline.drag.grip,preview:pointer.timeline.preview},pointer.moving,width,height);
    }else if(!pointer&&this.hover)this.show(this.hover,false,width,height);
    else if(!this.root.hidden)this.root.hidden=true;
  }
  private show({point,map,topicId,camera,grip,preview}:Feedback,moving:boolean,width:number,height:number){
    const {from,to,date,endDate,delta,days}=preview,{mode}=grip;
    const pose=similarity(map.origin,map.boardTransform?.rotation,map.boardTransform?.scale);
    const a=worldToScreen(pose.point(from),camera),b=worldToScreen(pose.point(to),camera);
    const length=moving||grip.bar?Math.hypot(b.x-a.x,b.y-a.y):0;
    this.root.hidden=false;
    this.root.dataset.moving=String(moving);
    this.root.dataset.mode=mode;
    this.guide.hidden=mode==="assign"&&moving&&!preview.assign;
    this.guide.style.width=length+"px";
    this.guide.style.transform="translate("+a.x+"px,"+a.y+"px) rotate("+Math.atan2(b.y-a.y,b.x-a.x)+"rad)";
    this.guide.dataset.ends=String(length>0&&(moving||grip.resizable));
    const name=mode==="create"?timelineText.create:map.topics[topicId].text||timelineText.untitled;
    const change=delta>0?timelineText.later+delta+timelineText.days:delta<0?timelineText.earlier+-delta+timelineText.days:timelineText.original;
    const action=mode==="assign"?(preview.assign?timelineText.milestone:timelineText.assign):
      mode==="move"?(moving?change:timelineText.drag):mode==="create"&&!moving?timelineText.period:labels[mode];
    const dates=endDate?date+timelineText.to+endDate+" · "+days+timelineText.days:date??timelineText.undated;
    if(this.title.textContent!==name)this.title.textContent=name;
    if(this.action.textContent!==action)this.action.textContent=action;
    if(this.dates.textContent!==dates)this.dates.textContent=dates;
    const upright=grip.along==="y";
    const left=upright?(point.x>=276?point.x-268:point.x+18):point.x-125;
    const x=Math.max(8,Math.min(width-258,left)),y=upright?point.y-32:point.y<84?point.y+24:point.y-74;
    this.tip.style.transform="translate("+Math.round(x)+"px,"+Math.round(Math.max(6,Math.min(height-70,y)))+"px)";
  }
}
