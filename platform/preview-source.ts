import type {PageInfo} from "../features/file-preview.ts";

export type PageBitmap=HTMLCanvasElement|ImageBitmap;
export type PreviewSource=PageInfo&{
  render(index:number,width:number):Promise<PageBitmap>;
};

/** Both dimensions and the pixel budget are bounded, including for extreme page aspect ratios. */
export function previewScale(width:number,height:number,target:number){
  if(!Number.isFinite(width*height)||!(width>0&&height>0))throw new Error("无效的页面尺寸");
  return Math.min(target/width,2048/height,Math.sqrt(1_600_000/(width*height)));
}
