import {worldToScreen} from "../../core/geometry.ts";
import type {Camera} from "../../core/geometry.ts";
import type {FlowDecor} from "../../features/flow-input.ts";
import {canvasStroke,canvasThemes,type WorkspaceTheme} from "../../platform/theme.ts";
import {DEFAULT_CONNECTOR_STROKE} from "../../core/document.ts";
import {paintConnector} from "./connector.ts";
import {connectorArrows} from "../../scene/connector-arrows.ts";

type Palette=typeof canvasThemes[WorkspaceTheme];
export function paintFlowDraft(c:CanvasRenderingContext2D,flow:FlowDecor,camera:Camera,r:number,palette:Palette){
  if(!flow.draft?.length)return;
  c.save();
  const screen=flow.suggestion||flow.arrow===undefined;
  const width=screen?2:flow.strokeWidth??DEFAULT_CONNECTOR_STROKE;
  const points=screen?flow.draft.map(p=>worldToScreen(p,camera)):flow.draft;
  if(screen)c.setTransform(r,0,0,r,0,0);
  else c.setTransform(r*camera.zoom,0,0,r*camera.zoom,r*camera.offset.x,r*camera.offset.y);
  c.strokeStyle=screen?palette.accent:flow.stroke??palette.accent;
  if(!screen&&palette===canvasThemes.dark)c.strokeStyle=canvasStroke(c.strokeStyle,"dark").connector;
  const arrows=flow.arrow&&connectorArrows(points,width,flow.arrow,flow.arrowhead);
  paintConnector(c,points,width,arrows,screen?"dashed":flow.linePattern);
  c.restore();
}
export function paintFlowMarkers(c:CanvasRenderingContext2D,flow:FlowDecor,camera:Camera,r:number,palette:Palette,w:number,h:number){
  if(flow?.markers.length){
    c.setTransform(r,0,0,r,0,0);c.setLineDash([]);c.lineWidth=1.6;
    for(const mark of flow.markers){
      const p=worldToScreen(mark.point,camera);
      if(p.x< -10||p.y< -10||p.x>w+10||p.y>h+10)continue;
      if(mark.kind==="input"&&mark.active){
        c.strokeStyle=palette.valid;c.beginPath();c.arc(p.x,p.y,8,0,2*Math.PI);c.stroke();continue;
      }
      if(mark.kind==="endpoint"){
        c.beginPath();c.arc(p.x,p.y,mark.active?7:5,0,2*Math.PI);
        c.strokeStyle=mark.active?palette.hover:palette.accent;
        c.lineWidth=mark.active?2.4:1.5;c.stroke();c.lineWidth=1.6;continue;
      }
      const solid=mark.active||mark.kind==="origin";
      if(mark.floating){
        c.fillStyle=palette.accentFill;c.beginPath();c.arc(p.x,p.y,solid?10:9,0,2*Math.PI);c.fill();
      }
      c.fillStyle=solid?palette.accent:palette.handle;c.strokeStyle=palette.accent;c.beginPath();
      if(mark.kind==="waypoint"){
        const size=mark.selected?10:8;c.rect(p.x-size/2,p.y-size/2,size,size);
      }
      else if(mark.kind==="input"){const d=solid?6:4.5;c.moveTo(p.x,p.y-d);c.lineTo(p.x+d,p.y);c.lineTo(p.x,p.y+d);c.lineTo(p.x-d,p.y);c.closePath();}
      else c.arc(p.x,p.y,solid?6:4.5,0,Math.PI*2);
      c.fill();c.stroke();
    }
  }
}
