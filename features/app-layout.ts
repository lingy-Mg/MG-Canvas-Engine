import {isId,type BoardDocument,type BoardObject} from "../core/document.ts";
import {incident} from "../core/connection-index.ts";
import {groupUnit,selectionGroupOf} from "../core/flow-groups.ts";
import type {Point,Rect} from "../core/geometry.ts";
import {buildScene,mergeBounds,type Scene} from "../scene/board.ts";
import {moveObjects,planMove} from "../session/transform.ts";
import {appMembers} from "./app-package.ts";
import {isComponent} from "./components.ts";

type Available=(id:string)=>boolean;
type Args=Record<string,unknown>;
type Unit={id:string;members:Set<string>};
type Box={x:number;y:number;width:number;height:number};
const fail=(text:string):never=>{throw new Error(text);};
function integer(value:unknown,fallback:number,field:string,min=Number.MIN_SAFE_INTEGER,max=Number.MAX_SAFE_INTEGER){
  if(value===undefined)return fallback;
  if(typeof value!=="number"||!Number.isSafeInteger(value)||value<min||value>max)return fail(field+" 需要范围内的整数");
  return value;
}
function dimensions(bounds:Rect):Box{
  const x=Math.floor(bounds.min.x),y=Math.floor(bounds.min.y);
  return {x,y,width:Math.ceil(bounds.max.x)-x,height:Math.ceil(bounds.max.y)-y};
}
function measure(scene:Scene){
  const index=new Map(scene.map(g=>[g.id,g.bounds]));
  return (members:Iterable<string>)=>{
    let bounds:Rect|undefined;
    for(const id of members){
      const b=index.get(id);
      if(b)bounds=mergeBounds(bounds,b);
    }
    if(!bounds)return fail("组件没有可用的画布范围");
    return dimensions(bounds);
  };
}

// Project overlapping objects onto a single axis, then scan the sorted
// intervals once. This also works at negative coordinates and on crowded boards.
function clearSpace(doc:BoardDocument,scene:Scene,skip:Set<string>,box:Box,gap:number,direction?:unknown){
  const blockers:Rect[]=[];
  for(const {id,bounds} of scene){
    const item=doc.objects[id];
    if(!skip.has(id)&&item.kind!=="section"&&item.kind!=="connector")blockers.push(bounds);
  }
  function scan(axis:"x"|"y"){
    const cross=axis==="x"?"y":"x";
    const length=axis==="x"?box.width:box.height,span=axis==="x"?box.height:box.width;
    const rows=blockers.filter(b=>b.max[cross]+gap>box[cross]&&b.min[cross]<box[cross]+span+gap&&b.max[axis]+gap>box[axis])
      .sort((a,b)=>a.min[axis]-b.min[axis]);
    let start=box[axis];
    for(const b of rows){
      if(b.min[axis]>=start+length+gap)break;
      start=Math.max(start,Math.ceil(b.max[axis]+gap));
    }
    return start-box[axis];
  }
  const dx=direction==="down"?Infinity:scan("x"),dy=direction==="right"||!dx?Infinity:scan("y");
  const x=box.x+(dx<=dy?dx:0),y=box.y+(dy<dx?dy:0);
  if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y))return fail("无法为组件找到有效的空位");
  return {x,y,shifted:x!==box.x||y!==box.y};
}

/** Templates made of plain objects use their visual bounds as an anchor. */
export function fragmentPosition(doc:BoardDocument,members:BoardDocument,point?:{x:number;y:number}){
  const measured=measure(buildScene(members))(members.order);
  const target=point??clearSpace(doc,buildScene(doc),new Set(),measured,24);
  return {x:target.x,y:target.y,delta:{x:target.x-measured.x,y:target.y-measured.y}};
}

/** Find a position for an app copy. The public coordinate is the owner
 * button's origin, even when another member extends above or to its left. */
export function placeApp(doc:BoardDocument,op:Args,available:Available,template?:BoardDocument){
  const source=template??doc;
  const {id,direction="right"}=op;
  if(!isId(id)||!isComponent(source.objects[id]))return fail("请指定应用主按钮");
  if(direction!=="right"&&direction!=="down")return fail("放置方向需要 right 或 down");
  const gap=integer(op.gap,24,"gap",0,2000);
  const ids=template?.order??appMembers(doc,id,available,op.members),scene=buildScene(doc);
  const box=measure(template?buildScene(template):scene)(ids),at=(source.objects[id] as {at:Point}).at;
  const x=integer(op.x,at.x+(direction==="right"?box.width+gap:0),"x");
  const y=integer(op.y,at.y+(direction==="down"?box.height+gap:0),"y");
  const position=clearSpace(doc,scene,new Set(),{...box,x:box.x+x-at.x,y:box.y+y-at.y},gap,direction);
  return {x:position.x-box.x+at.x,y:position.y-box.y+at.y,shifted:position.shifted};
}

function isApp(item:BoardObject){
  return isComponent(item)&&item.interaction.kind==="button"&&
    /^(?:\s|\/\/[^\n]*\n)*(?:app|instance)\b/.test(item.interaction.script??"");
}

/** A selected owner takes precedence over its selected inputs. Mere links
 * from a regular, standalone control never drag the linked data along. */
