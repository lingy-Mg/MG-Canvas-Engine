import {isImageAsset,type ImageAsset} from "../core/document.ts";
import {inspectImage,type AssetPayload} from "../features/image-assets.ts";
import {tr} from "./i18n.ts";
import {printDot} from "../features/print-detail.ts";

export type ReadPrintAsset=(id:string)=>AssetPayload|undefined;
type Resource={meta:ImageAsset;url:string};

const lightness=(r:number,g:number,b:number)=>(54*r+183*g+19*b+128)>>8;
const staticElements=new Set(["svg","g","defs","title","desc","path","rect","ellipse","circle","line","polygon",
  "polyline","text","tspan","textPath","symbol","use","clipPath","marker","pattern"]);

// Keep icons and diagrams as isolated SVG images. Never insert imported markup
// into the workspace. Complex styles are resolved in an isolated image.
function monoVector(bytes:Uint8Array):Blob|undefined{
  if(bytes.length>2_000_000)return;
  const source=new TextDecoder().decode(bytes);
  if(/<!DOCTYPE|<\?xml-stylesheet|\u0000/i.test(source))return;
  const doc=new DOMParser().parseFromString(source,"image/svg+xml");
  if(doc.documentElement.localName!=="svg")return;
  const paints=new Map<string,string>();
  const pixel=document.createElement("canvas");pixel.width=pixel.height=1;
  const ctx=pixel.getContext("2d",{willReadFrequently:true});
  if(!ctx)return;
  for(const el of doc.getElementsByTagName("*")){
    if(el.namespaceURI!=="http://www.w3.org/2000/svg"||!staticElements.has(el.localName)||el.hasAttribute("style"))return;
    for(const key of ["fill","stroke","color","stop-color","text-decoration-color"]){
      const value=el.getAttribute(key)?.trim();
      if(!value||/^(none|currentColor|inherit|url\(#[\w.-]+\))$/i.test(value))continue;
      let replacement=paints.get(value);
      if(!replacement){
        if(!/^(#[\da-f]{3,8}|[a-z]+|(?:rgba?|hsla?)\([\d.,%+\-/\s]+\))$/i.test(value)||!CSS.supports("color",value))return;
        ctx.clearRect(0,0,1,1);ctx.fillStyle=value;ctx.fillRect(0,0,1,1);
        const [r,g,b,a]=ctx.getImageData(0,0,1,1).data,v=lightness(r,g,b)<175?0:255;
        replacement=`rgba(${v},${v},${v},${a/255})`;paints.set(value,replacement);
      }
      el.setAttribute(key,replacement);
    }
  }
  return new Blob([new XMLSerializer().serializeToString(doc.documentElement)],{type:"image/svg+xml"});
}

// Only the imported picture is ever sampled. Native text, lines and boxes remain SVG.
// Work in strips so that the pixel buffer stays small even for a 24 MP photograph.
async function snapshot(blob:Blob,mono:boolean,signal:AbortSignal,size?:{width:number;height:number}){
  const canvas=document.createElement("canvas");
  const url=size?URL.createObjectURL(blob):undefined;
  let image:ImageBitmap|HTMLImageElement|undefined;
  try{
    if(url){
      image=new Image();image.src=url;
      await image.decode();
    }else image=await createImageBitmap(blob);
    signal.throwIfAborted();
    const w=canvas.width=size?.width??image.width,h=canvas.height=size?.height??image.height;
    const ctx=canvas.getContext("2d",{willReadFrequently:mono});
    if(!ctx)throw Error(tr("无法准备打印图片。"));
    ctx.drawImage(image,0,0,w,h);
    if(mono){
      let last=performance.now();
      for(let y=0;y<h;y+=128){
        const strip=ctx.getImageData(0,y,w,Math.min(128,h-y)),p=strip.data;
        for(let i=0;i<p.length;i+=4){
          const light=lightness(p[i],p[i+1],p[i+2]),index=i/4;
          p[i]=p[i+1]=p[i+2]=printDot(light,index%w,y+Math.floor(index/w));
        }
        ctx.putImageData(strip,0,y);
        if(performance.now()-last>12){
          await new Promise(resolve=>setTimeout(resolve,0));signal.throwIfAborted();last=performance.now();
        }
      }
    }
    const result=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/png"));
    if(!result)throw Error(tr("无法准备打印图片。"));
    return result;
  }finally{
    if(url)URL.revokeObjectURL(url);
    if(image instanceof ImageBitmap)image.close();
    canvas.width=canvas.height=1;
  }
}

export class PrintImages{
  private resources=new Map<string,Resource>();
  private pixels=0;
  private read:ReadPrintAsset;
  constructor(read:ReadPrintAsset){this.read=read;}
  async get(id:string,mono:boolean,signal:AbortSignal,widthMm:number,heightMm:number):Promise<Resource>{
    const key=(mono?"mono:":"color:")+id,cached=this.resources.get(key);
    if(cached)return cached;
    const data=this.read(id);
    if(!data||!isImageAsset(data.meta))throw Error(tr("找不到所选图片的原始数据。"));
    const {meta,bytes}=data;
    let blob=new Blob([bytes as Uint8Array<ArrayBuffer>],{type:meta.mime});
    const reserve=(n:number)=>{
      this.pixels+=n;
      if(this.pixels>64_000_000)throw Error(tr("本批图片过大，请减少每批页数或缩小打印范围。"));
    };
    if(meta.mime==="image/svg+xml"){
      if(mono){
        const vector=monoVector(bytes);
        if(vector)blob=vector;
        else{
          // Only this image needs sampling. Aim for 300 dpi at the paper
          // size and bound memory even when a poster spans thousands of tiles.
          const w=meta.pixelWidth,h=meta.pixelHeight;
          const scale=Math.min(8192/Math.max(w,h),Math.sqrt(16_000_000/(w*h)),
            Math.max(1,300/25.4*Math.max(widthMm/w,heightMm/h)));
          const size={width:Math.ceil(w*scale),height:Math.ceil(h*scale)};
          reserve(size.width*size.height);
          blob=await snapshot(blob,true,signal,size);
        }
      }
    }else{
      reserve(meta.pixelWidth*meta.pixelHeight);
      if(mono||inspectImage(bytes).animated)blob=await snapshot(blob,mono,signal);
    }
    signal.throwIfAborted();
    const item={meta,url:URL.createObjectURL(blob)};
    this.resources.set(key,item);
    return item;
  }
  release(){
    for(const {url} of this.resources.values())URL.revokeObjectURL(url);
    this.resources.clear();
  }
}
