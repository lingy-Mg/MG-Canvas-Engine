// Only the app supplies font bytes. User drawings contain a style token,
// never a URL, font program, or operating-system font registration.
export type Hand="draft"|"journal";
export type Handwriting=Readonly<{hand:Hand;latin:string;chinese:string;license:string}>;
export const handFamilies={draft:"MG Draft",journal:"MG Journal",chinese:"MG Notes"} as const;
const ready=new Map<Hand,Handwriting>();
const faces=new Map<string,Promise<void>>();
export function installedWriting(hand?:Hand){return hand&&ready.get(hand);}
function install(name:string,source:string){
  let pending=faces.get(name);
  if(!pending){
    pending=(async()=>{
      const data=atob(source),bytes=new Uint8Array(data.length);
      for(let i=0;i<data.length;i++)bytes[i]=data.charCodeAt(i);
      const face=await new FontFace(name,bytes).load();
      document.fonts.add(face);
    })();
    faces.set(name,pending);
    pending.catch(()=>faces.delete(name));
  }
  return pending;
}
export async function installWriting(font:Handwriting){
  if(ready.has(font.hand)||typeof FontFace==="undefined"||typeof document==="undefined"||!document.fonts)return;
  await Promise.all([install(handFamilies[font.hand],font.latin),install(handFamilies.chinese,font.chinese)]);
  ready.set(font.hand,font);
}
