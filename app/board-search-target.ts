import {objectById,type BoardDocument,type BoardObject,type MindMap} from "../core/document.ts";
import {boxBounds,type Box,type Rect} from "../core/geometry.ts";
import {orientChild} from "../core/similarity.ts";
import {address} from "../core/binding-keys.ts";
import type {SearchHit,SearchSpan} from "../features/board-search.ts";
import {calendarCell} from "../features/calendar.ts";
import {appointments,calendarNote} from "../features/calendar-notes.ts";
import {chartLayout,ganttColumns,ganttFrame} from "../features/gantt-geometry.ts";
import {layoutIndex,layoutMap,parentIndex,topicTextAlign,topicTier,topicWorldBox} from "../features/mindmap-layout.ts";
import {cellAppearance,cellRange,unrotatedRange} from "../features/table.ts";
import {cellLines} from "../features/table-text.ts";
import {estimatedTextWidth,FLOW_LABEL_LINE_HEIGHT,graphemePrefix,normalizeBreaks,textRows,verticalTextRows} from "../features/text-layout.ts";
import {isTierCard,tierLayout,type TierCard} from "../features/tier-list.ts";
import {parseTodos} from "../features/todo.ts";
import {nodeFont,standaloneFont,topicMeasureContext} from "../platform/text-metrics.ts";
import {NodeLabelPainter,nodeTextRuns} from "../renderers/canvas2d/node-text.ts";
import {mergeBounds,topicLabelBox,type DrawGroup,type Primitive} from "../scene/board.ts";
import {connectorLabelBounds} from "../scene/connector-labels.ts";
import {layoutMindSummaries} from "../scene/mindmap-summary.ts";
import {cellTextBox} from "../scene/table-layout.ts";
import {topicPlacement} from "../scene/topic-placement.ts";

export type BoardSearchTarget=Readonly<{
  /** The whole painted element, independent of the local focus and word marks. */
  owner?:Box;
  bounds:Rect;highlights:readonly Rect[];outline?:Box;foldedBy?:string;fallback?:"summary"|"month"|"day"|"card";
}>;
type Item<K extends BoardObject["kind"]>=Extract<BoardObject,{kind:K}>;
type Part<K extends Primitive["kind"]>=Extract<Primitive,{kind:K}>;
const frame=(bounds:Rect,highlights:readonly Rect[]=[]):BoardSearchTarget=>({bounds,highlights});
const box=(at:Box["at"],width:number,height:number):Box=>({at,width,height,rotation:0});
const rectBox=({min,max}:Rect)=>box(min,max.x-min.x,max.y-min.y);
function owned({at,width,height,rotation}:Box,part:BoardSearchTarget|undefined){
  if(part)return {...part,owner:{at,width,height,rotation}};
}
const topicFrame=(owner:Box,highlights:readonly Rect[]=[]):BoardSearchTarget=>({owner,bounds:boxBounds(owner),highlights});
const local=(b:Box,x:number,y:number,w:number,h:number)=>
  boxBounds(orientChild(b,box({x:b.at.x+x,y:b.at.y+y},w,h)));
const spans=(hit:SearchHit):readonly SearchSpan[]=>hit.sourceSpans??[{start:hit.sourceStart,end:hit.sourceEnd}];

function measure(font:string,size:number){
  const ctx=topicMeasureContext();
  if(ctx)ctx.font=font;
  return (s:string)=>ctx?ctx.measureText(s).width:estimatedTextWidth(s,size);
}

// Ranges address the authored string, not the shortened excerpt. A match can span
// wrapped lines or differently styled runs. Measure prefixes to keep kerning intact.
function markRun(out:Rect[],ranges:readonly SearchSpan[],b:Box,text:string,start:number,x:number,y:number,
  w:number,h:number,width:(s:string)=>number,painted=text){
  if(w<=0||h<=0||!text.length)return;
  const scale=w/(width(painted)||w);
  for(const span of ranges){
    const left=Math.max(0,span.start-start),right=Math.min(text.length,span.end-start);
    if(left>=right)continue;
    const a=x+(left?width(text.slice(0,left))*scale:0);
    const end=x+(right===painted.length?w:width(text.slice(0,right))*scale);
    if(end>a)out.push(local(b,a,y,end-a,h));
  }
}
function visibleText(line:string,source:string,from:number){
  // A truncation ellipsis has no address in the source.
  return line.endsWith("…")&&!source.startsWith(line,from)?line.slice(0,-1):line;
}

