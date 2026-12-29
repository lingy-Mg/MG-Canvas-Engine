import {canvasThemes,type WorkspaceTheme} from "../../platform/theme.ts";
import {nodeFont} from "../../platform/text-metrics.ts";
import {graphemePrefix} from "../../features/text-layout.ts";
import { boxBounds,worldToScreen } from "../../core/geometry.ts";
import type { Box,Camera, Point, Rect } from "../../core/geometry.ts";
import {paintNodeOutline} from "./node-selection.ts";
import {isNodeBox} from "../../session/node-handles.ts";
import { mergeBounds } from "../../scene/board.ts";
import { TEXT_EDGES,textWidthGrip } from "../../session/text-width.ts";
import { cornerPoint,rotationHandle,sideGrips } from "../../session/resize.ts";
import type { MindDecor } from "../../features/mindmap-input.ts";
import type {Scene,MarqueeRule} from "../../scene/board.ts";

type Selection={
  c:CanvasRenderingContext2D;camera:Camera;r:number;w:number;h:number;theme:WorkspaceTheme;
  scene:Scene;selected:readonly string[];marquee?:Rect & {directional?:boolean;rule?:MarqueeRule};
  mind?:MindDecor;resize?:Box & {kind?:string;outline?:Box};textOutline?:Box;
  reuse?:{calendarCell?:Box;selectionCamera?:Camera;objects?:OffscreenCanvas;outlineGroup?:(id:string)=>string|undefined};
};

function drawTextWidthGrips(c:CanvasRenderingContext2D,box:Box,camera:Camera,view:{width:number;height:number},accent:string,fill:string){
  const dy=4*Math.cos(box.rotation),dx=-4*Math.sin(box.rotation);
  c.save();c.lineCap="round";
  for(const edge of TEXT_EDGES){
    const {base,center,extension}=textWidthGrip(box,camera,edge,view);
    if(extension){
      c.strokeStyle=accent;c.lineWidth=1.45;c.beginPath();
      c.moveTo(base.x,base.y);c.lineTo(center.x,center.y);c.stroke();
    }
    c.beginPath();c.moveTo(center.x-dx,center.y-dy);c.lineTo(center.x+dx,center.y+dy);
    c.strokeStyle=accent;c.lineWidth=7;c.stroke();
    c.strokeStyle=fill;c.lineWidth=4;c.stroke();
  }
  c.restore();
}

