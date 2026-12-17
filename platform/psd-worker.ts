import {initializeCanvas,readPsd} from "ag-psd";
import {previewScale} from "./preview-source.ts";

initializeCanvas((width,height)=>new OffscreenCanvas(width,height) as unknown as HTMLCanvasElement);
self.onmessage=({data}:{data:Uint8Array})=>{
  try{
    const header=new DataView(data.buffer,data.byteOffset,data.byteLength);
    const height=header.getUint32(14),width=header.getUint32(18);
    if(header.getUint32(0)!==0x38425053||header.getUint16(4)!==1||width*height>24_000_000)throw new Error();
    const {canvas}=readPsd(data,{skipLayerImageData:true,skipThumbnail:true,skipLinkedFilesData:true,
      imageResourcesWhitelist:[],totalMemoryLimit:128*1024*1024});
    if(!canvas)throw new Error();
    const scale=Math.min(1,previewScale(width,height,1536));
    const output=new OffscreenCanvas(Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale)));
    output.getContext("2d")!.drawImage(canvas,0,0,output.width,output.height);
    const bitmap=output.transferToImageBitmap();
    self.postMessage(bitmap,{transfer:[bitmap]});
  }catch{self.postMessage(null);}
};
