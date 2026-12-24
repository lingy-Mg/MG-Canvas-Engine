import {isImageAsset,type ImageAsset} from "../core/document.ts";
import {inspectImage,type AssetPayload} from "../features/image-assets.ts";
import {tr} from "./i18n.ts";

export type ReadPrintAsset=(id:string)=>AssetPayload|undefined;
type Resource={meta:ImageAsset;url:string;filter:boolean};

const gray=(r:number,g:number,b:number)=>(54*r+183*g+19*b+128)>>8;
const staticElements=new Set(["svg","g","defs","title","desc","path","rect","ellipse","circle","line","polygon",
  "polyline","text","tspan","textPath","symbol","use","clipPath","marker","pattern","linearGradient","radialGradient","stop"]);

// Keep icons and diagrams as isolated SVG images. Never insert imported markup
// into the workspace. For CSS, animation and embedded content, let the browser
// resolve the complete image and apply grayscale only to that image at print size.
function grayVector(bytes:Uint8Array):Blob|undefined{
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
        const [r,g,b,a]=ctx.getImageData(0,0,1,1).data,v=gray(r,g,b);
        replacement=`rgba(${v},${v},${v},${a/255})`;paints.set(value,replacement);
      }
      el.setAttribute(key,replacement);
    }
  }
  return new Blob([new XMLSerializer().serializeToString(doc.documentElement)],{type:"image/svg+xml"});
}

// Only the imported picture is ever sampled. Native text, lines and boxes remain SVG.
// Work in strips so that the pixel buffer stays small even for a 24 MP photograph.
async function snapshot(blob:Blob,mono:boolean,signal:AbortSignal){
  const canvas=document.createElement("canvas");
  const image=await createImageBitmap(blob);
  try{
    signal.throwIfAborted();
    const w=canvas.width=image.width,h=canvas.height=image.height;
    const ctx=canvas.getContext("2d",{willReadFrequently:mono});
    if(!ctx)throw Error(tr("无法准备打印图片。"));
    ctx.drawImage(image,0,0,w,h);
    if(mono){
      let last=performance.now();
      for(let y=0;y<h;y+=128){
        const strip=ctx.getImageData(0,y,w,Math.min(128,h-y)),p=strip.data;
        for(let i=0;i<p.length;i+=4){
          const light=gray(p[i],p[i+1],p[i+2]);
          p[i]=p[i+1]=p[i+2]=light;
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
    image.close();
    canvas.width=canvas.height=1;
  }
}

export class PrintImages{
  private resources=new Map<string,Resource>();
  private pixels=0;
  private read:ReadPrintAsset;
  constructor(read:ReadPrintAsset){this.read=read;}
  async get(id:string,mono:boolean,signal:AbortSignal):Promise<Resource>{
    const key=(mono?"mono:":"color:")+id,cached=this.resources.get(key);
    if(cached)return cached;
    const data=this.read(id);
    if(!data||!isImageAsset(data.meta))throw Error(tr("找不到所选图片的原始数据。"));
    const {meta,bytes}=data;
    let blob=new Blob([bytes as Uint8Array<ArrayBuffer>],{type:meta.mime}),filter=false;
    if(meta.mime==="image/svg+xml"){
      if(mono){
        const vector=grayVector(bytes);
        if(vector)blob=vector;else filter=true;
      }
    }else{
      this.pixels+=meta.pixelWidth*meta.pixelHeight;
      if(this.pixels>64_000_000)throw Error(tr("本批图片过大，请减少每批页数或缩小打印范围。"));
      if(mono||inspectImage(bytes).animated)blob=await snapshot(blob,mono,signal);
    }
    signal.throwIfAborted();
    const item={meta,url:URL.createObjectURL(blob),filter};
    this.resources.set(key,item);
    return item;
  }
  release(){
    for(const {url} of this.resources.values())URL.revokeObjectURL(url);
    this.resources.clear();
  }
}
