import type {BoardObject,CardObject} from "../core/document.ts";
import type {Tier,TierEntry,TierList} from "../core/tier-list.ts";
import {gridDimensions} from "../core/grid-metrics.ts";
import {gridPoint,worldToLocal,type Point} from "../core/geometry.ts";

export type TierCard=CardObject&{content:{kind:"tier";ranking:TierList}};
export const isTierCard=(item:BoardObject|undefined):item is TierCard=>item?.kind==="shape"&&item.content?.kind==="tier";
export const initialTierBox=gridDimensions(30,22),minimumTierBox={width:320,height:264};
export const tierColors=["#ff8177","#ffb365","#ffda6b","#b6e38b","#7fd6c0","#91cafa","#b8aff4","#f4a8ce"];
const names=["夯","顶级","人上人","NPC","拉完了"];
export function tierPreset(letters=false,previous?:TierList):TierList{
  const tiers=(letters?["S","A","B","C","D"]:names).map((name,i)=>({
    name,color:tierColors[i],items:previous?.tiers[i]?.items??[],
  }));
  return {...previous,tiers,pool:previous?[...previous.pool,...previous.tiers.slice(tiers.length).flatMap(t=>t.items)]:[]};
}

export function removeTier(list:TierList,index:number):TierList{
  const removed=list.tiers[index];
  if(list.tiers.length===1||!removed)return list;
  return {...list,tiers:list.tiers.filter(t=>t!==removed),pool:[...list.pool,...removed.items]};
}

// Row indices follow the visible order. The pool is always the last row.
export type TierSlot={row:number;index:number};
export const tierRows=({tiers,pool}:TierList)=>[...tiers.map(t=>t.items),pool];
export function changeTierItems(list:TierList,to:TierSlot,entries:readonly TierEntry[],from?:TierSlot):TierList{
  const rows=tierRows(list),row=rows[to.row];
  if(!row||to.index<0||to.index>row.length||from&&!rows[from.row]?.[from.index])return list;
  const index=to.index-(from?.row===to.row&&from.index<to.index?1:0);
  if(from?.row===to.row&&index===from.index&&entries.length===1&&entries[0]===row[index])return list;
  if(from)rows[from.row]=rows[from.row].filter((_,i)=>i!==from.index);
  const next=rows[to.row].slice();
  next.splice(index,0,...entries);
  rows[to.row]=next;
  return {...list,tiers:list.tiers.map((tier,i)=>tier.items===rows[i]?tier:{...tier,items:rows[i]}),pool:rows[list.tiers.length]};
}
export function moveTierItem(list:TierList,from:TierSlot,to:TierSlot){
  const entry=tierRows(list)[from.row]?.[from.index];
  return entry?changeTierItems(list,to,[entry],from):list;
}
export function tierImages(list:TierList){
  return new Set(tierRows(list).flatMap(row=>row.flatMap(entry=>entry.image?[entry.image]:[])));
}

function grid(width:number,list:TierList){
  const scale=Math.min(1,width/480),columns=Math.max(1,Math.floor((width/scale-136)/80));
  // Pack percentage widths before converting to world coordinates. A tall tile only grows its own line.
  let total=0;
  const rows=tierRows(list).map(items=>{
    let x=0,line={top:0,height:1};
    const cells=items.map(item=>{
      const size=item.image?item.size??list.imageSize??100:100;
      if(x+size>columns*100){line={top:line.top+line.height,height:1};x=0;}
      line.height=Math.max(line.height,size/100);
      const cell={x:x/100,size:size/100,line};
      x+=size;
      return cell;
    });
    const height=line.top+line.height;
    total+=height;
    return {items,cells,height};
  });
  return {scale,columns,rows,total};
}
export function minimumTierHeight(width:number,list:TierList){
  const {scale,total}=grid(width,list);
  return Math.ceil((68+46*total)*scale);
}

