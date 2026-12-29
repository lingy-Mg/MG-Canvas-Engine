import {isImageAsset,objectAssetIds,excludeReferencedAssets} from "../core/document.ts";
import type { BoardAsset, BoardDocument, Id, ImageAsset } from "../core/document.ts";
import type {Patch} from "../core/history.ts";

// Interactive imports can exceed these defaults with consent for the current board.
export const MAX_IMAGE_BYTES=8*1024*1024;
export const MAX_IMAGE_PIXELS=24_000_000;
export const MAX_TOTAL_ASSET_BYTES=48*1024*1024;
// Storage and decoders still need finite bounds, even for a project from another device.
export const MAX_BOARD_ASSET_BYTES=192*1024*1024;
export const MAX_BOARD_IMAGE_PIXELS=268_435_456;
export class AssetCapacityError extends Error {
  readonly reason:"bytes"|"pixels"|"total";
  constructor(reason:AssetCapacityError["reason"]="total"){
    super(reason==="bytes"?"图片过大：单张最多 8 MiB。":reason==="pixels"?"图片像素过多：单张最多 2400 万像素。":
      "加入文件后将超过画板图片与附件合计 48 MiB 的上限。");
    this.reason=reason;
  }
}
export class AssetLimitError extends Error {
  readonly reason:"pixels"|"total";
  constructor(reason:AssetLimitError["reason"]){
    super(reason==="pixels"?"图片超过 268,435,456 像素，请缩小后再添加。":"图片和附件合计超过 192 MiB，请减少文件或拆分画板。");
    this.reason=reason;
  }
}
export function checkAssetSize(bytes:number){
  if(bytes>MAX_BOARD_ASSET_BYTES)throw new AssetLimitError("total");
}
export type ImageHeader=Readonly<{ mime:ImageAsset["mime"]; width:number; height:number; exif?:true; animated?:true }>;
export type AssetPayload<T extends BoardAsset=BoardAsset>=Readonly<{ meta:T; bytes:Uint8Array }>;
const u8=(bytes:Uint8Array,offset:number)=>bytes[offset] ?? 0;
const u16be=(b:Uint8Array,i:number)=>u8(b,i)*256+u8(b,i+1);
const u16le=(b:Uint8Array,i:number)=>u8(b,i)+u8(b,i+1)*256;
const u24le=(b:Uint8Array,i:number)=>u8(b,i)+u8(b,i+1)*256+u8(b,i+2)*65536;
const u32be=(b:Uint8Array,i:number)=>u16be(b,i)*65536+u16be(b,i+2);
const u32le=(b:Uint8Array,i:number)=>u24le(b,i)+u8(b,i+3)*16777216;
const hasText=(b:Uint8Array,i:number,s:string)=>[...s].every((c,j)=>u8(b,i+j)===c.charCodeAt(0));
// Compare aligned original data four bytes at a time. Always include the
// tail, and compare unaligned subarrays exactly without copying them.
export function equalBytes(a:Uint8Array|undefined,b:Uint8Array){
  if(!a||a.length!==b.length)return false;
  if(a===b)return true;
  let i=0;
  if(a.length>=128&&a.byteOffset%4===0&&b.byteOffset%4===0){
    const n=Math.floor(a.length/4);
    const x=new Uint32Array(a.buffer,a.byteOffset,n),y=new Uint32Array(b.buffer,b.byteOffset,n);
    for(let j=0;j<n;j++)if(x[j]!==y[j])return false;
    i=n*4;
  }
  for(;i<a.length;i++)if(a[i]!==b[i])return false;
  return true;
}
const invalid=(msg="图片数据无效或不完整。")=>new Error(msg);