// A long text object may contain hundreds of results. Build its visual row
// index once for the lifetime of its layout rather than rescanning each time.
const lineStarts=new WeakMap<readonly string[],number[]>();
function linesAt(hit:SearchHit,block:Part<"textBlock">,source:string,offset=0){
  const {box:b,lines,textAlign,fontSize}=block,step=fontSize*1.4;
  const width=measure(standaloneFont(fontSize,block),fontSize),out:Rect[]=[],ranges=spans(hit);
  let starts=lineStarts.get(lines);
  if(!starts){
    const text=normalizeBreaks(source);
    let at=0;
    starts=lines.map(line=>{
      const start=at;
      at+=line.length;
      if(text[at]==="\n")at++;
      return start;
    });
    if(lines.length>32)lineStarts.set(lines,starts);
  }
  let first=0,last=lines.length;
  while(first<last){
    const middle=(first+last)>>>1;
    if(starts[middle]+offset<=hit.sourceStart)first=middle+1;else last=middle;
  }
  for(let i=Math.max(0,first-1);i<lines.length&&out.length<48;i++){
    const at=starts[i]+offset,row=lines[i];
    const top=i*step;
    if(top>=b.height||at>=ranges.at(-1)!.end)break;
    const painted=row.endsWith(" ")&&width(row)>b.width?row.trimEnd():row;
    const line=visibleText(painted,source,at-offset);
    if(at+line.length>hit.sourceStart&&line){
      const w=b.width<fontSize?width(painted):Math.min(width(painted),b.width);
      const x=textAlign==="right"?b.width-w:textAlign==="center"?(b.width-w)/2:0;
      markRun(out,ranges,b,line,at,x,top+fontSize*.1,w,Math.min(step-fontSize*.2,b.height-top-fontSize*.1),width,painted);
    }
  }
  return out;
}

function labelMarks(hit:SearchHit,label:Part<"nodeLabel">){
  const {box:b,text,fontSize,weight,fontFamily,maxLines}=label;
  const ctx=topicMeasureContext(),width=measure(nodeFont(fontSize,weight,fontFamily),fontSize);
  // Reuse the renderer's optical centering and capacity rules. Keep no long-lived
  // label cache here (its entries would outlive a closed or locked board).
  const runs=ctx?new NodeLabelPainter().runs(ctx,label):nodeTextRuns(label.rows??(
    label.vertical?verticalTextRows(text,maxLines,()=>true):textRows(text,b.width,fontSize,{flowLabel:true,maxLines})),
    fontSize,fontSize*(label.rows?1.35:FLOW_LABEL_LINE_HEIGHT),s=>({width:width(s),actualBoundingBoxAscent:0,
      actualBoundingBoxDescent:0,actualBoundingBoxLeft:0,actualBoundingBoxRight:0}),label);
  const out:Rect[]=[],ranges=spans(hit),source=normalizeBreaks(text);
  let at=0;
  for(const run of runs){
    while(source[at]==="\n")at++;
    const line=visibleText(run.text,source,at),x=b.width/2+run.x-width(run.text)/2;
    if(source.startsWith(line,at))markRun(out,ranges,b,line,at,x,b.height/2+run.baseline-fontSize*.88,width(run.text),fontSize*1.18,width,run.text);
    at+=line.length;
  }
  return out;
}

