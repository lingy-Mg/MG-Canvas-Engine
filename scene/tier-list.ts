import type {TierEntry} from "../core/tier-list.ts";
import {center} from "../core/similarity.ts";
import {worldToLocal,type Point} from "../core/geometry.ts";
import {tierLayout,type TierCard,type TierRect,type TierSlot} from "../features/tier-list.ts";
import {textRows} from "../features/text-layout.ts";
import {contrastInk} from "../platform/theme.ts";
import type {DrawGroup,Primitive} from "./board.ts";
import {placeTopics,topicPlacement} from "./topic-placement.ts";
import {sceneLanguage} from "./language.ts";

type Colors=readonly [string,string];
const ink:Colors=["#222630","#fafafa"],muted:Colors=["#646b78","#b6bbc6"];
const paper:Colors=["#ffffff","#27282d"],track:Colors=["#f2f4f7","#33353c"],edge:Colors=["#dce0e6","#474a53"];
const accent:Colors=["#ff6000","#ff792f"];
const solid=(color:string):Colors=>[color,color];

export type TierDrag={card:TierCard;from:TierSlot;point?:Point;to?:TierSlot};

/** The list, the drop indicator and pointer picking use the same card-local slots. */
export function tierPrimitives(card:TierCard,drag?:TierDrag){
  const out:Primitive[]=[],layout=tierLayout(card),{rows,unit:u,settings,add,images,pad,gap}=layout;
  const en=sceneLanguage==="en",media=new Map(card.content.media?.map(m=>[m.path,m]));
  const at=(x:number,y:number)=>({x:card.at.x+x,y:card.at.y+y});
  const box=(r:TierRect)=>({at:at(r.x,r.y),width:r.w,height:r.h,rotation:0});
  function rect(r:TierRect,colors:Colors,radius=8,line?:Colors,editorOnly?:true){
    out.push({kind:"box",shape:"rect",box:box(r),radius:radius*u,fill:colors[0],darkFill:colors[1],
      stroke:line?.[0]??colors[0],darkStroke:line?.[1]??colors[1],strokeWidth:line?u:0,editorOnly});
  }
  function text(r:TierRect,value:string,size:number,weight:number,color:Colors,lines=1,editorOnly?:true,align:"left"|"center"="center"){
    const font=size*u,maxWidth=r.w-8*u;
    const parts=textRows(value,maxWidth,font,{maxLines:lines});
    parts.forEach((part,i)=>out.push({kind:"text",text:part,at:at(r.x+(align==="left"?4*u:r.w/2),
      r.y+r.h/2+(i-(parts.length-1)/2)*font*1.18),size:font,weight,color:color[0],darkColor:color[1],maxWidth,align,editorOnly}));
  }
  function tile(r:TierRect,entry:TierEntry,active=false){
    const image=entry.image&&media.get(entry.image);
    if(!image||entry.text||active)rect(r,paper,7,active?accent:edge);
    if(image&&image.width&&image.height){
      const unit=Math.min(u,r.h/36,r.w/36);
      const caption=entry.text?16*unit:0;
      const padding=caption||active?6*unit:0;
      const scale=Math.min((r.w-padding)/image.width,(r.h-caption-padding)/image.height);
      const w=image.width*scale,h=image.height*scale;
      out.push({kind:"image",assetId:image.assetId,shadow:false,
        box:box({x:r.x+(r.w-w)/2,y:r.y+(r.h-h-caption)/2,w,h})});
      if(caption)text({...r,y:r.y+r.h-caption-2*unit,h:caption},entry.text,12*unit/u,500,ink);
    }else text(r,entry.text,14,600,ink,2);
  }
  if(drag?.point){
    const source=rows[drag.from.row],origin=source.slot(drag.from.index),p=worldToLocal(drag.point,card);
    if(drag.to){
      const {row,index}=drag.to,target=rows[row],end=index>0&&index===target.items.length;
      const slot=target.slot(end?index-1:index);
      rect({...target.box,x:target.label.x+target.label.w+gap,w:target.box.w-target.label.w-gap},
        ["#ff60001c","#ff944026"],8,accent);
      rect({x:slot.x+(end?slot.w+gap/2:-gap/2)-1.5*u,y:slot.y,w:3*u,h:slot.h},accent,1.5);
    }
    tile({...origin,x:p.x-origin.w/2,y:p.y-origin.h/2},source.items[drag.from.index],true);
    return out;
  }

  // The title remains part of the artwork. Buttons and empty-state instructions do not.
  text({x:pad,y:0,w:images.x-pad-gap,h:layout.header},card.label||(en?"Tier list":"分档榜单"),21,700,ink,1,undefined,"left");
  rect(images,accent,8,undefined,true);
  text(images,en?"+ Images":"＋ 添加图片",14,600,solid("#171614"),1,true);
  rect(add,track,8,undefined,true);
  text(add,en?"+ Text":"添加文字",14,600,ink,1,true);
  rect(settings,track,8,undefined,true);
  text(settings,en?"Edit tiers":"分档设置",14,600,ink,1,true);
  for(const {box:area,label,slot,tier,items} of rows){
    const content={...area,x:layout.left,w:area.w-label.w-gap};
    rect(content,track);
    rect(label,tier?solid(tier.color):track);
    text(label,tier?.name??(en?"Unranked":"待排"),tier?18:15,700,tier?solid(contrastInk(tier.color)):muted,2);
    items.forEach((entry,i)=>tile(slot(i),entry));
    if(!items.length){
      if(tier)text({...content,x:content.x+content.w-44*u,w:44*u},"＋",19,400,muted,1,true);
      else text(content,en?"Add text or images, then drag to rank":"添加文字或图片，拖到上方分档",14,500,muted,1,true);
    }
  }
  return out;
}

export function tierPreview(group:DrawGroup,drag:TierDrag):DrawGroup{
  const {card}=drag,local=topicPlacement(group)?.local??group;
  const preview={...local,items:[...local.items,...tierPrimitives(card,drag)]};
  return card.rotation?placeTopics(preview,center(card),{rotation:card.rotation,scale:1},center(card)):preview;
}