function unitsFor(doc:BoardDocument,ids:string[],available:Available){
  const units:Unit[]=[],expanded=new Set<string>();
  for(const id of ids){
    if(!isComponent(doc.objects[id]))fail("只能排列独立组件或应用主按钮 · "+id);
    const group=selectionGroupOf(doc,id);
    if(expanded.has(group??id))continue;
    expanded.add(group??id);
    const members=new Set(group?groupUnit(doc,group):[id]);
    let owner:string|undefined;
    for(const key of members){
      if(!available(key))fail("不能移动锁定或隐藏的组件 · "+key);
      if(!owner&&isApp(doc.objects[key])){
        owner=key;
        for(const child of appMembers(doc,key,available))members.add(child);
      }
    }
    const unit={id:owner??id,members};
    let insert=units.length,contained=false;
    for(let i=units.length-1;i>=0;i--){
      const earlier=units[i].members;
      let overlap=0;
      for(const key of members)if(earlier.has(key))overlap++;
      if(!overlap)continue;
      if(overlap===members.size){contained=true;break;}
      if(overlap!==earlier.size)fail("两套应用共用同一对象，不能分开排列");
      insert=i;units.splice(i,1);
    }
    if(!contained)units.splice(insert,0,unit);
  }
  return units;
}

export function layoutApps(doc:BoardDocument,op:Args,available:Available){
  const {ids,layout="grid",align="start",avoid=true}=op;
  if(!Array.isArray(ids)||!ids.length||ids.length>100||!ids.every(isId)||new Set(ids).size!==ids.length)
    return fail("请选择 1 至 100 个不同的组件 ID");
  if(layout!=="row"&&layout!=="column"&&layout!=="grid")return fail("排列方式需要 row、column 或 grid");
  if(align!=="start"&&align!=="center"&&align!=="end")return fail("对齐方式需要 start、center 或 end");
  if(typeof avoid!=="boolean")return fail("avoid 必须为布尔值");
  if(layout!=="grid"&&op.columns!==undefined)return fail("只有网格排列可指定列数");
  const gap=integer(op.gap,24,"gap",0,2000);
  const units=unitsFor(doc,ids,available),count=units.length;
  const moved=new Set(units.flatMap(u=>[...u.members]));
  if(moved.size>1000)fail("一次排列最多包含 1000 个对象");
  const columns=layout==="row"?count:layout==="column"?1:
    Math.min(count,integer(op.columns,Math.ceil(Math.sqrt(count)),"columns",1,100));
  const rows=Math.ceil(count/columns);
  const scene=buildScene(doc,undefined,avoid?undefined:[...moved]),bounds=measure(scene);
  const cell=units.map(u=>bounds(u.members));
  const colWidth=Array(columns).fill(0),rowHeight=Array(rows).fill(0);
  for(const [i,b] of cell.entries()){
    const col=i%columns,row=Math.floor(i/columns);
    colWidth[col]=Math.max(colWidth[col],b.width);rowHeight[row]=Math.max(rowHeight[row],b.height);
  }
  function offsets(sizes:number[]){
    let total=0;
    const start=sizes.map(n=>{const at=total;total+=n+gap;return at;});
    return {start,length:total-gap};
  }
  const horizontal=offsets(colWidth),vertical=offsets(rowHeight);
  const box={x:integer(op.x,Math.min(...cell.map(b=>b.x)),"x"),y:integer(op.y,Math.min(...cell.map(b=>b.y)),"y"),
    width:horizontal.length,height:vertical.length};
  const position=avoid?clearSpace(doc,scene,moved,box,gap):{x:box.x,y:box.y,shifted:false};
  const alignBy=(remaining:number)=>align==="start"?0:align==="end"?remaining:Math.floor(remaining/2);
  const changes=new Map<string,BoardObject>(),translations=new Map<string,Point>();
  const frames=cell.map((b,i)=>{
    const col=i%columns,row=Math.floor(i/columns);
    const x=position.x+horizontal.start[col]+alignBy(colWidth[col]-b.width);
    const y=position.y+vertical.start[row]+alignBy(rowHeight[row]-b.height);
    if(!Number.isSafeInteger(x+b.width)||!Number.isSafeInteger(y+b.height))fail("排列超出世界坐标范围");
    const delta={x:x-b.x,y:y-b.y};
    if(delta.x||delta.y){
      const plan=planMove(doc,units[i].members);
      for(const key of units[i].members)translations.set(key,delta);
      for(const [key,item] of moveObjects(plan,delta))changes.set(key,item);
    }
    return {...b,x,y,id:units[i].id};
  });
  translatePins();
  return {objects:[...changes.values()],ids:units.map(u=>u.id),count,columns,rows,...box,...position,frames};

  // Remote anchors and manual world pins stay fixed. Internal pins travel
  // exactly once, including connections between units shifted by the same delta.
  function translatePins(){
    const links=incident(doc),affected=new Set(translations.keys());
    for(const id of affected)for(const lineId of links.get(id)??[]){
      if(!available(lineId))fail("关联连线已锁定或隐藏 · "+lineId);
      affected.add(lineId);
      const line=doc.objects[lineId];
      if(line.kind!=="connector"||line.from.kind!=="anchor"||line.to.kind!=="anchor"||translations.has(lineId))continue;
      const a=translations.get(line.from.objectId),b=translations.get(line.to.objectId);
      if(a&&b&&a.x===b.x&&a.y===b.y){
        translations.set(lineId,a);
        if(line.waypoints.length)for(const [key,item] of moveObjects({movers:[],connectors:[line]},a))changes.set(key,item);
      }
    }
  }
}