function mapTarget(hit:SearchHit,map:MindMap,group:DrawGroup){
  const scale=map.scale??1,k=map.boardTransform?.scale??1;
  if(hit.summaryId){
    const summary=layoutMindSummaries(map).find(s=>s.summary.id===hit.summaryId);
    if(!summary)return {...frame(group.bounds),owner:rectBox(group.bounds),fallback:"summary" as const};
    const b=topicWorldBox(map,summary.box);
    return topicFrame(b,labelMarks(hit,{kind:"nodeLabel",box:b,rows:summary.lines,text:summary.summary.text,
      fontSize:16*scale*k,weight:600,maxLines:summary.lines.length,color:""}));
  }
  if(!hit.topicId||!Object.hasOwn(map.topics,hit.topicId))return;
  const index=layoutIndex(layoutMap(map)),row=index.get(hit.topicId);
  if(!row){
    const folded=hit.foldedBy&&index.get(hit.foldedBy);
    if(folded&&folded.topic.collapsed)return {...topicFrame(topicWorldBox(map,folded.box)),foldedBy:folded.topic.id};
    // The displayed map may already have temporarily revealed an outer ancestor.
    const parents=parentIndex(map);
    for(let id=parents.get(hit.topicId);id;id=parents.get(id)){
      const ancestor=index.get(id);
      if(ancestor)return {...topicFrame(topicWorldBox(map,ancestor.box)),foldedBy:id};
    }
    return;
  }
  const owner=topicWorldBox(map,row.box);
  if(hit.kind==="note"||hit.field!=="text"||row.topic.image?.only)return topicFrame(owner);
  const b=topicWorldBox(map,topicLabelBox(row,scale));
  return topicFrame(owner,labelMarks(hit,{kind:"nodeLabel",box:b,text:row.topic.text,rows:row.lines,fontSize:row.fontSize*k,
    maxLines:row.lines.length,weight:topicTier(row.depth).weight,fontFamily:row.topic.appearance?.fontFamily,
    align:topicTextAlign(row.topic),color:""}));
}

function tableTarget(hit:SearchHit,table:Item<"table">){
  if(hit.row===undefined||hit.col===undefined)return;
  let pos={row:hit.row,col:hit.col};
  if(hit.rowKey!==undefined&&hit.colKey!==undefined){
    if(!table.bindingKeys)return;
    if(table.bindingKeys.rows[pos.row]!==hit.rowKey||table.bindingKeys.cols[pos.col]!==hit.colKey){
      const next=address(table,{id:table.id,row:hit.rowKey,col:hit.colKey});
      if(!next)return;
      pos=next;
    }
  }
  const cell=table.cells[pos.row]?.[pos.col];
  if(!cell)return;
  const raw=unrotatedRange(table,cellRange(pos)),style=cellAppearance(table,cell),lines=cellLines(cell,raw.width,style);
  const textBox=orientChild(table,cellTextBox(raw,style.fontSize,lines.length));
  const outline=orientChild(table,raw);
  return {...frame(boxBounds(outline),linesAt(hit,{...style,kind:"textBlock",box:textBox,lines,textAlign:style.align},cell.text)),outline};
}

function ganttTarget(hit:SearchHit,item:Item<"gantt">){
  const {plan,sx,sy}=chartLayout(item);
  // Match the row captions in scene/gantt-layout without asking the projector
  // to draw dependencies or rows outside this match.
  function caption(raw:string,limit:number,x:number,y:number,size:number,weight:number,max:number,offset=0){
    const full=raw.replace(/[\n\r\t]/gu," "),prefix=graphemePrefix(full,limit);
    const {highlights}=captionMarks(hit,{kind:"text",text:prefix===full?full:prefix+"…",color:"",
      at:{x:x*sx,y},size:size*Math.min(sx,sy),weight,maxWidth:max*sx,
      align:hit.field==="owner"||hit.field==="date"?"center":"left"},full,offset);
    return highlights.map(({min,max})=>local(item,min.x,min.y,max.x-min.x,max.y-min.y));
  }
  if(!hit.taskId)return frame(local(item,42*sx,8*sy,318*sx,40*sy),caption(plan.title,18,48,28*sy,18,700,306));
  const task=plan.byId.get(hit.taskId);
  if(!task)return;
  const y=(ganttFrame.top+(task.number-1)*ganttFrame.row)*sy,h=ganttFrame.row*sy;
  const bounds=local(item,0,y,ganttFrame.left*sx,h);
  const indent=Math.min(60,task.depth*14),center=y+h/2;
  let marks:Rect[]=[];
  if(hit.field==="text")marks=caption(task.topic.text,Math.floor((153-indent)/13),42+indent,center,13,
    task.topic.childIds.length?700:500,153-indent);
  else if(hit.field==="owner"&&task.topic.task?.owner)marks=caption(task.topic.task.owner,4,234,center,12,500,59);
  else if(hit.field==="date"&&task.start)marks=caption(task.start.slice(5).replace("-","/"),5,301,center,12,500,66,5);
  if(marks.length)return frame(bounds,marks);
  const column=ganttColumns.find(c=>c.field===hit.field);
  return frame(bounds,column?[local(item,column.x*sx,y,(column.right-column.x)*sx,h)]:[]);
}

