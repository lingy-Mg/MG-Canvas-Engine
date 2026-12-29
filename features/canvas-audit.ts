import {objectById,type BoardObject,type Id} from "../core/document.ts";
import {incidentConnectorIds} from "../core/connection-index.ts";
import {flowGroupOf} from "../core/flow-groups.ts";
import {boxBounds,type Rect} from "../core/geometry.ts";
import {SceneProjection} from "../scene/projector.ts";
import type {DrawGroup} from "../scene/board.ts";
import {EditorSession} from "../session/editor.ts";
import type {BoardDocument} from "../core/document.ts";
import {CommandError} from "./command-error.ts";
import {fileFrame,filePreview,previewFormat} from "./file-preview.ts";
import {textRows} from "./text-layout.ts";
import {plainTextWidth} from "./plain-text.ts";

export type ReviewOptions={ids?:readonly Id[];minGap?:number;minFontPx?:number;zoom?:number;limit?:number};
type Finding={code:"OVERLAP"|"TIGHT_GAP"|"TEXT_OVERFLOW"|"SMALL_TEXT"|"COMPACT_PREVIEW";ids:Id[];bounds:Rect[];hint:string;
  gap?:number;sizePx?:number;requiredHeight?:number;cell?:{row:number;col:number}};
const round=(n:number)=>Math.round(n*100)/100;
const distance=(a:Rect,b:Rect)=>Math.max(b.min.x-a.max.x,a.min.x-b.max.x,b.min.y-a.max.y,a.min.y-b.max.y);
function contentShape(item:BoardObject){
  if(item.kind==="shape")return !!(item.label||item.content||item.assetId);
  return ["text","mindmap","image","attachment","table"].includes(item.kind);
}
function inspectContent(item:BoardObject,g:DrawGroup,zoom:number,minFontPx:number,emit:(finding:Finding)=>void){
  const base={ids:[item.id],bounds:[g.bounds]};
  let smallest=Infinity;
  if(item.kind==="attachment"&&previewFormat(item.name)&&!filePreview(item))
    emit({...base,code:"COMPACT_PREVIEW",hint:"Enlarge the frame if an inline preview is intended. Confirm decoder status with canvas_media."});
  for(const p of g.items){
    if(p.kind==="text"&&p.text)smallest=Math.min(smallest,p.size);
    if(p.kind==="cardText"){
      for(const run of p.layout.glyphs)if(run.text)smallest=Math.min(smallest,run.size);
      if(p.layout.height>p.box.height+1)emit({...base,code:"TEXT_OVERFLOW",requiredHeight:Math.ceil(p.layout.height),hint:"Increase the card height."});
    }
    if(p.kind==="textBlock"&&p.lines.some(Boolean)){
      smallest=Math.min(smallest,p.fontSize);
      const height=Math.ceil(p.lines.length*p.fontSize*1.4);
      if(p.clip&&height>p.box.height+1)emit({...base,code:"TEXT_OVERFLOW",cell:p.cell,
        ...(!p.cell?{requiredHeight:height}:{}),hint:p.cell?"Preview fitTableRows for this table, then check the objects below it.":"Increase the fixed text height."});
    }
    if(p.kind==="nodeLabel"&&p.text){
      smallest=Math.min(smallest,p.fontSize);
      if(item.kind!=="shape"||p.rows||p.vertical)continue;
      const lines=textRows(p.text,p.box.width,p.fontSize,{flowLabel:true,maxLines:p.maxLines+1,
        measure:t=>plainTextWidth(t,p.fontSize,{fontWeight:700})});
      if(lines.length>p.maxLines||p.box.height+1<p.fontSize||p.box.width<p.fontSize*.5)
        emit({...base,code:"TEXT_OVERFLOW",hint:"Enlarge the label area or shorten the text. Inspect the node at 100%."});
    }
  }
  if(smallest*zoom<minFontPx)emit({...base,code:"SMALL_TEXT",sizePx:round(smallest*zoom),hint:"Inspect at the intended zoom. Enlarge essential text or use a detail view."});
}

/** Inspect painted bounds. Title plates, empty backdrops, freehand marks and wires are not content obstacles.
 * Mind maps have large empty spaces, so use individual topic boxes in the narrow phase. */
