import {objectById,type Id} from "../core/document.ts";
import {filePreview,previewFormat} from "../features/file-preview.ts";
import {CommandError,reject} from "../features/board-commands.ts";
import type {AssetVault} from "../features/image-assets.ts";
import type {EditorSession} from "../session/editor.ts";
import type {CanvasAnimations} from "./canvas-animations.ts";
import type {FilePreviews} from "./file-previews.ts";

export type CanvasDisplay={canvas:HTMLCanvasElement;transitioning?:()=>boolean;animations:Pick<CanvasAnimations,"status">;files:Pick<FilePreviews,"status">;
  theme?:()=>"light"|"dark";
  controls?:(target:HTMLCanvasElement,left:number,top:number,scale:number)=>void};
export function mediaSummary(editor:EditorSession,vault:AssetVault,display?:CanvasDisplay,ids?:readonly Id[],offset=0,limit=40){
  const entries:Record<string,unknown>[]=[];
  let skipped=0;
  for(const id of ids??editor.doc.order){
    const item=objectById(editor.doc,id);
    if(!item)reject("NOT_FOUND","Unknown media object: "+id);
    if(item.kind!=="attachment"&&item.kind!=="image"&&!(item.kind==="shape"&&item.assetId))continue;
    if(skipped++<offset)continue;
    if(entries.length===limit)return {entries,offset,nextOffset:offset+limit};
    const assetId=item.assetId!,base={id,assetId,kind:item.kind,hidden:editor.isHidden(id)};
    if(item.kind==="attachment"){
      const format=previewFormat(item.name)??null,eligible=!!filePreview(item);
      const status=!format?{state:"unsupported"}:!eligible?{state:"compact"}:base.hidden?{state:"hidden"}:
        display?.files.status(id,assetId,item.name)??{state:"unknown"};
      entries.push({...base,...item.reference&&{reference:item.reference.kind},name:item.name,previewFormat:format,previewFrame:eligible,...status});
    }else{
      const animated=vault.isAnimated(assetId);
      const status=base.hidden?{state:"hidden"}:!animated?{state:"static"}:display?.animations.status(id,assetId)??{state:"unknown"};
      entries.push({...base,animated,...status});
    }
  }
  return {entries,offset,nextOffset:null};
}

/** Sample the workbench surface, never the desktop or any other WebView. */
export async function captureCanvas({canvas,transitioning,controls}:CanvasDisplay,args:Record<string,unknown>,check:()=>void){
  if(document.hidden||!canvas.isConnected)reject("BUSY","Show the canvas before taking a snapshot");
  // Wait for object and camera transitions, independently of continuous GIF playback.
  await new Promise<void>((resolve,fail)=>{
    function painted(){
      if(transitioning?.()){handle=requestAnimationFrame(painted);return;}
      clearTimeout(timer);resolve();
    }
    let handle=requestAnimationFrame(()=>{handle=requestAnimationFrame(painted);});
    const timer=setTimeout(()=>{
      cancelAnimationFrame(handle);
      fail(new CommandError("BUSY","Canvas has not painted. Show the workbench and retry."));
    },1500);
  });
  check();
  const {clientWidth:w,clientHeight:h}=canvas;
  if(!w||!h||!canvas.width||!canvas.height||document.hidden||!canvas.isConnected)reject("BUSY","Canvas is not ready");
  const region=(args.region as {x:number;y:number;width:number;height:number}|undefined)??{x:0,y:0,width:w,height:h};
  if(region.x+region.width>w||region.y+region.height>h)reject("INVALID","Keep the region within the current CSS canvas");
  const sx=canvas.width/w,sy=canvas.height/h,sw=region.width*sx,sh=region.height*sy;
  const scale=Math.min(1,Number(args.maxEdge??1280)/Math.max(sw,sh));
  const target=document.createElement("canvas");
  target.width=Math.max(1,Math.round(sw*scale));target.height=Math.max(1,Math.round(sh*scale));
  const ctx=target.getContext("2d");
  if(!ctx)reject("BUSY","Unable to allocate a canvas snapshot");
  ctx.drawImage(canvas,region.x*sx,region.y*sy,sw,sh,0,0,target.width,target.height);
  controls?.(target,region.x,region.y,target.width/region.width);
  const base64=target.toDataURL("image/png").split(",")[1];
  if(!base64)reject("BUSY","No canvas pixels are available");
  return {mimeType:"image/png",width:target.width,height:target.height,region,base64};
}
