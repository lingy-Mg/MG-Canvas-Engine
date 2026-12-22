import {boxBounds,worldToScreen,type Camera,type Rect} from "../../core/geometry.ts";
import {nodeButton,nodeRadius,type NodeBox,type NodeFeedback} from "../../session/node-handles.ts";
import {mergeBounds} from "../../scene/board.ts";
import type {canvasThemes,WorkspaceTheme} from "../../platform/theme.ts";
import {traceShape} from "./shape-outline.ts";

type Palette=typeof canvasThemes[WorkspaceTheme];
function localFrame(c:CanvasRenderingContext2D,box:NodeBox,camera:Camera){
  const {zoom:z}=camera,w=box.width*z,h=box.height*z;
  const center=worldToScreen({x:box.at.x+box.width/2,y:box.at.y+box.height/2},camera);
  c.translate(center.x,center.y);c.rotate(box.rotation);c.translate(-w/2,-h/2);
  return {w,h,r:nodeRadius(box,z)};
}

/** The main surface keeps just the actual outline, also during translation. */
export function paintNodeOutline(c:CanvasRenderingContext2D,box:NodeBox,camera:Camera,palette:Palette){
  c.save();
  const {w,h,r}=localFrame(c,box,camera);
  c.beginPath();traceShape(c,box.shape,w,h,r);
  c.lineJoin="round";c.lineWidth=1.5;c.strokeStyle=palette.accent;c.stroke();
  c.restore();
}

/** Changing hover state must not repaint the document or its cached pixels. */
export function paintNodeControls(c:CanvasRenderingContext2D,state:NodeFeedback,camera:Camera,palette:Palette):Rect{
  const {box,hot,turn,touch,resizing}=state;
  c.save();
  const {w,h,r}=localFrame(c,box,camera);
  c.setLineDash([]);c.lineJoin=c.lineCap="round";c.strokeStyle=palette.hover;
  const length=Math.min(7,w*.18,h*.18);
  for(const [key,x,y,sx,sy] of [["nw",0,0,1,1],["ne",w,0,-1,1],["se",w,h,-1,-1],["sw",0,h,1,-1]] as const){
    if(resizing&&key!==hot)continue;
    c.save();c.translate(x,y);c.scale(sx,sy);c.beginPath();
    if(r>=5){
      const angle=Math.min(.54,9/r);
      c.arc(r,r,r,Math.PI*1.25-angle,Math.PI*1.25+angle);
    }else{
      c.moveTo(0,length);c.arcTo(0,0,length,0,Math.min(r,length));c.lineTo(length,0);
    }
    c.lineWidth=Math.min(hot===key?5:3.5,Math.max(1.5,Math.min(w,h)/5));
    if(hot&&hot!==key)c.globalAlpha=.52;
    c.stroke();c.restore();
  }
  if(hot&&hot.length===1){
    const vertical=hot==="e"||hot==="w",x=hot==="e"?w:0,y=hot==="s"?h:0;
    const inset=Math.min(r,(vertical?h:w)*.42);
    c.beginPath();
    if(vertical){c.moveTo(x,inset);c.lineTo(x,h-inset);}
    else{c.moveTo(inset,y);c.lineTo(w-inset,y);}
    c.lineWidth=2.6;c.stroke();
  }
  c.restore();
  const bounds=boxBounds(box);
  const rect={min:worldToScreen(bounds.min,camera),max:worldToScreen(bounds.max,camera)};
  if(!turn)return rect;
  const knob=nodeButton(box,camera,"rotate",touch);
  c.save();c.translate(knob.x,knob.y);c.setLineDash([]);
  c.beginPath();c.arc(0,0,12,0,2*Math.PI);c.fillStyle=palette.handle;c.fill();
  c.lineWidth=1;c.strokeStyle=hot==="rotate"?palette.accent:palette.accentMuted;c.stroke();
  c.strokeStyle=palette.hover;c.lineWidth=1.7;c.lineCap=c.lineJoin="round";
  c.beginPath();c.arc(0,0,5.7,.44,Math.PI*2-.35);
  c.moveTo(5.5,-5.7);c.lineTo(5.5,-1.8);c.lineTo(1.7,-1.8);c.stroke();c.restore();
  return mergeBounds(rect,{min:knob,max:knob});
}