/** Growing and shrinking the row count keeps the top edge in place, including after rotation. */
export function withRanking(card:TierCard,ranking:TierList):TierCard{
  if(card.content.ranking===ranking)return card;
  const {total,scale}=grid(card.width,card.content.ranking),next=grid(card.width,ranking);
  // Reserve enough height for square thumbnails when starting a list with pictures.
  const pictures=!tierRows(card.content.ranking).some(row=>row.length)&&tierImages(ranking).size>0;
  const pitch=Math.max(pictures?92*scale:0,(card.height-68*scale)/total);
  const height=Math.max(minimumTierHeight(card.width,ranking),Math.round(68*scale+pitch*next.total));
  const dy=(height-card.height)/2;
  const at=dy?gridPoint({x:card.at.x-dy*Math.sin(card.rotation),y:card.at.y+dy*(Math.cos(card.rotation)-1)}):card.at;
  return {...card,height,at,content:{...card.content,ranking}};
}

export type TierRect={x:number;y:number;w:number;h:number};
export type TierAction={kind:"settings";row?:number}|{kind:"add";row:number}|{kind:"edit";slot:TierSlot}|{kind:"images"};
export function tierLayout(card:TierCard){
  const {width,height}=card,list=card.content.ranking;
  const {scale,columns,rows:packed,total}=grid(width,list);
  const u=Math.min(scale,height/(68+46*total)),pad=12*u,gap=6*u,header=56*u;
  const pitch=(height-header-pad)/total,unit=Math.min(u,pitch/60);
  const labelWidth=98*scale,left=pad+labelWidth+gap,step=(width-pad-left-gap)/columns;
  const settings={x:width-pad-92*u,y:12*u,w:92*u,h:32*u};
  const add={...settings,x:settings.x-100*u};
  const images={...settings,x:add.x-108*u,w:100*u};
  let y=header;
  const rows=packed.map(({items,cells,height},row)=>{
    const box={x:pad,y,w:width-pad*2,h:height*pitch-gap};
    const label={...box,w:labelWidth};
    const slot=(index:number)=>{
      const {x,size,line}=cells[index]??{x:0,size:1,line:{top:0,height:1}};
      const h=(pitch-3*gap)*size;
      return {x:left+gap+x*step,y:box.y+(line.top+line.height/2)*pitch-(gap+h)/2,w:step*size-gap,h};
    };
    y+=pitch*height;
    return {box,label,slot,cells,items,tier:list.tiers[row] as Tier|undefined};
  });
  return {rows,header,settings,add,images,pad,gap,unit,columns,step,pitch,left};
}
function inside(p:Point,r:TierRect){
  return p.x>=r.x&&p.x<=r.x+r.w&&p.y>=r.y&&p.y<=r.y+r.h;
}
export function tierHit(card:TierCard,world:Point):TierAction|undefined{
  const p=worldToLocal(world,card),layout=tierLayout(card),pool=layout.rows.length-1;
  if(inside(p,layout.settings))return {kind:"settings"};
  if(inside(p,layout.images))return {kind:"images"};
  if(inside(p,layout.add))return {kind:"add",row:pool};
  for(const [row,{label,box,items,slot}] of layout.rows.entries()){
    if(!inside(p,box))continue;
    if(inside(p,label)&&row!==pool)return {kind:"settings",row};
    const index=items.findIndex((_,i)=>inside(p,slot(i)));
    if(index>=0)return {kind:"edit",slot:{row,index}};
    if(row===pool||!items.length&&p.x>box.x+box.w-44*layout.unit)return {kind:"add",row};
  }
}
export function tierDrop(card:TierCard,world:Point):TierSlot|undefined{
  const p=worldToLocal(world,card),{rows,pitch,gap}=tierLayout(card);
  if(p.x<0||p.x>card.width)return;
  const row=rows.findIndex(({box})=>p.y>=box.y&&p.y<box.y+box.h+gap);
  if(row<0)return;
  const {cells,slot,box}=rows[row],y=(p.y-box.y)/pitch;
  const index=cells.findIndex(({line},i)=>{
    if(y<line.top)return true;
    if(y>=line.top+line.height)return false;
    const r=slot(i);
    return p.x<r.x+r.w/2;
  });
  return {row,index:index<0?cells.length:index};
}