function inCalendarCell(p:Primitive,cell:Box):p is Part<"box"|"text">{
  if(p.kind!=="box"&&p.kind!=="text")return false;
  const {x,y}=p.kind==="box"?p.box.at:p.at;
  return x>=cell.at.x&&x<cell.at.x+cell.width&&y>=cell.at.y&&y<cell.at.y+cell.height;
}

// Note hits address the full day string. The painted caption omits the color
// marker but keeps the checkmark, and blank lines still occupy source offsets.
function calendarNoteMarks(hit:SearchHit,p:Part<"text">,entries:string,row:number){
  const lines=entries.split("\n"),line=lines[row];
  if(line===undefined)return;
  const note=calendarNote(line),source=(note.done?"✓ ":"")+note.text;
  let offset=line.length-source.length;
  for(let i=0;i<row;i++)offset+=lines[i].length+1;
  return captionMarks(hit,p,source,offset).highlights;
}

function calendarTarget(hit:SearchHit,item:Item<"calendar">,group:DrawGroup,zoom:number){
  if(!hit.day||!hit.day.startsWith(item.month))return {...frame(group.bounds),fallback:"month" as const};
  const cell=calendarCell(item,hit.day);
  if(!cell)return;
  const tasks=appointments(item,hit.day);
  const row=hit.key!==undefined?tasks.findIndex(t=>t.key===hit.key):hit.row!==undefined?tasks.length+hit.row:undefined;
  if(row!==undefined&&row<0)return;
  // Reuse the zoom-specific painted strips, including truncation and overflow.
  // Repeated text and empty lines are distinct even on the same date.
  let index=0,strip:Box|undefined,dayMarks:readonly Rect[]=[];
  for(const p of group.calendar?.(zoom)??[]){
    if(!inCalendarCell(p,cell))continue;
    if(p.kind==="box"){
      if((p.calendarTone==="tag"||p.calendarTone==="done")&&index++===row)strip=p.box;
    }else if(p.calendarDate&&hit.field==="date"){
      dayMarks=captionMarks(hit,p,p.text,hit.day.length-p.text.length).highlights;
    }else if(row===undefined&&p.calendarTone==="holiday"){
      return hit.field==="holiday"?captionMarks(hit,p,item.holidays?.[hit.day]):frame(boxBounds(cell),dayMarks);
    }else if(strip&&row!==undefined&&p.align==="left"){
      if(hit.field!=="text")return frame(boxBounds(strip),dayMarks);
      const marks=hit.row===undefined?captionMarks(hit,p,tasks[row]?.text).highlights:
        calendarNoteMarks(hit,p,item.entries[hit.day],hit.row);
      if(!marks)return;
      return frame(boxBounds(strip),marks);
    }
  }
  return {...frame(boxBounds(cell),dayMarks),fallback:"day" as const};
}

