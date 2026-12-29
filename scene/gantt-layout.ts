import type {Rect} from "../core/geometry.ts";
import type {GanttObject} from "../core/gantt.ts";
import {calendarDay} from "../core/calendar-date.ts";
import {branchColors,calendarTicks,tickGroups} from "../features/gantt-calendar.ts";
import {chartLayout,ganttColumns,ganttFrame} from "../features/gantt-geometry.ts";
import {taskDuration} from "../features/gantt.ts";
import {graphemePrefix} from "../features/text-layout.ts";
import type {Primitive} from "./board.ts";

const ink=["#18273c","#f0f4fc"],muted=["#57687d","#acbbcf"],border=["#d9e1ec","#3d485a"],
  light=["#e9eef5","#333e50"],heading=["#f3f6fb","#263143"],paper=["#ffffff","#1c2533"],
  accent=["#1261cc","#89bcff"],alert=["#c13742","#ff949a"],green=["#167c56","#64dcbb"];
const darkBars=["#78a8ff","#45c6b2","#bd9afa","#eda557","#ef8bad","#61bfeb"];
const paleBars=["#e2ebff","#d5f2ee","#eee6ff","#feebd9","#ffe2eb","#d8f2fc"];
const dimBars=["#334870","#234d4e","#44385f","#57402f","#5e3448","#234961"];
type Tone=readonly string[];

/** Build a sliding band of tasks for the canvas. The default call keeps every row for exports. */
export function ganttLayout(item:GanttObject,source?:GanttObject){
  const layout=chartLayout(item,source?.tasks!==item.tasks?source:undefined);
  const {row,top}=ganttFrame,n=layout.plan.rows.length;
  let full:Primitive[]|undefined,prior:{first:number;last:number;compact:boolean;items:Primitive[]}|undefined;
  return (area?:Rect,zoom=Infinity)=>{
    if(!area||n<=64)return full??=draw(item,source,layout,0,n,false);
    const y=(world:number)=>((world-item.at.y)/layout.sy-top)/row;
    // Include a guard row for separators and the date tooltip shown during a drag.
    const first=Math.max(0,Math.floor((y(area.min.y)-2)/16)*16);
    const last=Math.min(n,Math.ceil((y(area.max.y)+2)/16)*16);
    const compact=zoom*row*layout.sy<3;
    if(!compact&&first===0&&last===n)return full??=draw(item,source,layout,0,n,false);
    if(prior&&prior.first===first&&prior.last===last&&prior.compact===compact)return prior.items;
    const items=draw(item,source,layout,first,last,compact);
    prior={first,last,compact,items};
    return items;
  };
}