function scanCanvas(editor:EditorSession,scene:SceneProjection,options:ReviewOptions,emit:(issue:Finding)=>void){
  const {minGap=12,minFontPx=12,zoom=editor.camera.zoom}=options;
  const focus=options.ids&&new Set(options.ids);
  const doc=editor.doc;
  let scanned=0,comparisons=0,incomplete=false;
  const boxes=new Map<Id,Rect[]>();
  const parts=(g:DrawGroup)=>{
    if(!boxes.has(g.id)){
      const regions=doc.objects[g.id].kind==="mindmap"?g.items.flatMap(p=>p.kind==="box"||p.kind==="nodeLabel"?[boxBounds(p.box)]:[]):[];
      boxes.set(g.id,regions.length?regions:[g.bounds]);
    }
    return boxes.get(g.id)!;
  };
  const seen=new Set<Id>();
  scan:for(const id of focus??doc.order){
    const item=objectById(doc,id);
    if(!item)throw new CommandError("NOT_FOUND","Unknown review target: "+id);
    const g=scene.group(id);
    if(!g||editor.isHidden(id))continue;
    if(scanned>=5000){incomplete=true;break;}
    scanned++;seen.add(id);
    if(!contentShape(item))continue;
    inspectContent(item,g,zoom,minFontPx,emit);
    const {min,max}=g.bounds;
    for(const other of scene.query({min:{x:min.x-minGap,y:min.y-minGap},max:{x:max.x+minGap,y:max.y+minGap}})){
      if(seen.has(other.id)||!contentShape(doc.objects[other.id])||editor.isHidden(other.id))continue;
      let closest=Infinity;
      pair:for(const a of parts(g))for(const b of parts(other)){
        if(++comparisons>100000){incomplete=true;break scan;}
        closest=Math.min(closest,distance(a,b));
        if(closest<0)break pair;
      }
      if(closest>=minGap)continue;
      emit({code:closest<0?"OVERLAP":"TIGHT_GAP",ids:[id,other.id],bounds:[g.bounds,other.bounds],gap:round(closest),
        hint:"Check intentional layering. Preview a repair for the movable object only."});
    }
  }
  return {scanned,zoom,minGap,minFontPx,incomplete};
}

// Dense layouts often have many adjoining cells or captions. Never let early spacing hints
// displace later clipping errors. Keep at most one page per category, even at a large offset.
const priority:Finding["code"][]=["TEXT_OVERFLOW","OVERLAP","COMPACT_PREVIEW","SMALL_TEXT","TIGHT_GAP"];
export function auditCanvas(editor:EditorSession,scene:SceneProjection,options:ReviewOptions&{offset?:number}={}){
  const {limit=40,offset=0}=options,counts:Record<string,number>={};
  const pages=new Map<Finding["code"],Finding[]>(priority.map(code=>[code,[]]));
  const skip:Record<string,number>={};
  if(offset){
    const totals:Record<string,number>={};
    scanCanvas(editor,scene,options,({code})=>{totals[code]=(totals[code]??0)+1;});
    let left=offset;
    for(const code of priority){
      skip[code]=Math.min(left,totals[code]??0);
      left-=skip[code];
    }
  }
  const scan=scanCanvas(editor,scene,options,issue=>{
    const code=issue.code,page=pages.get(code)!;
    counts[code]=(counts[code]??0)+1;
    if(counts[code]>(skip[code]??0)&&page.length<limit)page.push(issue);
  });
  const total=Object.values(counts).reduce((a,b)=>a+b,0);
  const issues=priority.flatMap(code=>pages.get(code)!).slice(0,limit);
  return {...scan,counts,total,issues,truncated:total>issues.length,offset,nextOffset:offset+issues.length<total?offset+issues.length:null};
}

export function auditDocument(doc:BoardDocument,options:ReviewOptions&{offset?:number}){
  const editor=new EditorSession(doc,{offset:{x:0,y:0},zoom:1});
  return {boardId:doc.id,...auditCanvas(editor,new SceneProjection(doc),options)};
}