function cardTarget(hit:SearchHit,part:Part<"cardText">){
  const {box:b,layout:{glyphs,blocks,hasJson}}=part;
  const ranges=spans(hit),out:Rect[]=[];
  const title=hit.field==="title",ordered=!hasJson&&b.content.kind!=="calculator";
  // Rich text glyphs are in source order. Jump to the run before the first hit;
  // JSON folding and calculator result markers can move backwards in the source.
  let from=0,to=glyphs.length,bounds:Rect|undefined;
  if(ordered)while(from<to){
    const mid=(from+to)>>>1;
    if(glyphs[mid].at<hit.sourceStart)from=mid+1;else to=mid;
  }
  for(let i=Math.max(0,from-1);i<glyphs.length&&out.length<48;i++){
    const g=glyphs[i];
    if(ordered&&g.at>=ranges.at(-1)!.end)break;
    if(title?i!==0:g.marker||g.at+g.text.length<=hit.sourceStart)continue;
    if(g.baseline>b.height)break;
    const before=out.length;
    if(g.formula){
      if(ranges.some(s=>g.at<s.end&&g.at+g.text.length>s.start)){
        const k=g.width/g.formula.width;
        out.push(local(b,g.x,g.baseline+g.formula.top*k,g.width,g.formula.height*k));
      }
    }else markRun(out,ranges,b,g.text,g.at,g.x,g.baseline-.88*g.size,g.width,g.size*1.18,measure(g.font,g.size));
    // One visible match can cross several Markdown emphasis/link boundaries.
    if(out[before]&&g.at<hit.sourceEnd)bounds=mergeBounds(bounds,out[before]);
  }
  if(out.length)return frame(bounds??out[0],out);
  const block=!title&&blocks.findLast(block=>block.start<=hit.sourceStart);
  const fallback=block&&block.top<b.height?
    local(b,0,block.top,b.width,Math.min(b.height,block.bottom)-block.top):boxBounds(b);
  return {...frame(fallback),fallback:"card" as const};
}

function todoTarget(hit:SearchHit,item:Item<"shape">,group:DrawGroup){
  const blocks=group.items.filter((p):p is Part<"textBlock">=>p.kind==="textBlock");
  if(hit.field==="title"&&blocks[0])return frame(boxBounds(blocks[0].box),linesAt(hit,blocks[0],item.content?.title??""));
  // Paragraphs count non-empty tasks. The title and completion count are first.
  const block=hit.paragraph&&blocks[hit.paragraph+1];
  if(block&&block.fontWeight===400){
    const label=normalizeBreaks(item.label),from=label.lastIndexOf("\n",hit.sourceStart)+1;
    const end=label.indexOf("\n",hit.sourceStart);
    const line=label.slice(from,end<0?label.length:end),text=parseTodos(line)[0]?.text;
    if(text)return frame(boxBounds(block.box),linesAt(hit,block,text,from+line.lastIndexOf(text)));
  }
  return {...frame(group.bounds),fallback:"card" as const};
}

const tierLayouts=new WeakMap<TierCard,ReturnType<typeof tierLayout>>();
function tierTarget(hit:SearchHit,item:TierCard,group:DrawGroup){
  let layout=tierLayouts.get(item);
  if(!layout)tierLayouts.set(item,layout=tierLayout(item));
  const {pad,images,gap,header,rows}=layout;
  const row=hit.row===undefined?undefined:rows[hit.row];
  if(hit.row!==undefined&&!row||hit.col!==undefined&&!row?.items[hit.col])return;
  const r=!row?{x:pad,y:0,w:images.x-pad-gap,h:header}:hit.col===undefined?row.label:row.slot(hit.col);
  const raw=!row?item.label:hit.col===undefined?row.tier?.name??"":row.items[hit.col].text;
  const placement=topicPlacement(group),pose=placement?.origin.transform,marks:Rect[]=[];
  const left=item.at.x+r.x,top=item.at.y+r.y;
  let at=0;
  for(const p of (placement?.local??group).items){
    if(p.kind!=="text"||p.editorOnly||p.at.x<left||p.at.x>left+r.w||p.at.y<top||p.at.y>top+r.h)continue;
    for(const mark of captionMarks(hit,p,raw.slice(at),at).highlights)marks.push(pose?pose.bounds(mark):mark);
    at+=p.text.length;
    if(at>=raw.length)break;
  }
  return frame(local(item,r.x,r.y,r.w,r.h),marks);
}

function shapeTarget(hit:SearchHit,item:Item<"shape">,group:DrawGroup){
  if(group.gantt||hit.kind==="note")return owned(item,frame(group.bounds));
  if(isTierCard(item))return owned(item,tierTarget(hit,item,group));
  if(item.content?.kind==="todo")return owned(item,todoTarget(hit,item,group));
  const card=group.items.find(p=>p.kind==="cardText");
  if(card)return owned(card.box,cardTarget(hit,card));
  const label=group.items.find(p=>p.kind==="nodeLabel");
  return owned(item,frame(group.bounds,label&&label.text===item.label&&hit.field==="text"?labelMarks(hit,label):[]));
}

