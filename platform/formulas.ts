// The editor, scene and read-only viewer only need the resulting geometry.
// MathJax and its font tables live in a separate, optional module.
export type MathShape=Readonly<{
  x:number;y:number;sx:number;sy:number;color?:string;
  rotation?:readonly [number,number,number];clip?:readonly [number,number,number,number];
}&({d:string;stroke?:number}|{text:string;size:number})>;
export type Formula=Readonly<{width:number;height:number;top:number;shapes:readonly MathShape[]}>;
export type Typesetter=(tex:string,display:boolean)=>Formula;

let typeset:Typesetter|undefined;
export let formulaRevision=0;
export const formulasActive=()=>Boolean(typeset);
const cache=new Map<string,Formula|null>();
let shapeCount=0;
export function setTypesetter(next?:Typesetter){
  if(next===typeset)return;
  typeset=next;formulaRevision++;cache.clear();shapeCount=0;
}
export function typesetFormula(tex:string,display:boolean):Formula|null{
  if(!typeset||!tex||tex.length>4096)return null;
  const key=(display?"D":"I")+tex;
  const hit=cache.get(key);
  if(hit!==undefined){cache.delete(key);cache.set(key,hit);return hit;}
  let result:Formula|null=null;
  try{result=typeset(tex,display);}catch{/* Preserve malformed or unsupported TeX as source. */}
  cache.set(key,result);shapeCount+=result?.shapes.length??0;
  while(cache.size>256||shapeCount>8192){
    const oldest=cache.keys().next().value!;
    shapeCount-=cache.get(oldest)?.shapes.length??0;cache.delete(oldest);
  }
  return result;
}
