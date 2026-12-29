import {blobBytes} from "../platform/blob.ts";
import {isImageAsset,type ImageAsset} from "../core/document.ts";
import {inspectBoardImage,type AssetPayload} from "../features/image-assets.ts";
import {tr} from "./i18n.ts";
import {printDot,printLightness} from "../features/print-detail.ts";

export type ReadPrintAsset=(id:string)=>AssetPayload|undefined;
type Resource={meta:ImageAsset;url:string;sampleScale?:number};

const staticElements=new Set(["svg","g","defs","title","desc","path","rect","ellipse","circle","line","polygon",
  "polyline","text","tspan","textPath","symbol","use","clipPath","marker","pattern"]);

// Keep icons and diagrams as isolated SVG images. Never insert imported markup
// into the workspace. Complex styles are resolved in an isolated image.
function monoVector(bytes:Uint8Array,widthMm:number,heightMm:number):Blob|undefined{
  if(bytes.length>2_000_000)return;
  const source=new TextDecoder().decode(bytes);
  if(/<!DOCTYPE|<\?xml-stylesheet|\u0000/i.test(source))return;
  const doc=new DOMParser().parseFromString(source,"image/svg+xml");
  if(doc.documentElement.localName!=="svg")return;
  const paints=new Map<string,{light:number;alpha:number}>();
  const attributes:{el:Element;key:string;value:string}[]=[];
  const pixel=document.createElement("canvas");pixel.width=pixel.height=1;
  const ctx=pixel.getContext("2d",{willReadFrequently:true});
  if(!ctx)return;
  for(const el of doc.getElementsByTagName("*")){
    if(el.namespaceURI!=="http://www.w3.org/2000/svg"||!staticElements.has(el.localName)||el.hasAttribute("style"))return;
    for(const key of ["fill","stroke","color","stop-color","text-decoration-color"]){
      const value=el.getAttribute(key)?.trim();
      if(!value||/^(none|currentColor|inherit|url\(#[\w.-]+\))$/i.test(value))continue;
      if(!paints.has(value)){
        if(!/^(#[\da-f]{3,8}|[a-z]+|(?:rgba?|hsla?)\([\d.,%+\-/\s]+\))$/i.test(value)||!CSS.supports("color",value))return;
        ctx.clearRect(0,0,1,1);ctx.fillStyle=value;ctx.fillRect(0,0,1,1);
        const [r,g,b,a]=ctx.getImageData(0,0,1,1).data;
        paints.set(value,{light:printLightness(r,g,b),alpha:a/255});
      }
      attributes.push({el,key,value});
    }
  }

  // Inspect the palette before assigning black/white. A lone yellow or
  // white symbol on transparent paper needs ink, even at high lightness.
  const root=doc.querySelector("svg")!;
  const view=root.viewBox.baseVal;
  const w=view.width||root.width.baseVal.value,h=view.height||root.height.baseVal.value;
  const edge=Math.min(Math.min(w,h)*.025,.45*Math.max(w/widthMm,h/heightMm));
  const shapes=Array.from(root.querySelectorAll("rect,circle,ellipse,polygon,path,polyline,line,text"));
  const inherited=(el:Element,key:string)=>el.closest("["+key+"]")?.getAttribute(key)?.trim()??(key==="fill"?"black":"none");
  const implicit=shapes.some(el=>el.localName!=="line"&&!el.closest("[fill]"));
  const palette=[...paints.values()].filter(p=>p.alpha);
  // When a whole icon falls on one side of the normal threshold, use
  // its own range so that e.g. a green check on navy stays distinct.
  let low=implicit?0:255,high=0;
  for(const p of palette){low=Math.min(low,p.light);high=Math.max(high,p.light);}
  const flatLight=low>=175;
  const split=(high<175||flatLight)&&high-low>=12?(high+low)/2:175;
  const dark=palette.filter(p=>p.light<split).length+Number(implicit);
  const multiple=palette.length+Number(implicit)>1;
  const hasBackdrop=shapes.some(el=>el.localName!=="line"&&inherited(el,"fill")!=="none");
  for(const {el,key,value} of attributes){
    const {light,alpha}=paints.get(value)!;
    const v=light<split||flatLight&&(palette.length===1||key==="stroke"||!hasBackdrop)?0:255;
    el.setAttribute(key,`rgba(${v},${v},${v},${alpha})`);
  }

  function outlineShapes(){
    // Adjacent hues in the same band would become one solid block. Give
    // flat filled shapes a fine opposite edge behind the original geometry.
    // Leave clips and reusable definitions alone.
    if(edge>0&&multiple)for(const el of shapes){
      if(el.closest("defs,clipPath,pattern,marker,symbol"))continue;
      const stroke=inherited(el,"stroke");
      if(stroke!=="none"){
        // For strokes over a like-coloured background, keep the centre line
        // intact and separate it from the fill with a narrow opposite halo.
        if(!hasBackdrop||!el.matches("path,polyline,polygon,line,circle,ellipse,rect"))continue;
        const white=stroke==="rgba(255,255,255,1)";
        if(!white&&(dark<=1||stroke!=="rgba(0,0,0,1)"))continue;
        const width=Number(el.closest("[stroke-width]")?.getAttribute("stroke-width")??1);
        if(!(width>0))continue;
        const halo=el.cloneNode(false) as Element;
        halo.removeAttribute("id");halo.setAttribute("fill","none");
        halo.setAttribute("stroke",white?"black":"white");
        halo.setAttribute("stroke-width",String(width+edge));
        el.before(halo);
        continue;
      }
      const fill=inherited(el,"fill");
      const white=fill==="rgba(255,255,255,1)";
      if(!white&&(dark<=1||fill!=="rgba(0,0,0,1)"&&fill!=="black"))continue;
      el.setAttribute("stroke",white?"black":"white");
      el.setAttribute("stroke-width",String(edge));
      el.setAttribute("stroke-linejoin","round");
      el.setAttribute("paint-order","stroke fill");
    }
  }
  outlineShapes();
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
        for(let row=0,i=0;row<strip.height;row++){
          for(let x=0;x<w;x++,i+=4){
            if(!p[i+3])continue;
            const light=printLightness(p[i],p[i+1],p[i+2]);
            p[i]=p[i+1]=p[i+2]=printDot(light,x,y+row);
          }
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

// A single preview may revisit the same image on successive pages, or
// switch color modes repeatedly. Retain only encoded, size-specific PNGs.
// Object URLs, decoded surfaces and the pixel budget still belong to a batch.
export class PrintSnapshots{
  private entries=new Map<string,Blob>();
  private bytes=0;
  async get(id:string,blob:Blob,mono:boolean,signal:AbortSignal,size?:{width:number;height:number}){
    const key=(size?size.width+"x"+size.height+":":"")+id;
    const cached=this.entries.get(key);
    if(cached)return cached;
    const image=await snapshot(blob,mono,signal,size);
    signal.throwIfAborted();
    const limit=16*1024*1024;
    if(image.size<=limit){
      while(this.bytes+image.size>limit){
        const [old,value]=this.entries.entries().next().value!;
        this.entries.delete(old);this.bytes-=value.size;
      }
      this.entries.set(key,image);this.bytes+=image.size;
    }
    return image;
  }
}

export class PrintImages{
  private resources=new Map<string,Resource>();
  private pixels=0;
  private previousUrls:string[]=[];
  private read:ReadPrintAsset;
  private snapshots:PrintSnapshots;
  constructor(read:ReadPrintAsset,snapshots=new PrintSnapshots()){this.read=read;this.snapshots=snapshots;}
  async get(id:string,mono:boolean,signal:AbortSignal,widthMm:number,heightMm:number):Promise<Resource>{
    const key=(mono?"mono:":"color:")+id,cached=this.resources.get(key);
    // A styled SVG may be reused as both a thumbnail and a large diagram.
    // Only sampled images need upgrading. Earlier pages keep their own URL.
    const scaleFor=(w:number,h:number)=>Math.min(8192/Math.max(w,h),Math.sqrt(16_000_000/(w*h)),
      Math.max(1,300/25.4*Math.max(widthMm/w,heightMm/h)));
    if(cached&&(!cached.sampleScale||cached.sampleScale>=scaleFor(cached.meta.pixelWidth,cached.meta.pixelHeight)))return cached;
    let sampleScale:number|undefined;
    const data=this.read(id);
    if(!data||!isImageAsset(data.meta))throw Error(tr("找不到所选图片的原始数据。"));
    const {meta,bytes}=data;
    let blob=new Blob([blobBytes(bytes)],{type:meta.mime});
    const reserve=(n:number)=>{
      this.pixels+=n;
      if(this.pixels>64_000_000)throw Error(tr("本批图片过大，请减少每批页数或缩小打印范围。"));
    };
    if(meta.mime==="image/svg+xml"){
      if(mono){
        const vector=!cached&&monoVector(bytes,widthMm,heightMm);
        if(vector)blob=vector;
        else{
          // Only this image needs sampling. Aim for 300 dpi at the paper
          // size and bound memory even when a poster spans thousands of tiles.
          const w=meta.pixelWidth,h=meta.pixelHeight;
          sampleScale=scaleFor(w,h);
          const size={width:Math.ceil(w*sampleScale),height:Math.ceil(h*sampleScale)};
          reserve(size.width*size.height);
          blob=await this.snapshots.get(key,blob,true,signal,size);
        }
      }
    }else{
      reserve(meta.pixelWidth*meta.pixelHeight);
      if(mono||inspectBoardImage(bytes).animated)blob=await this.snapshots.get(key,blob,mono,signal);
    }
    signal.throwIfAborted();
    if(cached)this.previousUrls.push(cached.url);
    const item={meta,url:URL.createObjectURL(blob),sampleScale};
    this.resources.set(key,item);
    return item;
  }
  release(){
    for(const {url} of this.resources.values())URL.revokeObjectURL(url);
    for(const url of this.previousUrls)URL.revokeObjectURL(url);
    this.previousUrls.length=0;
    this.resources.clear();
  }
}