function captionMarks(hit:SearchHit,label:Part<"text">,source=label.text,offset=0){
  const {size,at,text,align}=label;
  const width=measure(nodeFont(size,label.weight,label.fontFamily),size);
  const w=Math.min(label.maxWidth??Infinity,width(text));
  const x=at.x-(align==="right"?w:align==="center"?w/2:0);
  const b=box({x,y:at.y-size*.6},w,size*1.2),out:Rect[]=[];
  const painted=visibleText(text,source,0);
  markRun(out,spans(hit),b,painted,offset,0,0,w,b.height,width,text);
  return frame(boxBounds(b),out);
}

function captionTarget(hit:SearchHit,item:BoardObject,group:DrawGroup){
  const fallback=item.kind==="connector"?connectorLabelBounds(group)??group.bounds:group.bounds;
  if(hit.kind==="note"||item.kind==="connector"&&hit.field!=="text")return frame(fallback);
  const labels=group.items.filter((p):p is Part<"text">=>p.kind==="text");
  const label=item.kind==="timer"?labels.find(p=>p.text===item.title):item.kind==="attachment"?
    (item.web?labels[0]:labels.find(p=>p.weight===650)):labels[hit.field==="description"?1:0];
  if(!label)return frame(fallback);
  if(item.kind==="section"){
    const description=hit.field==="description";
    const raw=description?item.description:item.title;
    const displayed=(s:string)=>description?s.replace(/\s+/gu," ").trimStart():s.trimStart();
    const at=(i:number)=>displayed(raw.slice(0,i)).length;
    const sourceSpans=spans(hit).map(s=>({start:at(s.start),end:at(s.end)}));
    return captionMarks({...hit,sourceSpans},label,displayed(raw));
  }
  if(item.kind==="attachment")return captionMarks(hit,label,item.name);
  return frame(fallback,captionMarks(hit,label).highlights);
}

/** The caller supplies the single visible group (including temporary overrides).
 * Do not access group.items on a map, table, calendar or chart: it can materialize
 * every primitive of that object, including rows outside the viewport. */
export function boardSearchTarget(hit:SearchHit,doc:BoardDocument,group:DrawGroup|undefined,zoom:number,displayed?:MindMap):BoardSearchTarget|undefined{
  const item=objectById(doc,hit.id);
  if(!item||!group||group.id!==item.id)return;
  switch(item.kind){
    case "mindmap":return mapTarget(hit,displayed?.id===item.id?displayed:item,group);
    case "table":return owned(item,tableTarget(hit,item));
    case "gantt":return owned(item,ganttTarget(hit,item));
    case "calendar":case "attachment":{
      // Their captions and zoom-dependent strips are painted along local axes.
      // Transform only the selected rectangles after locating the visible line.
      const placement=topicPlacement(group),source=placement?.local??group;
      const part=item.kind==="calendar"?
        calendarTarget(hit,item.rotation?{...item,rotation:0}:item,source,zoom):captionTarget(hit,item,source);
      const pose=placement?.origin.transform;
      if(!part||!pose)return owned(item,part);
      return owned(item,{...part,bounds:pose.bounds(part.bounds),highlights:part.highlights.map(r=>pose.bounds(r))});
    }
    case "shape":return shapeTarget(hit,item,group);
    case "text":{
      const block=group.items.find(p=>p.kind==="textBlock");
      const marks=block?linesAt(hit,block,item.text):[];
      const pick=group.picks[0];
      return owned(pick&&"box" in pick?pick.box:block?.box??item,frame(marks[0]??group.bounds,marks));
    }
    case "connector":{
      const part=captionTarget(hit,item,group);
      return owned(rectBox(part.bounds),part);
    }
    case "section":case "timer":return owned(item,captionTarget(hit,item,group));
    default:return frame(group.bounds);
  }
}