const SVG_MIME="image/svg+xml";
const cssPixels={px:1,in:96,cm:96/2.54,mm:96/25.4,pt:96/72,pc:16};
function svgLength(value:string|undefined):number|undefined{
  const length=value?.trim().match(/^([+\-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+\-]?\d+)?)(px|in|cm|mm|pt|pc)?$/i);
  if(length&&Number(length[1])>0)return Number(length[1])*cssPixels[(length[2]?.toLowerCase()??"px") as keyof typeof cssPixels];
}
function inspectSvg(bytes:Uint8Array):ImageHeader|undefined{
  const utf16=bytes[0]===0xff&&bytes[1]===0xfe?"utf-16le":bytes[0]===0xfe&&bytes[1]===0xff?"utf-16be":undefined;
  if(!utf16&&![9,10,13,32,60,0xef].includes(bytes[0]))return;
  const source=new TextDecoder(utf16).decode(bytes);
  const root=/^(?:\s|<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE\s+[^\[>]*>)*<([\w.-]+:)?svg(?=[\s/>])/.exec(source);
  if(!root)return;
  const attributes=new Map<string,string>(),attribute=/\s+([^\s=<>\/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
  let end=root[0].length;
  for(attribute.lastIndex=end;;attribute.lastIndex=end){
    const field=attribute.exec(source);
    if(!field)break;
    if(attributes.has(field[1]))throw invalid();
    attributes.set(field[1],field[2]??field[3]);end=attribute.lastIndex;
  }
  const tagEnd=/\s*\/?>/y;tagEnd.lastIndex=end;
  if(!tagEnd.test(source)||attributes.get(root[1]?"xmlns:"+root[1].slice(0,-1):"xmlns")!=="http://www.w3.org/2000/svg")throw invalid();
  const viewBox=attributes.get("viewBox")?.trim().split(/[\s,]+/).map(Number);
  const ratio=viewBox?.length===4&&viewBox.every(Number.isFinite)&&viewBox[2]>0&&viewBox[3]>0?viewBox[2]/viewBox[3]:undefined;
  const declaredWidth=svgLength(attributes.get("width")),declaredHeight=svgLength(attributes.get("height"));
  const width=declaredWidth??(ratio&&declaredHeight?declaredHeight*ratio:ratio?viewBox![2]:300);
  const height=declaredHeight??(ratio&&declaredWidth?declaredWidth/ratio:ratio?viewBox![3]:150);
  return {mime:SVG_MIME,width:Math.max(1,Math.round(width)),height:Math.max(1,Math.round(height))};
}

// Skip color tables and length-prefixed blocks. Compressed data may itself contain image separators.
function animatedGif(b:Uint8Array){
  const palette=(packed:number)=>packed&128?3*(2<<(packed&7)):0;
  let frames=0,i=13+palette(b[10]);
  while(i<b.length){
    const marker=b[i++];
    if(marker===0x21)i++;
    else if(marker===0x2c){
      if(++frames>1)return true;
      i+=10+palette(b[i+8]);
    }else return false;
    while(i<b.length&&b[i])i+=1+b[i];
    i++;
  }
  return false;
}

// Walk only the known ISO BMFF containers, never search inside compressed image data.
function inspectAvif(b:Uint8Array):ImageHeader{
  let avif=false,sequence=false,frames=0,width=0,height=0;
  function boxes(start:number,end:number,path:string){
    for(let i=start;i<end;){
      const size=u32be(b,i)||end-i,next=i+size;
      if(size<8||next>end)throw invalid();
      const tag=String.fromCharCode(b[i+4],b[i+5],b[i+6],b[i+7]);
      const key=path+"/"+tag;
      if(key==="/ftyp"){
        for(let j=i+8;j+4<=next;j+=4){
          if(j===i+12)continue;
          if(hasText(b,j,"avif"))avif=true;
          if(hasText(b,j,"avis"))sequence=true;
        }
      }else if(key==="/meta/iprp/ipco/ispe"&&size>=20){
        const w=u32be(b,i+12),h=u32be(b,i+16);
        if(w*h>width*height){width=w;height=h;}
      }else if(key==="/moov/trak/mdia/minf/stbl/stsz"&&size>=20){
        frames=Math.max(frames,u32be(b,i+16));
      }else if("/meta/iprp/ipco/".startsWith(key+"/")||"/moov/trak/mdia/minf/stbl/".startsWith(key+"/")){
        boxes(i+(tag==="meta"?12:8),next,key);
      }
      i=next;
    }
  }
  boxes(0,b.length,"");
  if(!avif&&!sequence||!width||!height)throw invalid();
  return {mime:"image/avif",width,height,...(sequence&&frames>1?{animated:true}:{})};
}

function inspectPng(bytes:Uint8Array):ImageHeader{
  if(u32be(bytes,8)!==13||!hasText(bytes,12,"IHDR"))throw invalid();
  let body=false,ended=false,exif=false;
  for(let i=8;i+12<=bytes.length;){
    const size=u32be(bytes,i),end=i+12+size;
    if(end>bytes.length)throw invalid();
    if(hasText(bytes,i+4,"acTL")||hasText(bytes,i+4,"fcTL")||hasText(bytes,i+4,"fdAT"))throw invalid("暂不支持动态 PNG。");
    if(hasText(bytes,i+4,"eXIf"))exif=true;
    if(hasText(bytes,i+4,"IDAT"))body=true;
    if(hasText(bytes,i+4,"IEND")){ended=size===0;break;}
    i=end;
  }
  if(!body||!ended)throw invalid();
  return {mime:"image/png",width:u32be(bytes,16),height:u32be(bytes,20),...(exif?{exif:true}:{})};
}

function inspectJpeg(bytes:Uint8Array):ImageHeader{
  let info:ImageHeader|undefined;
  for(let i=2;i<bytes.length;){
    if(bytes[i++]!==255)throw invalid();
    while(bytes[i]===255)i++;
    const marker=bytes[i++];
    if(marker===0xda||marker===0xd9)break;
    if(marker>=0xd0&&marker<=0xd7||marker===1)continue;
    const size=u16be(bytes,i);
    if(size<2||i+size>bytes.length)throw invalid();
    if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)){
      if(size<8)throw invalid();
      info={mime:"image/jpeg",width:u16be(bytes,i+5),height:u16be(bytes,i+3)};
      break;
    }
    i+=size;
  }
  if(!info||bytes.at(-2)!==255||bytes.at(-1)!==217)throw invalid();
  return info;
}

function webpFrame(bytes:Uint8Array,i:number,start:number,size:number):ImageHeader|undefined{
  if(hasText(bytes,i,"VP8L")&&size>=5&&bytes[start]===0x2f){
    const bits=u32le(bytes,start+1);
    return {mime:"image/webp",width:(bits&0x3fff)+1,height:((bits>>>14)&0x3fff)+1};
  }
  if(hasText(bytes,i,"VP8 ")&&size>=10&&bytes[start+3]===0x9d&&bytes[start+4]===1&&bytes[start+5]===0x2a)
    return {mime:"image/webp",width:(u8(bytes,start+6)+256*u8(bytes,start+7))&0x3fff,height:(u8(bytes,start+8)+256*u8(bytes,start+9))&0x3fff};
}

function inspectWebp(bytes:Uint8Array):ImageHeader{
  if(u32le(bytes,4)+8!==bytes.length)throw invalid();
  let extended:ImageHeader|undefined,frame:ImageHeader|undefined,animation=false,control=false,frames=0;
  for(let i=12;i+8<=bytes.length;){
    const size=u32le(bytes,i+4), start=i+8,end=start+size+(size%2);
    if(end>bytes.length)throw invalid();
    if(hasText(bytes,i,"VP8X")&&size>=10){
      if(extended)throw invalid();
      animation=Boolean(bytes[start]&2);
      extended={mime:"image/webp",width:1+u24le(bytes,start+4),height:1+u24le(bytes,start+7)};
    }
    if(hasText(bytes,i,"ANIM")){
      if(!animation||control||size!==6)throw invalid();
      control=true;
    }
    if(hasText(bytes,i,"ANMF")){
      if(!control||!extended||size<24||
        u24le(bytes,start)*2+1+u24le(bytes,start+6)>extended.width||
        u24le(bytes,start+3)*2+1+u24le(bytes,start+9)>extended.height)throw invalid();
      frames++;
    }
    frame=webpFrame(bytes,i,start,size)??frame;
    i=end;
  }
  if(animation&&extended){
    if(!frames||frame)throw invalid();
    return frames>1?{...extended,animated:true}:extended;
  }
  if(!frame || (extended && (extended.width!==frame.width||extended.height!==frame.height)))throw invalid();
  return extended??frame;
}

function imageHeader(bytes:Uint8Array):ImageHeader|undefined{
  if(bytes.length>=33&&[137,80,78,71,13,10,26,10].every((c,i)=>bytes[i]===c))return inspectPng(bytes);
  if(bytes.length>4&&bytes[0]===255&&bytes[1]===216)return inspectJpeg(bytes);
  if(bytes.length>=20&&hasText(bytes,0,"RIFF")&&hasText(bytes,8,"WEBP"))return inspectWebp(bytes);
  if(hasText(bytes,4,"ftyp"))return inspectAvif(bytes);
  if(bytes.length>=14&&(hasText(bytes,0,"GIF87a")||hasText(bytes,0,"GIF89a"))){
    if(bytes.at(-1)!==0x3b)throw invalid();
    return {mime:"image/gif",width:u16le(bytes,6),height:u16le(bytes,8),...(animatedGif(bytes)?{animated:true}:{})};
  }else if(bytes.length>=26&&hasText(bytes,0,"BM")){
    const offset=u32le(bytes,10),dib=u32le(bytes,14);
    if(dib!==12&&dib<40||offset<14+dib||offset>=bytes.length)throw invalid();
    return {mime:"image/bmp",width:dib===12?u16le(bytes,18):u32le(bytes,18),
      height:dib===12?u16le(bytes,20):Math.abs(u32le(bytes,22)|0)};
  }
  return inspectSvg(bytes);
}

export function inspectImage(bytes:Uint8Array):ImageHeader {
  if(bytes.length>MAX_IMAGE_BYTES)throw new AssetCapacityError("bytes");
  const info=validImageHeader(bytes);
  if(info.width*info.height>MAX_IMAGE_PIXELS)throw new AssetCapacityError("pixels");
  return info;
}

function validImageHeader(bytes:Uint8Array):ImageHeader {
  const info=imageHeader(bytes);
  if(!info)throw invalid("支持 PNG、JPEG、WebP、AVIF、GIF、BMP 和 SVG 图片。");
  if(!Number.isSafeInteger(info.width)||!Number.isSafeInteger(info.height)||info.width<=0||info.height<=0)throw invalid();
  return info;
}
export function inspectBoardImage(bytes:Uint8Array):ImageHeader {
  checkAssetSize(bytes.length);
  const info=validImageHeader(bytes);
  if(info.width*info.height>MAX_BOARD_IMAGE_PIXELS)throw new AssetLimitError("pixels");
  return info;
}

export function animatedAssetIds(assets:readonly AssetPayload[]):Id[]{
  return assets.filter(({meta,bytes})=>["image/gif","image/webp","image/avif"].includes(meta.mime)&&inspectBoardImage(bytes).animated).map(item=>item.meta.id);
}

export function metadataMatches(meta:ImageAsset,header:ImageHeader):boolean {
  return meta.mime===header.mime &&
    (meta.pixelWidth===header.width&&meta.pixelHeight===header.height ||
     (header.mime!==SVG_MIME&&meta.pixelWidth===header.height&&meta.pixelHeight===header.width)); // EXIF orientation can swap axes
}
export const assetByteLimit=(meta:BoardAsset)=>isImageAsset(meta)?MAX_BOARD_ASSET_BYTES:Math.min(meta.byteLength,MAX_BOARD_ASSET_BYTES);
export function sameAssetMetadata(a:BoardAsset,b:BoardAsset):boolean{
  if(a.mime!==b.mime)return false;
  if(!isImageAsset(a)&&!isImageAsset(b))return a.byteLength===b.byteLength;
  return isImageAsset(a)&&isImageAsset(b)&&a.pixelWidth===b.pixelWidth&&a.pixelHeight===b.pixelHeight;
}
export function assertAsset(meta:BoardAsset,bytes:Uint8Array):ImageHeader|undefined {
  if(isImageAsset(meta)){
    const header=inspectBoardImage(bytes);
    if(!metadataMatches(meta,header))throw invalid("图片数据与项目清单不一致。");
    return header;
  }else if(bytes.length!==meta.byteLength||bytes.length>MAX_BOARD_ASSET_BYTES)throw new Error("附件数据与项目清单不一致。");
}

export function releaseObjectAssets(doc:BoardDocument,removed:ReadonlySet<Id>):Patch[]{
  const unused=new Set<Id>();
  for(const id of removed)for(const asset of objectAssetIds(doc.objects[id]))unused.add(asset);
  if(!unused.size)return [];
  excludeReferencedAssets(unused,Object.values(doc.objects),doc.componentDefinitions,{objects:removed});
  return [...unused].map(id=>({op:"removeAsset",id}));
}

/** Original immutable bytes are separate from the board, undo snapshots and decoder cache. */
export class AssetVault {
  private data=new Map<Id,AssetPayload>();
  private animated=new Set<Id>();
  private bytes=0;
  private version=0;
  private expanded=false;
  constructor(initial:Iterable<AssetPayload>=[]){
    for(const item of initial)this.restore(item);
  }
  get largeAssets(){return this.expanded;}
  allowLargeAssets(){this.expanded=true;}
  inspectImage(bytes:Uint8Array){
    const info=inspectBoardImage(bytes);
    this.checkImageLimit(info,bytes.length);
    return info;
  }
  private checkImageLimit(info:ImageHeader,size:number){
    if(this.expanded)return;
    if(size>MAX_IMAGE_BYTES)throw new AssetCapacityError("bytes");
    if(info.width*info.height>MAX_IMAGE_PIXELS)throw new AssetCapacityError("pixels");
  }
  /** Consume an editor-private codec result. Never detach imported files or shared history buffers. */
  static takeProjectAssets(items:readonly AssetPayload[]){
    const vault=new AssetVault();
    for(const item of items)vault.store(item,false,"take");
    return vault;
  }
  /** A planned transaction can share immutable payloads, never the live resource index. */
  forkForPlan(){
    const fork=new AssetVault();
    fork.data=new Map(this.data);
    fork.animated=new Set(this.animated);
    fork.bytes=this.bytes;
    fork.expanded=this.expanded;
    return fork;
  }
  get revision(){return this.version;}
  get byteLength(){return this.bytes;}
  assetByteLength(id:Id){return this.data.get(id)?.bytes.byteLength??0;}
  /** Count each current resource once, excluding originals retained only for undo. */
  activeByteLength(active:BoardDocument["assets"]){
    let current=0;
    for(const id of Object.keys(active))current+=this.assetByteLength(id);
    return current;
  }
  get hasAnimations(){return this.animated.size>0;}
  isAnimated(id:Id){return this.animated.has(id);}
  assetIds():readonly Id[]{return [...this.data.keys()];}
  metadata(id:Id):BoardAsset|undefined{return this.data.get(id)?.meta;}
  get(id:Id):AssetPayload|undefined {
    const item=this.data.get(id);
    return item && {meta:item.meta,bytes:item.bytes.slice()};
  }
  /** A synchronized revision restores validated resources without changing local import consent. */
  restore(item:AssetPayload){return this.store(item,false,"copy");}
  add<T extends BoardAsset>(item:AssetPayload<T>, reuse=false):T {
    return this.store(item,reuse,"add");
  }
  private store<T extends BoardAsset>(item:AssetPayload<T>,reuse:boolean,mode:"add"|"copy"|"take"):T {
    const header=assertAsset(item.meta,item.bytes);
    if(reuse){
      for(const old of this.data.values()){
        if(sameAssetMetadata(old.meta,item.meta)&&equalBytes(old.bytes,item.bytes))return old.meta as T;
      }
    }
    if(this.data.has(item.meta.id))throw invalid("重复的图片资产 ID。");
    const total=this.bytes+item.bytes.length;
    checkAssetSize(total);
    // Restoring originals is not an import. Only charge new, distinct payloads.
    if(mode==="add"&&!this.expanded){
      if(header)this.checkImageLimit(header,item.bytes.length);
      if(total>MAX_TOTAL_ASSET_BYTES)throw new AssetCapacityError();
    }
    const meta:T=Object.freeze({...item.meta});
    if(header?.animated)this.animated.add(meta.id);
    const {buffer,byteLength}=item.bytes;
    const bytes=mode==="take"&&buffer instanceof ArrayBuffer&&byteLength===buffer.byteLength&&typeof buffer.transfer==="function"?
      new Uint8Array(buffer.transfer()):new Uint8Array(item.bytes);
    this.data.set(meta.id,{meta,bytes});this.bytes+=byteLength;this.version++;return meta;
  }
  capture(doc:BoardDocument):ReadonlyMap<Id,Uint8Array> {
    return this.captureSnapshot(doc)();
  }
  /** Pin the original assets while a save runs, even if editing releases them from the vault. */
  captureSnapshot(doc:BoardDocument):()=>ReadonlyMap<Id,Uint8Array>{
    const selected=new Map<Id,Uint8Array>();
    for(const id of Object.keys(doc.assets)){
      const item=this.data.get(id);
      if(!item)throw invalid("画板中的资源原始数据缺失。");
      selected.set(id,item.bytes);
    }
    return ()=>{
      const owned=new Map<Id,Uint8Array>();
      for(const [id,bytes] of selected)owned.set(id,new Uint8Array(bytes));
      return owned;
    };
  }
  capacityMessage(error:AssetCapacityError,active:BoardDocument["assets"]):string {
    if(error.reason!=="total")return error.message;
    const current=this.activeByteLength(active);
    const retained=this.bytes-current,mib=(size:number)=>Math.round(size/(1024*1024)*10)/10;
    if(!retained)return error.message+"请移除不需要的图片或附件后保存并重开画板。";
    return error.message+"当前画板使用 "+mib(current)+" MiB，撤销与重做保留 "+mib(retained)+
      " MiB。保存并重开画板可释放历史资源。";
  }
  retain(ids:ReadonlySet<Id>):void {
    for(const [id,item] of this.data){
      if(!ids.has(id)){this.bytes-=item.bytes.length;this.data.delete(id);this.animated.delete(id);this.version++;}
    }
  }
}
