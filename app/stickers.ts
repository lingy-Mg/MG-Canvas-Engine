import {allocateId} from "../core/id.ts";
import {inspectImage,MAX_IMAGE_BYTES} from "../features/image-assets.ts";
import {stickerName,stickerSets,type PresetId,type StickerSet,type UploadedSticker} from "../features/sticker-library.ts";
import {tr,language} from "./i18n.ts";
import {decodeBrowserImage,releaseBitmap} from "./image-cache.ts";
import {stickerArt} from "./sticker-art.ts";

export type Sticker={id:string;name:string;preview:Blob;hash?:string;size:number;words?:boolean;keywords?:string};
export type StickerChoice={sticker:Sticker;group:StickerSet};
const sharedArt={done:"check",thanks:"cup",question:"cloud",idea:"bulb"} as const;
// The preset list and caption translations are finite. Never retain uploads
// or object URLs here. The mounting image owns its URL and revokes it.
const previews=new Map<string,Blob>();

// Only the bundled illustrations and translated preset labels enter these SVGs.
// Uploaded files and editable names are never interpreted as markup.
function illustration(id:PresetId,caption?:string){
  const cacheKey=caption?language()+":"+id+":"+caption:id;
  const existing=previews.get(cacheKey);
  if(existing)return existing;
  const key=id in sharedArt?sharedArt[id as keyof typeof sharedArt]:id as keyof typeof stickerArt;
  const art=stickerArt[key];
  let body:string=art;
  if(caption){
    const size=language()==="en"?Math.min(32,Math.floor(212/caption.length)):caption.length===4?30:caption.length===3?32:35;
    const text=caption.replaceAll("&","&amp;").replaceAll("<","&lt;");
    body=`<g transform="translate(14 -3) scale(.825)">${art}</g>
      <text x="80" y="144" text-anchor="middle" fill="#2a2136" stroke="#fff" stroke-width="11"
        stroke-linejoin="round" paint-order="stroke fill" font-family="Noto Sans SC,Microsoft YaHei,sans-serif"
        font-weight="900" font-size="${size}" transform="rotate(-3 80 130)">${text}</text>`;
  }
  const preview=new Blob([`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="-5 -5 170 170">
    <defs><filter id="edge" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="1.8" stdDeviation="1.5" flood-color="#261532" flood-opacity=".2"/></filter></defs>
    <g filter="url(#edge)">${body}</g></svg>`],{type:"image/svg+xml"});
  previews.set(cacheKey,preview);
  return preview;
}

export function builtInStickers(withWords:boolean):StickerChoice[]{
  const labels:Record<PresetId,string>={
    thumb:tr("点赞"),star:tr("五角星"),smile:tr("笑脸"),heart:tr("喜欢"),cat:tr("期待"),cloud:tr("疑惑"),
    tear:tr("感动"),check:tr("完成"),book:tr("书本"),flower:tr("小花"),cup:tr("咖啡"),bulb:tr("灵感"),
    letter:tr("收到"),confirm:tr("待确认"),sand:tr("进行中"),done:tr("已完成"),revise:tr("请修改"),block:tr("卡住了"),
    alarm:tr("快到期"),thanks:tr("辛苦了"),marker:tr("划重点"),question:tr("有疑问"),idea:tr("想通了"),
    memo:tr("记笔记"),mistake:tr("易错点"),flashcards:tr("待复习"),again:tr("再练一次"),graduate:tr("掌握了"),
  };
  const tags:Partial<Record<PresetId,string>>={
    thumb:"大拇指 赞同 好棒 yes like",heart:"爱心 爱 heart",smile:"开心 橘子 happy",letter:"确认 邮件 ok",
    done:"完成 成功 通过 对勾 done",alarm:"截止 提醒 时间 紧急 deadline",sand:"等待 沙漏 waiting",revise:"批注 铅笔 修改 edit",
    thanks:"感谢 咖啡 coffee",question:"不懂 问题 疑惑 help",marker:"荧光笔 重要 标记 important",idea:"灵感 灯泡 懂了 bulb",
    mistake:"错题 错误 error",graduate:"学会了 毕业 完成 passed",star:"星星 收藏 投票 vote",
  };
  return (Object.keys(stickerSets) as StickerSet[]).flatMap(group=>stickerSets[group].map(id=>{
    const words=withWords&&group!=="faces",name=labels[id],preview=illustration(id,words?name:undefined);
    return {group,sticker:{id,name,keywords:tags[id],words,preview,size:preview.size}};
  }));
}
export const stickerAccept="image/png,image/jpeg,image/webp";
export async function prepareSticker(file:File,signal:AbortSignal,id=allocateId("upload")):Promise<UploadedSticker>{
  if(file.size>MAX_IMAGE_BYTES)throw new Error(tr("每张贴画不能超过 8 MiB"));
  const bytes=new Uint8Array(await file.arrayBuffer());
  signal.throwIfAborted();
  const header=inspectImage(bytes);
  if(!["image/png","image/jpeg","image/webp"].includes(header.mime)||header.animated)
    throw new Error(tr("请选择静态 PNG、JPG 或 WebP 图片"));
  const digest=globalThis.crypto?.subtle&&await crypto.subtle.digest("SHA-256",bytes);
  const hash=digest?Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,"0")).join(""):allocateId("local");
  const {width,height,handle}=await decodeBrowserImage(bytes,header,{signal});
  try{
    const scale=Math.min(1,240/Math.max(width,height)),thumb=document.createElement("canvas");
    thumb.width=Math.max(1,Math.round(width*scale));thumb.height=Math.max(1,Math.round(height*scale));
    const ctx=thumb.getContext("2d");
    if(!ctx)throw new Error(tr("无法创建贴画预览"));
    ctx.drawImage(handle,0,0,thumb.width,thumb.height);
    const preview=await new Promise<Blob>((resolve,reject)=>thumb.toBlob(value=>value?resolve(value):
      reject(new Error(tr("无法创建贴画预览"))),"image/webp",.92));
    signal.throwIfAborted();
    return {id,name:stickerName(file.name.replace(/\.[^.]*$/,""))||tr("贴画"),preview,hash,size:file.size};
  }finally{releaseBitmap(handle);}
}
