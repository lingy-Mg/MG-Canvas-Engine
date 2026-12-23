// Only the app supplies font bytes. User drawings contain a style token,
// never a URL, font program, or operating-system font registration.
export type Hand="draft"|"journal"|"fineline"|"manuscript";
export type Handwriting=Readonly<{hand:Hand;latin:string;chinese:string;script?:string;license:string}>;
export const handFamilies={
  draft:{latin:"MG Draft",chinese:"MG Notes"},
  journal:{latin:"MG Journal",chinese:"MG Notes"},
  fineline:{latin:"MG Draft",chinese:"MG Fineline"},
  manuscript:{latin:"MG Draft",chinese:"MG Brush"},
} as const;
export const runningHand="MG Script";
const ready=new Map<Hand,Handwriting>();
const faces=new Map<string,Promise<void>>();
export function installedWriting(hand?:Hand){return hand&&ready.get(hand);}
function decode(source:string){
  if(typeof Uint8Array.fromBase64==="function")return Uint8Array.fromBase64(source);
  const data=atob(source),bytes=new Uint8Array(data.length);
  for(let i=0;i<data.length;i++)bytes[i]=data.charCodeAt(i);
  return bytes;
}
function install(name:string,source:string){
  let pending=faces.get(name);
  if(!pending){
    pending=(async()=>{
      const face=await new FontFace(name,decode(source)).load();
      document.fonts.add(face);
    })();
    faces.set(name,pending);
    pending.catch(()=>faces.delete(name));
  }
  return pending;
}
export async function installWriting(font:Handwriting){
  if(ready.has(font.hand)||typeof FontFace==="undefined"||typeof document==="undefined"||!document.fonts)return;
  const names=handFamilies[font.hand];
  await Promise.all([install(names.latin,font.latin),install(names.chinese,font.chinese),
    font.script&&install(runningHand,font.script)]);
  ready.set(font.hand,font);
}
