import {isImageAsset,type ImageAsset} from "../core/document.ts";
import {inspectImage,type AssetPayload} from "../features/image-assets.ts";
import {tr} from "./i18n.ts";

export type ReadPrintAsset=(id:string)=>AssetPayload|undefined;
type Resource={meta:ImageAsset;blob:Blob;animated:boolean;url?:string;gray?:string};

// Only the imported picture is ever sampled. Native text, lines and boxes remain SVG.
// Work in strips so that the pixel buffer stays small even for a 24 MP photograph.
async function snapshot(resource:Resource,mono:boolean,signal:AbortSignal){
  const {meta,blob}=resource,vector=meta.mime==="image/svg+xml";
  const temp=vector?URL.createObjectURL(blob):undefined;
  const canvas=document.createElement("canvas");
  let image:ImageBitmap|HTMLImageElement|undefined;
  try{
    if(temp){
      image=new Image(meta.pixelWidth,meta.pixelHeight);
      image.src=temp;await image.decode();
    }else image=await createImageBitmap(blob);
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
          const light=(54*p[i]+183*p[i+1]+19*p[i+2]+128)>>8;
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
    if(temp)URL.revokeObjectURL(temp);
    if(image&&"close" in image)image.close();
    canvas.width=canvas.height=1;
  }
}

export class PrintImages{
  private resources=new Map<string,Resource>();
  private pixels=0;
  private read:ReadPrintAsset;
  constructor(read:ReadPrintAsset){this.read=read;}
  async get(id:string,mono:boolean,signal:AbortSignal){
    let item=this.resources.get(id);
    if(!item){
      const data=this.read(id);
      if(!data||!isImageAsset(data.meta))throw Error(tr("找不到所选图片的原始数据。"));
      const {meta,bytes}=data;
      this.pixels+=meta.pixelWidth*meta.pixelHeight;
      if(this.pixels>64_000_000)throw Error(tr("本批图片过大，请减少每批页数或缩小打印范围。"));
      item={meta,blob:new Blob([bytes as Uint8Array<ArrayBuffer>],{type:meta.mime}),animated:!!inspectImage(bytes).animated};
      this.resources.set(id,item);
    }
    const key=mono?"gray":"url";
    if(!item[key]){
      const blob=mono||item.animated?await snapshot(item,mono,signal):item.blob;
      signal.throwIfAborted();
      item[key]=URL.createObjectURL(blob);
    }
    return {url:item[key]!,meta:item.meta};
  }
  release(){
    for(const {url,gray} of this.resources.values()){
      if(url)URL.revokeObjectURL(url);
      if(gray)URL.revokeObjectURL(gray);
    }
    this.resources.clear();
  }
}
