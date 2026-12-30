import {inspectImage,MAX_IMAGE_BYTES} from "../features/image-assets.ts";
import {decodeBase64} from "../platform/project.ts";
import {canvasThemes,type WorkspaceTheme} from "../platform/theme.ts";
import {surfaceTheme,textureKinds,textureTile,type CanvasSurface,type CanvasTexture,type TextureKind} from "../renderers/canvas2d/texture.ts";

const settingsKey="mg-canvas:workspace-surface",imageKey="mg-canvas:workspace-texture";
const tileEdge=512;
export type SurfaceSettings=Readonly<{
  color:"auto"|"theme"|"custom"|`#${string}`;custom:string;
  texture:"none"|TextureKind|"image";strength:number;size:number;
}>;
export const defaultSurface:SurfaceSettings={color:"auto",custom:"#fff6e2",texture:"none",strength:55,size:100};
type ImageTile=Pick<CanvasTexture,"id"|"tile"|"average"|"alpha">;
export type SurfaceState={
  settings:SurfaceSettings;image?:ImageTile;loading:boolean;invalid:boolean;temporary:boolean;
  change:(values:Partial<SurfaceSettings>)=>void;choose:(file:File)=>void;remove:()=>void;
};
export function hexColor(value:unknown):`#${string}`|undefined{
  if(typeof value==="string"&&/^#?[a-f\d]{6}$/i.test(value))return `#${value.slice(-6).toLowerCase()}`;
}
export function parseSurface(raw:string|null):SurfaceSettings{
  try{
    const v=JSON.parse(raw??"null");
    if(!v||typeof v!=="object")return defaultSurface;
    return {
      color:v.color==="theme"||v.color==="custom"?v.color:hexColor(v.color)??"auto",
      custom:hexColor(v.custom)??defaultSurface.custom,
      texture:v.texture==="image"||textureKinds.includes(v.texture)?v.texture:"none",
      strength:Number.isInteger(v.strength)&&v.strength>=0&&v.strength<=100?v.strength:defaultSurface.strength,
      size:Number.isInteger(v.size)&&v.size>=25&&v.size<=400?v.size:defaultSurface.size,
    };
  }catch{return defaultSurface;}
}

export function resolveSurface(state:Pick<SurfaceState,"settings"|"image">,workspace:WorkspaceTheme,paper?:string){
  const {settings:s,image}=state,base=canvasThemes[workspace].bg;
  const color=s.color==="auto"?paper??base:s.color==="theme"?base:s.color==="custom"?s.custom:s.color;
  const source=s.texture==="image"?image:s.texture==="none"?undefined:{id:s.texture,tile:textureTile(s.texture)};
  const texture=source&&s.strength?{...source,scale:s.size/100,opacity:s.strength/100}:undefined;
  // An automatic paper continues to use its drawing palette, including the grid.
  const override=s.color!=="auto"||!!texture&&s.texture==="image";
  const surface:CanvasSurface|undefined=override||texture?{color:override?color:undefined,texture}:undefined;
  return {color,theme:surfaceTheme(workspace,surface),surface};
}

let imageRevision=0;
async function decodeTile(file:Blob):Promise<ImageTile>{
  if(!file.size||file.size>MAX_IMAGE_BYTES)throw Error();
  const {mime,animated}=inspectImage(new Uint8Array(await file.arrayBuffer()));
  if(animated||!["image/png","image/jpeg","image/webp"].includes(mime))throw Error();
  const bitmap=await createImageBitmap(file);
  try{
    const tile=document.createElement("canvas"),factor=Math.min(1,tileEdge/Math.max(bitmap.width,bitmap.height));
    tile.width=Math.max(1,Math.round(bitmap.width*factor));
    tile.height=Math.max(1,Math.round(bitmap.height*factor));
    const brush=tile.getContext("2d")!;
    brush.imageSmoothingQuality="high";
    brush.drawImage(bitmap,0,0,tile.width,tile.height);
    const pixels=brush.getImageData(0,0,tile.width,tile.height).data;
    let r=0,g=0,b=0,a=0;
    for(let i=0;i<pixels.length;i+=4){
      const weight=pixels[i+3];
      r+=pixels[i]*weight;g+=pixels[i+1]*weight;b+=pixels[i+2]*weight;a+=weight;
    }
    const average="#"+[r,g,b].map(c=>Math.round(c/(a||1)).toString(16).padStart(2,"0")).join("");
    return {tile,average,alpha:a/(255*tile.width*tile.height),id:"image-"+ ++imageRevision};
  }finally{bitmap.close();}
}

// Persist only the flattened, bounded tile, separately from the small settings
// record. Dragging a slider never re-encodes the image or broadcasts its bytes.
export function bindSurface(signal:AbortSignal,publish:(state:SurfaceState)=>void,guest=false){
  const read=(key:string)=>{try{return window.localStorage.getItem(key);}catch{return null;}};
  const write=(key:string,value:string|null)=>{
    try{
      if(value===null)window.localStorage.removeItem(key);
      else window.localStorage.setItem(key,value);
      return true;
    }catch{return false;}
  };
  let settings=parseSurface(guest?null:read(settingsKey)),image:ImageTile|undefined;
  let revision=0,loading:"import"|"restore"|undefined,invalid=false,localSettings=true,localImage=true;
  function refresh(){
    if(!signal.aborted)publish({settings,image,loading:!!loading,invalid,temporary:!localSettings||!localImage,change,choose,remove});
  }
  function cancelImport(){
    if(loading==="import"){revision++;loading=undefined;}
  }
  function change(values:Partial<SurfaceSettings>){
    if(signal.aborted||guest)return;
    if(values.texture){cancelImport();invalid=false;}
    settings={...settings,...values};
    const saved=!localImage&&settings.texture==="image"?{...settings,texture:"none"}:settings;
    localSettings=write(settingsKey,JSON.stringify(saved));
    refresh();
  }
  async function load(input:string|File|null){
    const ticket=++revision;
    invalid=false;
    if(!input){image=undefined;loading=undefined;refresh();return;}
    loading=typeof input==="string"?"restore":"import";
    refresh();
    try{
      const file=typeof input==="string"?restoreTile(input):input;
      const result=await decodeTile(file);
      if(signal.aborted||ticket!==revision)return;
      loading=undefined;
      if(typeof input!=="string"){
        const png=result.tile.toDataURL("image/png");
        localImage=write(imageKey,png);
        image=result;
        change({texture:"image"});
        return;
      }
      image=result;
    }catch{
      if(signal.aborted||ticket!==revision)return;
      loading=undefined;
      if(typeof input==="string")image=undefined;
      invalid=true;
    }
    refresh();
  }
  function choose(file:File){if(!guest)void load(file);}
  function remove(){
    if(signal.aborted||guest)return;
    revision++;image=undefined;loading=undefined;invalid=false;
    localImage=write(imageKey,null);
    change({texture:settings.texture==="image"?"none":settings.texture});
  }
  if(guest){
    refresh();
    return {
      settings(raw:string){settings=parseSurface(raw);refresh();},
      texture(raw:string){void load(raw||null);},
    };
  }
  window.addEventListener("storage",event=>{
    if(event.storageArea!==window.localStorage)return;
    if(event.key===settingsKey||event.key===null){
      const next=parseSurface(event.newValue);
      if(next.texture!==settings.texture)cancelImport();
      settings=next;localSettings=true;
    }
    if(event.key===imageKey||event.key===null){localImage=true;void load(event.newValue);}
    else if(event.key===settingsKey)refresh();
  },{signal});
  void load(read(imageKey));
}

function restoreTile(encoded:string){
  const prefix="data:image/png;base64,";
  if(!encoded.startsWith(prefix))throw Error();
  const bytes=decodeBase64(encoded.slice(prefix.length),tileEdge*tileEdge*4+65536);
  return new Blob([bytes],{type:"image/png"});
}
