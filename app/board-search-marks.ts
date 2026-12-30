import type {BoardDocument} from "../core/document.ts";
import {boxBounds,screenToWorld,worldToLocal,worldToScreen,type Camera,type Rect} from "../core/geometry.ts";
import type {SearchHit} from "../features/board-search.ts";
import {tableGrid} from "../features/table-geometry.ts";
import type {BoardSearchTarget} from "./board-search-target.ts";
import type {SearchArea} from "./board-search-camera.ts";
import type {SearchPosition} from "./react/BoardSearch.tsx";

type Target=(hit:SearchHit)=>BoardSearchTarget|undefined;
type Visible=(bounds?:Rect)=>Iterable<{id:string}>;

/** Keep feedback outside the drawing, its bitmap caches and all exports. */
export function searchMarks(layer:HTMLCanvasElement){
  const ctx=layer.getContext("2d")!;
  const pin=document.createElement("div");
  pin.id="board-search-position";pin.setAttribute("aria-hidden","true");
  const number=document.createElement("strong"),label=document.createElement("span"),snippet=document.createElement("span");
  pin.append(number,label,snippet);
  let position:SearchPosition|undefined;
  const byId=new Map<string,SearchHit[]>();
  const collapsed=new Map<string,Map<string,number>>();
  let last:readonly SearchHit[]=[],indexed=0;
  let painted:{camera:Camera;hit?:SearchHit;length:number;width:number;height:number;ratio:number}|undefined;
  function replace(hits:readonly SearchHit[],next?:SearchPosition){
    position=next;
    if(!position)pin.remove();
    // Progressive batches append. A change of filter can also leave the first hit intact.
    if(hits!==last){indexed=0;byId.clear();collapsed.clear();}
    for(let i=indexed;i<hits.length;i++){
      const hit=hits[i],list=byId.get(hit.id);
      if(list)list.push(hit);else byId.set(hit.id,[hit]);
      if(hit.foldedBy){
        const counts=collapsed.get(hit.id)??new Map<string,number>();
        counts.set(hit.foldedBy,(counts.get(hit.foldedBy)??0)+1);collapsed.set(hit.id,counts);
      }
    }
    last=hits;indexed=hits.length;painted=undefined;
  }
  function draw(camera:Camera,hit:SearchHit|undefined,width:number,height:number,target:Target,visible:Visible,doc:BoardDocument,room?:SearchArea){
    const ratio=Math.min(2,window.devicePixelRatio||1);
    if(painted?.camera===camera&&painted.hit===hit&&painted.length===last.length&&painted.width===width&&
      painted.height===height&&painted.ratio===ratio)return;
    painted={camera,hit,length:last.length,width,height,ratio};
    if(layer.width!==Math.round(width*ratio))layer.width=Math.round(width*ratio);
    if(layer.height!==Math.round(height*ratio))layer.height=Math.round(height*ratio);
    ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,width,height);
    if(!last.length&&!hit)return;
    pin.hidden=true;
    const forced=window.matchMedia("(forced-colors: active)").matches;
    const dark=document.documentElement.dataset.workspaceTheme==="dark";
    const focus=forced?"Highlight":dark?"#ff914d":"#a74205",light=forced?"Canvas":dark?"#30251d":"white",soft=forced?"Highlight":"#d48d2f";
    const folded=new Map<string,{r:Rect;count:number}>();
    let budget=220;
    function screen(rect:Rect){
      const a=worldToScreen(rect.min,camera),b=worldToScreen(rect.max,camera);
      if(a.x>width||a.y>height||b.x<0||b.y<0)return;
      return {x:a.x,y:a.y,w:Math.max(2,b.x-a.x),h:Math.max(2,b.y-a.y)};
    }
    function markCurrent(entry:SearchHit,part:BoardSearchTarget,r:ScreenBox){
      const {x,y,w,h}=r,owner=part.owner;
      const parent=owner&&screen(boxBounds(owner));
      // One solid perimeter belongs to the object, regardless of how many
      // paragraphs, rows or labels matched inside it.
      if(owner&&parent){
        const ow=owner.width*camera.zoom,oh=owner.height*camera.zoom;
        ctx.save();ctx.translate(parent.x+parent.w/2,parent.y+parent.h/2);ctx.rotate(owner.rotation);
        ctx.beginPath();ctx.roundRect(-ow/2-5,-oh/2-5,ow+10,oh+10,Math.min(11,ow/4,oh/4));
        ctx.strokeStyle="rgba(255,138,69,.18)";ctx.lineWidth=9;ctx.stroke();
        ctx.strokeStyle=light;ctx.lineWidth=5;ctx.stroke();
        ctx.strokeStyle=forced?focus:dark?"#ff9e66":"#ee600b";ctx.lineWidth=2.25;ctx.stroke();ctx.restore();
      }
      if(position&&room)placePin(entry,part,r,parent??r,position,room,camera,visible);
      const inset=entry.kind==="cell"||entry.kind==="gantt"||entry.kind==="calendar";
      if(inset||!owner||!part.highlights.length&&parent&&(parent.w>w+10||parent.h>h+10)){
        const width=part.outline?part.outline.width*camera.zoom:w,height=part.outline?part.outline.height*camera.zoom:h;
        const gap=inset&&Math.min(width,height)>10?-2:4;
        ctx.save();ctx.translate(x+w/2,y+h/2);ctx.rotate(part.outline?.rotation??0);
        ctx.beginPath();ctx.roundRect(-width/2-gap,-height/2-gap,width+gap*2,height+gap*2,Math.min(7,width/5,height/5));
        ctx.strokeStyle="rgba(255,138,69,.23)";ctx.lineWidth=9;ctx.stroke();
        ctx.strokeStyle=light;ctx.lineWidth=5;ctx.stroke();
        ctx.strokeStyle=focus;ctx.lineWidth=2;ctx.setLineDash([6,4]);ctx.stroke();ctx.restore();
      }
    }
    function markHighlights(highlights:readonly Rect[],current:boolean){
      for(const rect of highlights){
        const m=screen(rect);if(!m)continue;
        ctx.fillStyle=current?"rgba(255,163,25,.32)":last.length>8?"rgba(255,195,80,.16)":"rgba(255,185,62,.23)";
        if(current){
          ctx.beginPath();ctx.roundRect(m.x-1,m.y-1,m.w+2,m.h+2,3);ctx.fill();
          ctx.strokeStyle=forced?focus:"#fa8126";ctx.lineWidth=1.25;ctx.stroke();
        }else ctx.fillRect(m.x,m.y,m.w,m.h);
        if(current||forced){
          ctx.fillStyle=focus;ctx.fillRect(m.x,m.y+m.h-1,Math.max(4,m.w),2);
        }
      }
    }
    function mark(entry:SearchHit,current:boolean){
      const part=target(entry);
      if(!part)return;
      if(!current&&part.foldedBy){
        const key=JSON.stringify([entry.id,part.foldedBy]);
        const total=collapsed.get(entry.id)?.get(part.foldedBy);
        if(screen(part.bounds)){
          if(total)folded.set(key,{r:part.bounds,count:total});
          else{
            const badge=folded.get(key);
            if(badge)badge.count++;else folded.set(key,{r:part.bounds,count:1});
          }
        }
        return part.foldedBy;
      }
      const r=screen(part.bounds);if(!r)return;
      if(current)markCurrent(entry,part,r);
      if(part.highlights.length)markHighlights(part.highlights,current);
      else if(!current&&!hit&&last.length<=6){
        ctx.strokeStyle=soft;ctx.lineWidth=1.25;ctx.strokeRect(r.x,r.y,r.w,r.h);
      }
    }
    // Limit layout work even if the entire board or a single enormous table is visible.
    function group(entries:SearchHit[]){
      const item=doc.objects[entries[0].id];
      const seen=new Set<string>();
      const table=item.kind==="table"&&entries.length>220?item:undefined;
      const grid=table&&tableGrid(table);
      const corners=table&&[{x:0,y:0},{x:width,y:0},{x:0,y:height},{x:width,y:height}]
        .map(p=>worldToLocal(screenToWorld(p,camera),table));
      const xs=corners?.map(p=>p.x)??[],ys=corners?.map(p=>p.y)??[];
      const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
      for(const entry of entries){
        if(entry===hit||entry.foldedBy&&seen.has(entry.foldedBy))continue;
        if(grid&&entry.row!==undefined&&entry.col!==undefined){
          if(grid.rowEdges[entry.row]>bottom)break;
          if(grid.rowEdges[entry.row+1]<top||grid.columnEdges[entry.col]>right||grid.columnEdges[entry.col+1]<left)continue;
        }
        if(--budget<0)break;
        const ancestor=mark(entry,false);
        if(ancestor&&entry.foldedBy===ancestor)seen.add(ancestor);
      }
    }
    if(byId.size>220){
      for(const item of visible()){
        const entries=byId.get(item.id);if(entries)group(entries);
        if(budget<0)break;
      }
    }else for(const entries of byId.values()){group(entries);if(budget<0)break;}
    for(const {r,count} of folded.values()){
      const b=screen(r)!;
      ctx.font="600 12px system-ui";ctx.textAlign="center";ctx.textBaseline="middle";
      const label=String(count),w=ctx.measureText(label).width+13;
      const x=Math.min(width-w-2,Math.max(2,b.x+b.w-5)),y=Math.max(2,b.y-14);
      ctx.beginPath();ctx.roundRect(x,y,w,19,9);ctx.fillStyle=focus;ctx.fill();
      ctx.fillStyle=light;ctx.fillText(label,x+w/2,y+9.5);
    }
    if(hit)mark(hit,true);
  }
  type ScreenBox={x:number;y:number;w:number;h:number};
  function placePin(hit:SearchHit,part:BoardSearchTarget,r:ScreenBox,owner:ScreenBox,pos:SearchPosition,room:SearchArea,
    camera:Camera,visible:Visible){
    const {left,top,right,bottom}=room;
    if(r.x>right||r.y>bottom||r.x+r.w<left||r.y+r.h<top||right-left<112)return;
    if(!pin.isConnected)layer.after(pin);
    number.textContent=pos.progress;label.textContent=pos.location;
    // A note, clipped label or task date may not be painted on the canvas.
    // In that case keep the original matching text next to the owner.
    snippet.replaceChildren();
    const span=hit.spans[0];
    if(!part.highlights.length&&span){
      const match=document.createElement("mark");
      match.textContent=hit.text.slice(span.start,span.end);
      snippet.append(hit.text.slice(Math.max(0,span.start-7),span.start),match,hit.text.slice(span.end,span.end+10));
    }
    pin.style.maxWidth=Math.min(344,right-left-8)+"px";pin.hidden=false;
    const w=pin.offsetWidth,h=pin.offsetHeight;
    const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(v,max));
    // Prefer open space above or below the owner. For very large tables use
    // the viewport edge, never an adjacent row at the cursor.
    const large=owner.w>right-left||owner.h>bottom-top;
    const x=clamp((large?r:owner).x-5,left+4,right-w-4);
    let y=owner.y-h-10;
    if(y<top+2)y=owner.y+owner.h+10;
    if(y+h>bottom-2)y=r.y-top<bottom-r.y-r.h?top+3:bottom-h-3;
    if(y+h>r.y&&y<r.y+r.h&&x+w>r.x&&x<r.x+r.w){
      if(bottom-top<h+r.h+8){pin.hidden=true;return;}
      y=r.y-top>bottom-r.y-r.h?top+2:bottom-h-2;
    }
    // A caption or column headers may be separate shapes just above the table.
    // Try nearby open space first, keeping the label aligned to the same object.
    const free=(at:number)=>{
      if(at<top+2||at+h>bottom-2||at<r.y+r.h&&at+h>r.y)return false;
      const min=screenToWorld({x:x-3,y:at-3},camera),max=screenToWorld({x:x+w+3,y:at+h+3},camera);
      for(const other of visible({min,max}))if(other.id!==hit.id)return false;
      return true;
    };
    const above=owner.y-h-10,below=owner.y+owner.h+10;
    if(!free(y))y=[above-h-5,below,above-2*(h+5),below+h+5,above-3*(h+5),top+10,bottom-h-10].find(free)??y;
    pin.style.transform="translate("+Math.round(x)+"px,"+Math.round(y)+"px)";
  }
  return {replace,draw,refresh:()=>{painted=undefined;},dispose:()=>pin.remove()};
}
