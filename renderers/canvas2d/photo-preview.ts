// The full-size cache owns immutable posters. A playing animation also paints
// from a canvas, but that canvas is mutable and must never get a thumbnail.
type Poster=ImageBitmap|HTMLCanvasElement|HTMLImageElement;
type Photo={pool:PhotoPreviews;image:ImageBitmap|HTMLCanvasElement;canvas?:OffscreenCanvas|ImageBitmap};
const photos=new WeakMap<CanvasImageSource,Photo>();
const MAX_PIXELS=2_000_000;

function discard(photo:Photo){
  if(!photo.canvas)return;
  photo.pool.pixels-=photo.canvas.width*photo.canvas.height;
  if("close" in photo.canvas)photo.canvas.close();else photo.canvas.width=0;
  photo.canvas=undefined;
}

/** One budget per resident image cache, shared by all its motion layers. */
export class PhotoPreviews{
  pixels=0;
  track(source:Poster){
    if(source.width*source.height>=160_000&&("close" in source||"getContext" in source))
      photos.set(source,{pool:this,image:source});
  }
  release(source:Poster){
    const photo=photos.get(source);
    if(!photo)return;
    photos.delete(source);
    discard(photo);
  }
}

/** Bound cold work even when an overview first exposes dozens of photos. */
export class PhotoPass{
  private remaining=0;
  begin(limit=1){this.remaining=limit;}
  warm(source:CanvasImageSource,w:number,h:number){
    const before=this.remaining;
    this.get(source,w,h,true);
    return this.remaining<before;
  }
  get(source:CanvasImageSource,w:number,h:number,warming=false){
    const photo=photos.get(source);
    if(!photo||typeof OffscreenCanvas==="undefined"||!(w>0&&h>0))return source;
    const old=photo.canvas;
    if(old&&old.width>=w&&old.height>=h)return old;
    if(!this.remaining)return source;
    const {image}=photo;
    const divisor=Math.ceil(w)*8<=image.width&&Math.ceil(h)*8<=image.height?8:4;
    const width=Math.floor(image.width/divisor),height=Math.floor(image.height/divisor);
    if(width<w||height<h||width>2048||height>2048)return source;
    const pixels=width*height;
    if(photo.pool.pixels+pixels-(old?old.width*old.height:0)>MAX_PIXELS)return source;
    // Upgrade at most once. Reversing zoom keeps the larger thumbnail and
    // never resamples an earlier thumbnail or keeps both levels resident.
    this.remaining--;
    discard(photo);
    const canvas=new OffscreenCanvas(width,height),ctx=canvas.getContext("2d");
    if(!ctx){canvas.width=0;return source;}
    ctx.drawImage(image,0,0,width,height);
    const result=warming&&canvas.transferToImageBitmap?canvas.transferToImageBitmap():canvas;
    if(result!==canvas)canvas.width=0;
    photo.canvas=result;
    photo.pool.pixels+=pixels;
    return result;
  }
}