function drawBranchDrop({c,camera,theme,w,h,mind}:Selection){
  const preview=mind?.drop;
  if(!preview||preview.unchanged)return;
  const {box,drop,axis,valid,reverse,slot}=preview,palette=canvasThemes[theme];
  const color=valid?palette.valid:palette.invalid,z=camera.zoom;
  const a=worldToScreen(box.at,camera),width=box.width*z,height=box.height*z;
  const before=(drop.place==="before")!==!!reverse;
  c.save();c.translate(a.x+width/2,a.y+height/2);c.rotate(box.rotation);
  c.lineCap="round";c.lineJoin="round";c.strokeStyle=color;c.fillStyle=color;
  if(drop.place==="child"){
    c.beginPath();c.roundRect(-width/2-4,-height/2-4,width+8,height+8,Math.min(12,height/2+4));
    c.globalAlpha=.12;c.lineWidth=8;c.stroke();c.fill();
    c.globalAlpha=1;c.lineWidth=2.25;
    if(slot)c.setLineDash([6,4]);
    c.stroke();
  }else{
    const vertical=axis==="x",length=(vertical?height:width)/2+5;
    if(vertical)c.rotate(-Math.PI/2);
    c.translate(0,(before?-1:1)*((vertical?width:height)/2+5));
    c.beginPath();c.moveTo(-length,0);c.lineTo(length,0);
    c.strokeStyle=palette.bg;c.lineWidth=6;c.stroke();
    c.strokeStyle=color;c.lineWidth=3;c.stroke();
    for(const x of [-length,length]){
      c.beginPath();c.arc(x,0,4,0,Math.PI*2);c.fill();
    }
  }
  c.restore();
  const drag=mind.drag;
  if(!drag||slot)return;
  // The receiving node covers the floating title. Keep a compact label near the pointer.
  const {roots,map}=drag.source,caption=map.topics[roots[0]].text.trim().split(/\r?\n/,1)[0];
  const title=graphemePrefix(caption,16),label=title+(title===caption?"":"…")+(roots.length>1?"  +"+(roots.length-1):"");
  const focus=mind.dropFocus??1;
  c.save();c.globalAlpha=.5+.5*focus;c.font=nodeFont(13,600);c.textBaseline="middle";c.textAlign="left";
  const span=Math.min(188,c.measureText(label).width)+36;
  const x=Math.max(5,Math.min(w-span-5,drag.screen.x-span/2)),y=drag.screen.y;
  const gap=54+6*focus;
  c.translate(x,y>85?y-gap:Math.min(h-19,y+gap));
  c.beginPath();c.roundRect(0,-14,span,28,14);
  c.fillStyle=color;c.shadowColor="rgba(0,0,0,.18)";c.shadowBlur=8;c.shadowOffsetY=2;c.fill();
  c.shadowColor="transparent";c.fillStyle=c.strokeStyle=palette.handle;
  c.lineCap="round";c.lineJoin="round";c.lineWidth=1.8;c.beginPath();
  if(!valid){
    c.moveTo(11,-4);c.lineTo(19,4);c.moveTo(11,4);c.lineTo(19,-4);
  }else if(drop.place==="child"){
    c.moveTo(10,-5);c.lineTo(10,2);c.lineTo(20,2);c.moveTo(17,-1);c.lineTo(20,2);c.lineTo(17,5);
  }else{
    for(const dy of [-4,0,4]){c.moveTo(10,dy);c.lineTo(20,dy);}
  }
  c.stroke();if(label)c.fillText(label,26,.5,188);c.restore();
}

