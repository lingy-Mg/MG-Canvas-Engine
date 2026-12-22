import {drawingTheme} from "../renderers/drawing-theme.ts";
import {installedWriting,installWriting,type Hand,type Handwriting} from "../platform/handwriting.ts";

const pending=new Map<Hand,Promise<Handwriting|undefined>>();
/** Coalesce editor, settings and export requests. An unavailable font must
 * never prevent a document from opening with system fallbacks. */
export function prepareWriting(token?:string){
  const hand=drawingTheme(token).pen?.handwriting;
  if(!hand||typeof FontFace==="undefined")return;
  let job=pending.get(hand);
  if(!job){
    job=import("../platform/handwriting-data.ts").then(async({default:data})=>{
      if(!data)return;
      await installWriting({hand,latin:data[hand],chinese:data.chinese,license:data.license});
      return installedWriting(hand);
    }).catch(()=>{pending.delete(hand);return undefined;});
    pending.set(hand,job);
  }
  return job;
}
