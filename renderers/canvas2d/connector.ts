import type {Connector} from "../../core/document.ts";
import type {Point} from "../../core/geometry.ts";
import type {ConnectorArrows} from "../../scene/connector-arrows.ts";

// Leave enough space between round caps even on heavy shape and path strokes.
export function outlineDash(width:number){
  const scale=Math.max(1,width/2);
  return [6*scale,5*scale];
}

// Fit complete repeats between two painted ends so an arrowhead never sits in a gap.
export function dashLengths(points:readonly Point[],width:number,pattern:Connector["linePattern"]){
  if(!pattern||pattern==="solid")return;
  let length=0;
  for(let i=1;i<points.length;i++)length+=Math.hypot(points[i].x-points[i-1].x,points[i].y-points[i-1].y);
  const units=pattern==="dotted"?[.01,2.6]:pattern==="dashed"?[3.6,2.4]:[4,2.3,.01,2.3];
  const period=units.reduce((a,b)=>a+b,0);
  const count=Math.round((length/Math.max(1,width)-units[0])/period);
  if(count<1)return;
  const scale=length/(count*period+units[0]);
  return units.map(n=>n*scale);
}

export function paintConnector(c:CanvasRenderingContext2D,points:readonly Point[],width:number,
  arrows:ConnectorArrows|undefined,pattern:Connector["linePattern"],route?:Path2D,heads?:Path2D){
  const shaft=arrows?.shaft??points;
  if(shaft.length<2)return;
  const dash=dashLengths(shaft,width,pattern);
  c.lineWidth=width;c.lineJoin="round";c.lineCap=arrows&&!dash?"butt":"round";
  if(dash)c.setLineDash(dash);
  if(route)c.stroke(route);
  else{
    c.beginPath();c.moveTo(shaft[0].x,shaft[0].y);
    for(let i=1;i<shaft.length;i++)c.lineTo(shaft[i].x,shaft[i].y);
    c.stroke();
  }
  if(dash)c.setLineDash([]);
  if(!arrows)return;
  c.fillStyle=c.strokeStyle;
  if(heads){c.fill(heads);return;}
  for(const head of arrows.heads){
    c.beginPath();c.moveTo(head[0].x,head[0].y);
    for(let i=1;i<head.length;i++)c.lineTo(head[i].x,head[i].y);
    c.closePath();c.fill();
  }
}
