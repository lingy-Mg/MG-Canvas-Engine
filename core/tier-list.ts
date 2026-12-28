import type {CardMedia} from "./card.ts";

export type TierEntry=Readonly<{text:string;image?:string;size?:number}>;
export type Tier=Readonly<{name:string;color:string;items:readonly TierEntry[]}>;
export type TierList=Readonly<{tiers:readonly Tier[];pool:readonly TierEntry[];imageSize?:number}>;
export const MAX_TIERS=12,MAX_TIER_ITEMS=256,MAX_TIER_NAME=24,MAX_TIER_TEXT=80;

export const MIN_TIER_IMAGE_SIZE=50,MAX_TIER_IMAGE_SIZE=200;
const validSize=(size:unknown)=>size===undefined||typeof size==="number"&&Number.isInteger(size)&&size>=MIN_TIER_IMAGE_SIZE&&size<=MAX_TIER_IMAGE_SIZE;
const line=(value:unknown,max:number):value is string=>typeof value==="string"&&value.length<=max&&!/[\r\n]/.test(value);
const fields=(value:unknown,keys:string[]):value is Record<string,unknown>=>
  !!value&&typeof value==="object"&&!Array.isArray(value)&&Object.keys(value).every(key=>keys.includes(key));

/** Each image refers to a local media path, so remapping asset IDs never changes a ranking. */
export function validTierList(value:unknown,media?:readonly CardMedia[]):value is TierList{
  if(!fields(value,["tiers","pool","imageSize"])||!validSize(value.imageSize)||
    !Array.isArray(value.tiers)||!value.tiers.length||value.tiers.length>MAX_TIERS)return false;
  if(media?.some(m=>!m.width))return false;
  const paths=new Set(media?.map(m=>m.path)),used=new Set<string>();
  let count=0;
  function entries(items:unknown){
    if(!Array.isArray(items)||(count+=items.length)>MAX_TIER_ITEMS)return false;
    return items.every(item=>{
      if(!fields(item,["text","image","size"])||!line(item.text,MAX_TIER_TEXT)||!validSize(item.size))return false;
      if(item.image===undefined)return item.size===undefined&&!!item.text.trim();
      if(typeof item.image!=="string"||!paths.has(item.image))return false;
      used.add(item.image);
      return true;
    });
  }
  return entries(value.pool)&&value.tiers.every(t=>fields(t,["name","color","items"])&&
    line(t.name,MAX_TIER_NAME)&&!!t.name.trim()&&typeof t.color==="string"&&/^#[\da-f]{6}$/i.test(t.color)&&entries(t.items))&&
    used.size===paths.size;
}