function draw(item:GanttObject,source:GanttObject|undefined,layout:ReturnType<typeof chartLayout>,first:number,last:number,compact:boolean){
  const {plan,width,height,sx,sy,axis,bars}=layout;
  const {top,row,left,footer,pad}=ganttFrame,right=width-pad,bottom=height-footer;
  const k=Math.min(sx,sy),out:Primitive[]=[];
  function controls(count:number){
    for(let i=out.length-count;i<out.length;i++)out[i]={...out[i],editorOnly:true};
  }
  const pos=(x:number,y:number)=>({x:item.at.x+x*sx,y:item.at.y+y*sy});
  function box(x:number,y:number,w:number,h:number,tone:Tone,radius=0,stroke?:Tone,shape:"rect"|"diamond"="rect",role?:Primitive["chartRole"]){
    if(w<=0||h<=0)return;
    out.push({kind:"box",box:{at:pos(x,y),width:w*sx,height:h*sy,rotation:0},shape,radius:radius*k,
      fill:tone[0],darkFill:tone[1],stroke:stroke?.[0]??"transparent",darkStroke:stroke?.[1],strokeWidth:stroke?k:0,
      ...(role?{chartRole:role}:{})});
  }
  const barFill=(x:number,y:number,w:number,h:number,tone:Tone,radius=0)=>box(x,y,w,h,tone,radius,undefined,"rect","value");
  function text(x:number,y:number,label:string,size=13,tone:Tone=ink,weight=500,align:"left"|"center"|"right"="left",limit?:number,caption=false){
    out.push({kind:"text",at:pos(x,y),text:label,size:size*k,color:tone[0],darkColor:tone[1],weight,align,maxWidth:limit&&limit*sx,...(caption?{chartRole:"caption" as const}:{})});
  }
  function line(points:number[][],tone:Tone=light,weight=1){
    out.push({kind:"path",points:points.map(([x,y])=>pos(x,y)),width:weight*k,color:tone[0],darkColor:tone[1],
      ...(tone===light?{chartRole:"guide" as const}:tone===border?{chartRole:"grid" as const}:{})});
  }
  const short=(value:string,n:number)=>{
    const full=value.replace(/[\n\r\t]/gu," "),start=graphemePrefix(full,n);
    return start===full?full:start+"…";
  };
  const yAt=(i:number)=>top+(i+.5)*row;
  function drawHeader(){
    box(0,0,width,height,paper,12,border);
    for(let j=0;j<3;j++)box(17,19+7*j,[15,21,11][j],4,accent,2);
    text(48,28,short(plan.title,18),18,ink,700,"left",306);
    const progressX=width-316;
    text(progressX-26,28,plan.first?plan.first+"  —  "+plan.last:"未排期",13,muted,500,"right",206);
    box(progressX,25,88,6,border,3);
    barFill(progressX,25,88*plan.progress/100,6,accent,3);
    text(progressX+100,28,plan.progress+"%",15,ink,700);
    text(width-114,28,plan.done+" / "+plan.total,12,muted,500,"right",56);
    box(width-94,13,78,30,heading,7,border);
    text(width-55,28,"展开  ↗",13,accent,600,"center");controls(2);
    box(.6,56,width-1.2,52,heading);
    line([[0,56],[width,56]],border);
    text(21,82,"#",12,muted,600,"center");
    for(const c of ganttColumns)text(c.field==="text"?c.x+5:(c.x+c.right)/2,82,c.label,12,muted,600,c.field==="text"?"left":"center");
    const ticks=calendarTicks(axis.start,axis.end,axis.zoom>=20?Math.max(axis.zoom,28):axis.zoom);
    const at=(day:number)=>Math.min(right,Math.max(left,left+(day-axis.start)*axis.zoom));
    const today=calendarDay(plan.today)!;
    for(const group of tickGroups(ticks)){
      const a=at(group.day),w=at(group.end)-a;
      if(w>44)text(a+7,70,w>=90?group.label:group.label.split(" ").slice(-2).join(""),12,ink,600,"left",w-10);
      line([[a,56],[a,82]],border);
    }
    line([[left,82],[right,82]],border);
    for(const tick of ticks){
      const a=at(tick.day),w=at(tick.end)-a;
      const now=tick.day<=today&&tick.end>today;
      if(tick.weekend)box(a,82,w,bottom-82,["#f6f8fb","#202c3d"],0,undefined,"rect","weekend");
      if(now&&axis.zoom>=20)box(a,82,w,26,["#dbe9ff","#314d77"]);
      const label=tick.end-tick.day===1?tick.label.split(" ")[0]:tick.label;
      if(w>=label.length*6+3)text(a+w/2,95,label,12,now?accent:muted,now?700:500,"center",w-2);
      line([[a,82],[a,bottom]],light);
    }
    line([[right,82],[right,bottom]],light);
    line([[0,top],[width,top]],border);
    if(today>=axis.start&&today<=axis.end){
      const x=at(today+.5);
      line([[x,top],[x,bottom]],["#f28b3a","#f5a355"],1.3);
      box(x-2.5,top-2.5,5,5,["#f28b3a","#f5a355"],2.5);
    }
  }
  function drawRows(){
    for(let i=first;i<last;i++){
      const r=plan.rows[i],y=yAt(i),branch=!!r.topic.childIds.length,done=r.progress===100,n=r.branch%branchColors.length;
      const color=[branchColors[n],darkBars[n]];
      if(compact){
        box(1,y-row/2,6,row,color);
        box(14,y-5,Math.min(146,12*r.topic.text.length),10,done?green:muted);
        continue;
      }
      if(branch)box(1,y-row/2,left-1,row,heading);
      box(1,y-row/2+4,3,row-8,color,1);
      box(14,y-7,14,14,done?green:paper,3,done?green:["#a6b3c3","#65778f"]);
      if(done)line([[17,y],[20,y+3],[25,y-3]],paper,1.8);
      const indent=Math.min(60,r.depth*14);
      text(42+indent,y,short(r.topic.text,Math.floor((153-indent)/13)),13,ink,branch?700:500,"left",153-indent);
      text(234,y,short(r.topic.task?.owner??"—",4),12,muted,500,"center",59);
      text(301,y,r.start?r.start.slice(5).replace("-","/"):"未排期",12,r.conflicts.length?alert:muted,500,"center",66);
      const days=taskDuration(r);
      text(359,y,days?days+" 天":r.start?"◆":"—",12,muted,500,"center",44);
      text(408,y,r.progress+"%",13,done?green:ink,600,"center",48);
      text(448,y,r.conflicts.length?"!":r.waiting.length?"?":"···",15,r.conflicts.length?alert:muted,700,"center");
      if(!r.conflicts.length&&!r.waiting.length)controls(1);
      line([[1,y+row/2],[width-1,y+row/2]],light);
    }
    line([[left,56],[left,bottom]],border,1.2);
  }
  function drawDependencies(){
    // A dependency can pass through this band even when both tasks are off screen.
    if(!compact)for(const [i,r] of plan.rows.entries()){
      const b=bars[i];
      if(!b)continue;
      for(const id of r.topic.task?.predecessors??[]){
        const j=plan.byId.get(id)!.number-1,a=bars[j];
        if(!a||i<first&&j<first||i>=last&&j>=last)continue;
        const x=a.x+a.width,y=yAt(j),end=b.x,to=yAt(i),mid=y+Math.sign(i-j)*row/2;
        const color=r.conflicts.includes(id)?alert:["#94a4ba","#72839a"];
        const bend=Math.min(x+12,(x+end)/2);
        line(end-x>16?[[x,y],[bend,y],[bend,to],[end,to]]:
          [[x,y],[x+6,y],[x+6,mid],[end-8,mid],[end-8,to],[end,to]],color,1.3);
        line([[end-4,to-3],[end,to],[end-4,to+3]],color,1.4);
      }
    }
  }
  function drawBars(){
    for(let i=first;i<last;i++){
      const bar=bars[i],r=plan.rows[i];
      if(!bar)continue;
      const y=yAt(i),{x,width:w,milestone}=bar,n=r.branch%branchColors.length;
      const tone=[branchColors[n],darkBars[n]],fill=[paleBars[n],dimBars[n]],edge=r.conflicts.length?alert:tone;
      if(compact){box(x,y-10,w,20,tone);continue;}
      if(milestone)box(x,y-8,16,16,tone,0,edge,"diamond","value");
      else if(r.summary){
        barFill(x,y-4,w,5,tone,2);barFill(x,y-2,4,8,tone,1);barFill(x+w-4,y-2,4,8,tone,1);
      }else{
        box(x,y-10,w,20,fill,5,edge);
        barFill(x,y-10,w*r.progress/100,20,tone,4);
        if(w>=28){
          for(const grip of [x+5,x+w-5])line([[grip,y-4],[grip,y+4]],
            grip<x+w*r.progress/100?paper:tone,1.5);
          controls(2);
        }
      }
      const caption=short(r.topic.text,10),need=caption.length*12;
      if(!r.summary&&x+w+need+12<right)text(x+w+8,y,caption,12,muted,500,"left",right-x-w-10,true);
      else if(!r.summary&&!r.topic.task?.predecessors?.length&&x-left>need+12)text(x-8,y,caption,12,muted,500,"right",x-left-10,true);
    }
  }
  drawHeader();
  drawRows();
  drawDependencies();
  drawBars();
  line([[0,bottom],[width,bottom]],border);
  text(18,bottom+22,"＋  新增任务",14,accent,600);controls(1);
  box(219,bottom+16,12,12,muted,0,undefined,"diamond","value");text(238,bottom+22,"里程碑",12,muted);
  barFill(311,bottom+19,21,3,muted);barFill(311,bottom+19,3,7,muted);barFill(329,bottom+19,3,7,muted);
  text(340,bottom+22,"汇总",12,muted);
  text(left+4,bottom+22,plan.rows.length?"拖动任务条改期    ·    拖两端调工期    ·    空白处拖出排期":"暂无任务，点「新增任务」开始排期",12,muted,500,"left",width-left-218);controls(1);
  if(plan.conflicts){text(right,bottom+22,plan.conflicts+" 项冲突   查看顺延 ›",13,alert,600,"right");controls(1);}
  if(source&&source.tasks!==item.tasks){
    const i=item.tasks.findIndex((task,index)=>task!==source.tasks[index]);
    const bar=bars[i],entry=plan.rows[i];
    if(bar&&entry?.start){
      const days=taskDuration(entry),w=days?246:150;
      const x=Math.max(left+4,Math.min(right-w-4,bar.x+(bar.width-w)/2)),y=yAt(i)-32;
      const label=days?entry.start+" — "+entry.finish+"  ·  "+days+" 天":entry.start+"  ·  里程碑";
      box(x,y-15,w,30,ink,6);text(x+w/2,y,label,13,paper,600,"center",w-14);controls(2);
    }
  }
  return out;
}