type Review=ReturnType<typeof auditCanvas>;
export function briefReview(review:Review){
  return {...review,issues:review.issues.map(({bounds,hint,...issue})=>issue)};
}
function repairSize(item:BoardObject,hits:Finding[],bounds:Rect){
  const fields:Record<string,unknown>={};
  const {max}=bounds;
  const end={...max};
  if(item.kind==="attachment"&&!item.rotation&&hits.some(f=>f.code==="COMPACT_PREVIEW")){
    const frame=fileFrame(item.name,1);
    fields.width=Math.max(frame.width,item.width);fields.height=Math.max(frame.height,item.height);
    end.x+=Number(fields.width)-item.width;end.y+=Number(fields.height)-item.height;
  }
  const height=hits.find(f=>f.requiredHeight)?.requiredHeight;
  if(height&&(item.kind==="text"||item.kind==="shape")&&!item.rotation){
    fields.height=height;end.y+=height-item.height;
  }
  return {fields,end};
}

/** Only suggest changes to explicitly named, independent objects. A new position must clear every content obstacle. */
export function proposeRepairs(editor:EditorSession,scene:SceneProjection,ids:readonly Id[],report:Review){
  const operations:({op:"update";id:string;fields:Record<string,unknown>}|{op:"fitTableRows";id:string})[]=[],skipped:{id:string;reason:string}[]=[];
  const gap=report.minGap,doc=editor.doc;
  const reserved=new Map<Id,Rect>();
  for(const id of ids){
    const item=objectById(doc,id);
    if(!item)throw new CommandError("NOT_FOUND","Unknown repair target: "+id);
    const group=scene.group(id);
    const skip=(reason:string)=>skipped.push({id,reason});
    if(!group||editor.isHidden(id)||editor.isLocked(id)){skip("LOCKED_OR_HIDDEN");continue;}
    if(flowGroupOf(doc,id)||incidentConnectorIds(doc,id).length){skip("GROUP_OR_BINDING");continue;}
    if(!contentShape(item)||!("at" in item||item.kind==="mindmap")){skip("UNSUPPORTED");continue;}
    if(report.incomplete){skip("INCOMPLETE_REVIEW");continue;}
    const hits=report.issues.filter(f=>f.ids.includes(id));
    if(!hits.length){skip(report.truncated?"REVIEW_LIMIT":"NO_FINDING");continue;}
    if(item.kind==="table"&&hits.some(f=>f.code==="TEXT_OVERFLOW")){
      operations.push({op:"fitTableRows",id});continue;
    }
    const {min}=group.bounds;
    const {fields,end}=repairSize(item,hits,group.bounds);
    const neighbors=(rect:Rect)=>{
      const close=(r:Rect)=>distance(rect,r)<gap;
      const area={min:{x:rect.min.x-gap,y:rect.min.y-gap},max:{x:rect.max.x+gap,y:rect.max.y+gap}};
      return [...scene.query(area).filter(g=>g.id!==id&&!reserved.has(g.id)&&contentShape(doc.objects[g.id])&&close(g.bounds))
        .map(g=>g.bounds),...[...reserved.values()].filter(close)];
    };
    const bounds={min,max:end},near=neighbors(bounds);
    if(near.length&&hits.some(f=>f.code==="OVERLAP"||f.code==="TIGHT_GAP"||f.requiredHeight||f.code==="COMPACT_PREVIEW")){
      const deltas=near.slice(0,12).flatMap(b=>[
        {x:0,y:Math.ceil(b.max.y+gap-min.y)},{x:Math.ceil(b.max.x+gap-min.x),y:0},
        {x:0,y:Math.floor(b.min.y-gap-end.y)},{x:Math.floor(b.min.x-gap-end.x),y:0}
      ]).sort((a,b)=>Math.hypot(a.x,a.y)-Math.hypot(b.x,b.y));
      const move=deltas.find(({x,y})=>!neighbors({min:{x:min.x+x,y:min.y+y},max:{x:end.x+x,y:end.y+y}}).length);
      if(!move){skip("NO_CLEAR_POSITION");continue;}
      const origin=item.kind==="mindmap"?item.origin:item.at;
      fields[item.kind==="mindmap"?"origin":"at"]={x:origin.x+move.x,y:origin.y+move.y};
      reserved.set(id,{min:{x:min.x+move.x,y:min.y+move.y},max:{x:end.x+move.x,y:end.y+move.y}});
    }else if(Object.keys(fields).length)reserved.set(id,bounds);
    if(Object.keys(fields).length)operations.push({op:"update",id,fields});
    else skip("MANUAL_REVIEW");
  }
  return {operations,skipped};
}