export class SelectionPainter{
  private readonly dragOutlines=new WeakMap<Scene,{zoom:number;path:Path2D;bounds:Rect;origin:Point}>();
  private dragOutline(scene:Scene,zoom:number){
    const old=this.dragOutlines.get(scene);
    if(old?.zoom===zoom)return old;
    // The array of committed groups is immutable for a rigid drag. Build one
    // path in CSS units and move it with the content on subsequent frames.
    const path=new Path2D(),origin=scene[0].bounds.min;
    let bounds=scene[0].bounds;
    for(const group of scene){
      const {min,max}=group.bounds;
      path.rect((min.x-origin.x)*zoom-4,(min.y-origin.y)*zoom-4,(max.x-min.x)*zoom+8,(max.y-min.y)*zoom+8);
      bounds=mergeBounds(bounds,group.bounds);
    }
    const value={zoom,path,bounds,origin};
    this.dragOutlines.set(scene,value);
    return value;
  }
  private batchOutline({reuse,resize,marquee,selected,scene,camera}:Selection){
    return (reuse?.selectionCamera||reuse?.objects)&&!resize&&!marquee&&!reuse.outlineGroup&&selected.length>1&&
      selected.length===scene.length&&typeof Path2D!=="undefined"?this.dragOutline(scene,camera.zoom):undefined;
  }
  private outlines(options:Selection,multiple:boolean){
    const {c,camera,theme,selected,reuse,marquee,mind,scene,resize}=options;
    const palette=canvasThemes[theme];
    const selectionCamera=reuse?.selectionCamera??camera;
    const batch=this.batchOutline(options);
    const ids=resize||batch?undefined:new Set(selected);
    let bounds=batch?.bounds;
    if(batch){
      const origin=worldToScreen(batch.origin,selectionCamera);
      c.save();c.translate(origin.x,origin.y);
      c.strokeStyle=palette.accentMuted;c.stroke(batch.path);c.restore();
    }
    const units=reuse?.outlineGroup&&ids?.size?new Map<string,Rect>():undefined;
    const outline=(rect:Rect)=>{
      const a=worldToScreen(rect.min,selectionCamera),b=worldToScreen(rect.max,selectionCamera);
      c.strokeStyle=multiple?palette.accentMuted:palette.accent;
      c.strokeRect(a.x-4,a.y-4,b.x-a.x+8,b.y-a.y+8);
    };
    let grouped=0;
    if(ids?.size)for(const group of scene){
      if(!ids.has(group.id))continue;
      if(multiple&&!marquee)bounds=mergeBounds(bounds,group.bounds);
      const owner=reuse?.outlineGroup?.(group.id);
      if(owner&&units){
        grouped++;
        units.set(owner,mergeBounds(units.get(owner),group.bounds));
      }else outline(group.bounds);
    }
    // One frame for a group, even while dragging or locked. In a mixed
    // selection give each group one outline alongside ungrouped objects.
    if(units&&(marquee||units.size>1||grouped!==selected.length||mind?.range?.length)){
      for(const rect of units.values())outline(rect);
    }
    if(multiple&&!marquee){
      for(const topic of mind?.range??[])bounds=mergeBounds(bounds,boxBounds(topic));
    }
    return bounds;
  }
  private drawSelection(options:Selection){
    const {c,camera,r,theme,selected,marquee,mind,reuse}=options;
    const z=camera.zoom,palette=canvasThemes[theme];
    let selectionFrame:Rect|undefined;
    const multiple=selected.length+(mind?.range?.length??0)>1;
    if(selected.length||marquee||multiple){
      c.setTransform(r,0,0,r,0,0);c.setLineDash([]);c.lineWidth=1.25;
      const selectionCamera=reuse?.selectionCamera??camera;
      if(reuse?.calendarCell){
        const cell=reuse.calendarCell,origin=worldToScreen(cell.at,selectionCamera);
        c.save();c.translate(origin.x,origin.y);c.rotate(cell.rotation);
        c.strokeStyle=palette.accent;c.lineWidth=2;
        c.strokeRect(1,1,Math.max(0,cell.width*z-2),Math.max(0,cell.height*z-2));
        c.restore();
      }
      const bounds=this.outlines(options,multiple);
      if(bounds){
        const a=worldToScreen(bounds.min,selectionCamera),b=worldToScreen(bounds.max,selectionCamera);
        selectionFrame={min:{x:a.x-7,y:a.y-7},max:{x:b.x+7,y:b.y+7}};
        c.strokeStyle=palette.accent;c.setLineDash([4,3]);
        c.strokeRect(selectionFrame.min.x,selectionFrame.min.y,b.x-a.x+14,b.y-a.y+14);c.setLineDash([]);
      }
      if(marquee){
        const a=marquee.min,b=marquee.max;
        c.fillStyle=palette.accentFill;c.strokeStyle=palette.accent;
        if(marquee.directional){
          const crossing=marquee.rule==="intersect",dark=theme==="dark";
          c.strokeStyle=crossing?(dark?"#4ade80":"#15803d"):(dark?"#60a5fa":"#2563eb");
          c.fillStyle=crossing?"rgba(34,197,94,.13)":"rgba(59,130,246,.13)";
          if(crossing)c.setLineDash([6,4]);
        }
        c.fillRect(a.x,a.y,b.x-a.x,b.y-a.y);c.strokeRect(a.x,a.y,b.x-a.x,b.y-a.y);
        c.setLineDash([]);
      }
    }
    return selectionFrame;
  }
  private drawTopics(options:Selection){
    const {c,camera,r,theme,mind}=options;
    const z=camera.zoom,palette=canvasThemes[theme];
    if(mind?.selected||mind?.drop||mind?.range?.length){
      c.setTransform(r,0,0,r,0,0);c.setLineDash([]);c.lineWidth=1.6;
      const outline=(box:MindDecor["selected"],color:string)=>{if(!box)return;const a=worldToScreen(box.at,camera);
        c.strokeStyle=color;
        if(!box.rotation){c.strokeRect(a.x-3,a.y-3,box.width*z+6,box.height*z+6);return;}
        c.save();c.translate(a.x+box.width*z/2,a.y+box.height*z/2);c.rotate(box.rotation);
        c.strokeRect(-box.width*z/2-3,-box.height*z/2-3,box.width*z+6,box.height*z+6);c.restore();};
      outline(mind.selected,palette.accent);
      if(mind.range?.length){
        c.lineWidth=4.5;
        for(const box of mind.range)outline(box,palette.bg);
        c.lineWidth=2.25;
        for(const box of mind.range)outline(box,palette.accent);
        c.lineWidth=1.6;
      }
      if(mind.drop)drawBranchDrop(options);
    }
  }
  draw(options:Selection){
    let selectionFrame=this.drawSelection(options);
    this.drawTopics(options);
    const {c,camera,r,w,h,theme,resize,textOutline}=options,palette=canvasThemes[theme];
    if(resize&&isNodeBox(resize)){
      c.setTransform(r,0,0,r,0,0);c.setLineDash([]);
      paintNodeOutline(c,resize,camera,palette);
    }else if(resize){
      if(resize.kind==="group"){
        const bounds=boxBounds(resize);
        selectionFrame={min:worldToScreen(bounds.min,camera),max:worldToScreen(bounds.max,camera)};
      }
      c.setTransform(r,0,0,r,0,0);c.setLineDash([]);c.lineWidth=1.45;c.strokeStyle=palette.accent;
      // Fitted legacy text may paint beyond its stored wrap box. Its width grips still edit the stored width.
      const corners=["nw","ne","se","sw"] as const;
      const outline=textOutline??resize.outline??resize;
      const contour=corners.map(corner=>worldToScreen(cornerPoint(outline,corner),camera));
      c.beginPath();c.moveTo(contour[0].x,contour[0].y);
      for(const p of contour.slice(1))c.lineTo(p.x,p.y);
      c.closePath();c.stroke();
      if(resize.kind==="text")drawTextWidthGrips(c,resize,camera,{width:w,height:h},palette.accent,palette.handle);
      else{
        c.fillStyle=palette.handle;
        for(const corner of corners){const p=worldToScreen(cornerPoint(resize,corner),camera);c.fillRect(p.x-4.5,p.y-4.5,9,9);c.strokeRect(p.x-4.5,p.y-4.5,9,9);}
        if(resize.kind!=="table"&&resize.kind!=="calendar"&&resize.kind!=="timer"&&resize.kind!=="gantt"&&resize.kind!=="section"&&resize.kind!=="attachment"){
          const {base,knob}=rotationHandle(resize,camera);
          c.beginPath();c.moveTo(base.x,base.y);c.lineTo(knob.x,knob.y);c.stroke();
          c.beginPath();c.arc(knob.x,knob.y,5.5,0,2*Math.PI);c.fill();c.stroke();
        }
      }
      c.save();c.lineCap="round";
      for(const {center,horizontal} of sideGrips(resize,camera)){
        const angle=resize.rotation+(horizontal?Math.PI/2:0),dx=5*Math.cos(angle),dy=5*Math.sin(angle);
        c.beginPath();c.moveTo(center.x-dx,center.y-dy);c.lineTo(center.x+dx,center.y+dy);
        c.strokeStyle=palette.accent;c.lineWidth=7;c.stroke();
        c.strokeStyle=palette.handle;c.lineWidth=4;c.stroke();
      }
      c.restore();
    }
    return selectionFrame;
  }
}
