import {drawingTheme} from "../renderers/drawing-theme.ts";
import {installedWriting,installWriting,type Hand,type Handwriting} from "../platform/handwriting.ts";

const pending=new Map<Hand,Promise<Handwriting|undefined>>();
// Settings tiles observe the active font. Simply opening the panel must
// not import or decode the Chinese fonts for every available style.
const listeners=new Map<Hand,Set<()=>void>>();
export function onWritingReady(token:string,paint:()=>void){
  const hand=drawingTheme(token).pen?.handwriting;
  if(!hand||installedWriting(hand))return;
  let group=listeners.get(hand);
  if(!group)listeners.set(hand,group=new Set());
  group.add(paint);
  return ()=>{group.delete(paint);};
}
/** Coalesce editor, settings and export requests. An unavailable font must
 * never prevent a document from opening with system fallbacks. */
export function prepareWriting(token?:string){
  const hand=drawingTheme(token).pen?.handwriting;
  if(!hand||typeof FontFace==="undefined")return;
  let job=pending.get(hand);
  if(!job){
    const source=hand==="fineline"?import("../platform/fineline-data.ts"):
      hand==="manuscript"?import("../platform/manuscript-data.ts"):import("../platform/handwriting-data.ts");
    job=source.then(async({default:data})=>{
      if(!data)return;
      await installWriting({hand,latin:hand==="journal"?data.journal!:data.draft,chinese:data.chinese,script:data.script,license:data.license});
      return installedWriting(hand);
    }).catch(()=>{pending.delete(hand);return undefined;});
    pending.set(hand,job);
    job.then(font=>{
      if(!font)return;
      const group=listeners.get(hand);
      listeners.delete(hand);
      group?.forEach(paint=>paint());
    });
  }
  return job;
}
