import {allocateId} from "../core/id.ts";
import type {BoardDocument,BoardObject,Connector} from "../core/document.ts";
import {flowGroupOf,groupUnit} from "../core/flow-groups.ts";
import type {Transaction} from "../core/history.ts";
import type {Interaction,Reference} from "../core/interactions.ts";
import {shapePreset,newConnector,withFlowNodeLabel} from "./flow.ts";
import {newCard} from "./card-content.ts";
import {createSection} from "./sections.ts";
import {initialMindMap,planTopicAddition,planTopicMove,withMindLayout,withTopicInput} from "./mindmap.ts";
import type {Lookup} from "./interaction-values.ts";
import {applyWrites,lookup} from "./interaction-edits.ts";
import type {Write} from "./interaction-edits.ts";
import {ownerId,replaceEntry,topicOf} from "./interaction-entries.ts";
import {scriptInputs,bindingsOf,contextFor} from "./interaction-programs.ts";
import {runProgram} from "./interaction-script.ts";
import type {Program,Inputs,CommandArg,Scalar,Runtime} from "./interaction-script.ts";
import {blankTable,gridCommand} from "./interaction-table.ts";
import type {Handle,ScriptArgs} from "./interaction-table.ts";
import {planRecords} from "./interaction-records.ts";
import {linkField} from "./interaction-links.ts";
import {catalog,isCreation,isQuery} from "./interaction-catalog.ts";
export type BoardPlanner=(prior:Transaction,operations:readonly unknown[])=>Transaction;
export type ViewIntent={name:string;ref:Reference};
export type ScriptPlan={tx:Transaction;writes:Write[];details:string[];views:ViewIntent[];units:number;reads:number;fields:number};
const fail=(msg:string):never=>{throw new Error(msg);};
const safeNum=(x:CommandArg)=>typeof x==="number"&&Number.isSafeInteger(x)?x:fail("需要整数");
function params(args:CommandArg[],handles:Map<string,Handle>):ScriptArgs{
  return {
    size:args.length,
    handle:i=>{
      const x=args[i];
      return x&&typeof x==="object"&&handles.get(x.ref)||fail("需要已绑定的引用");
    },
    num:i=>safeNum(args[i]),
    coord:i=>typeof args[i]==="number"&&Number.isFinite(args[i])?args[i]:fail("需要有限坐标或角度"),
    str:i=>typeof args[i]==="string"?args[i]:fail("需要文字"),
    value:i=>args[i]&&typeof args[i]==="object"?fail("需要值"):args[i] as Scalar
  };
}
const tableOp=/^(table|range|row|column)\.|^style\.reset$/;
function endpoint(item:BoardObject,portId:"east"|"west"){
  if(item.kind!=="shape")throw new Error("请选择两个图形节点");
  return {kind:"anchor" as const,objectId:item.id,portId};
}
function route(v:string):Connector["routing"]{
  return v==="straight"||v==="orthogonal"||v==="curve"?v:fail("无效连线路线");
}

/** Evaluate a worker-compiled, bounded program against a private object overlay.
 * No editor or resources are exposed to the language. */
export function planCommands(doc:BoardDocument,key:string,c:Interaction,program:Program,available:(id:string)=>boolean,
  native:BoardPlanner,inputs:Inputs=contextFor(c,lookup(doc)),automatic=false,base:Lookup=lookup(doc),deferWrites=false):ScriptPlan{
  const items=new Map<string,BoardObject>(),removed=new Set<string>(),created=new Set<string>();
  const get=(id:string)=>removed.has(id)?undefined:items.get(id)??base(id);
  const handles=new Map<string,Handle>(),outputs={...c.outputs},views:ViewIntent[]=[],details:string[]=[],ops:unknown[]=[];
  const writes:Write[]=[],touched=new Set<string>();
  let reads=0,fields=0,units=0,changedOutput=false;
  function touch(read:number,count=0){
    if((reads+=read)>10000)fail("单次脚本最多检查 10000 格");
    if((fields+=count)>256)fail("单次操作最多写入 256 个字段");
  }
  const access=(r:Reference)=>{
    const obj=get(r.id);
    if(!obj||r.lost||!created.has(r.id)&&!available(r.id))throw new Error("引用已删除、锁定或隐藏 · "+r.id);
    if(r.topicId&&(obj.kind!=="mindmap"||!obj.topics[r.topicId]))fail("主题引用已失效");
    return obj;
  };
  for(const [name,ref] of Object.entries(bindingsOf(c))){access(ref);handles.set(name,{ref});}
  function put(item:BoardObject){
    if(removed.has(item.id))fail("不能操作已删除的对象");
    if(!created.has(item.id)){
      access({id:item.id});
      if(flowGroupOf(doc,item.id))fail("请先选择整个组合进行操作");
    }
    items.set(item.id,item);touched.add(item.id);
  }
  function create(item:BoardObject,topicId?:string):Handle{
    if(get(item.id)||removed.has(item.id))fail("新对象编号冲突");
    created.add(item.id);put(item);
    return {ref:{id:item.id,...(topicId?{topicId}:{})}};
  }
  function run(name:Parameters<Runtime["call"]>[0],a:ScriptArgs):Handle|Scalar|undefined{
    switch(name){
      case "shape.create":{
        const kind=a.size>3?a.str(3):"rect";
        if(!["rect","triangle","diamond"].includes(kind))fail("图形应为 rect、diamond 或 triangle");
        const at={x:a.coord(1),y:a.coord(2)};
        return create({...withFlowNodeLabel(shapePreset(kind==="triangle"?"triangle":kind==="diamond"?"decision":"process",at),a.str(0)),at});
      }
      case "text.create":return create({id:allocateId("text"),kind:"text",at:{x:a.coord(1),y:a.coord(2)},text:a.str(0),
        width:208,height:44,rotation:0,fontSize:16,align:"left",color:"#334155"});
      case "card.create":return create(newCard("sticky",{x:a.coord(1),y:a.coord(2)},a.str(0)));
      case "section.create":return create({...createSection({at:{x:a.coord(1),y:a.coord(2)},width:a.coord(3),height:a.coord(4)}),title:a.str(0)});
      case "map.create":{
        const root=allocateId("topic"),map=initialMindMap({x:a.coord(1),y:a.coord(2)},allocateId("map"),root);
        return create(withTopicInput(map,root,a.str(0),true),root);
      }
      case "table.create":{
        const rows=a.num(0),cols=a.num(1);
        const table=blankTable(rows,cols,a.coord(2),a.coord(3));touch(rows*cols);return create(table);
      }
      case "group.create":{
        const group=allocateId("group"),members=[a.handle(0).ref.id,a.handle(1).ref.id];
        ops.push({op:"groupObjects",groupId:group,members});return {group,ref:{id:members[0]}};
      }
    }
    const first=a.handle(0),ref=first.ref,item=access(ref),id=item.id;
    if(name.startsWith("view.")){views.push({ref,name});return;}
    if(["table.bind","table.unbind","table.tasks","table.nodes","table.records","table.map","table.match","tree.bind"].includes(name)){
      const flag=(i:number)=>a.size<=i||a.value(i)===true?true:a.value(i)===false?false:fail("请用布尔值指定是否双向");
      const end=(i:number)=>a.size>i?a.num(i)-1:undefined;
      const initial={cell:ref,field:"text" as const,mode:"both" as const};
      const op=planRecords(get,id=>created.has(id)||available(id),name==="table.bind"?
        {...initial,action:"bind",task:a.handle(1).ref,field:linkField(a.str(2)),mode:flag(3)?"both":"read"}:
        name==="table.unbind"?{...initial,action:a.size>1&&flag(1)?"restore":"unlink"}:
        name==="tree.bind"?{...initial,action:"tree",field:linkField(a.str(1)),mode:flag(2)?"both":"read"}:
        name==="table.nodes"?{...initial,action:"nodes",x:a.coord(1),y:a.coord(2),end:end(3)}:
        name==="table.map"?{...initial,action:"column",keyCol:a.num(1)-1,field:linkField(a.str(2)),mode:flag(3)?"both":"read",end:end(4)}:
        name==="table.match"?{...initial,action:"match",task:a.handle(1).ref,keyCol:a.num(2)-1,field:linkField(a.str(3)),mode:flag(4)?"both":"read",end:end(5)}:
        {...initial,action:name==="table.tasks"?"tasks":"records",task:a.handle(1).ref,end:end(2)});
      touch(op.reads,op.changes.length);units+=Math.max(0,op.units-1);
      for(const row of op.staged.values())if(!get(row.id))create(row);else put(row);
      details.push("涉及 "+op.changes.length+" 个单元格 · 新增 "+op.units+" 项");
      return;
    }
    if(tableOp.test(name)){
      if(item.kind!=="table")throw new Error("目标不是表格");
      return gridCommand(name,item,a,{touch,put});
    }
    if(name.startsWith("topic.")||name==="map.layout"){
      if(item.kind!=="mindmap"||!ref.topicId||ref.columnId)throw new Error("请选择脑图主题");
      const topicId=ref.topicId,topic=item.topics[topicId];
      switch(name){
        case "topic.create":{
          const child=allocateId("topic"),plan=planTopicAddition(item,topicId,"child",child);
          if(!plan)throw new Error("无法添加主题");
          put(withTopicInput(plan.map,child,a.str(1),true));return {ref:{id,topicId:child}};
        }
        case "topic.fold":{
          const collapsed=a.value(1);
          if(typeof collapsed!=="boolean")throw new Error("折叠需要布尔值");
          put({...item,topics:{...item.topics,[topicId]:{...topic,collapsed}}});return;
        }
        case "topic.move":{
          const parent=a.handle(1).ref;
          if(parent.id!==id||!parent.topicId)throw new Error("请选择同一张图内的父主题");
          put(planTopicMove(item,topicId,{target:parent.topicId,place:"child"})??fail("不能移入自身或后代"));return;
        }
        case "topic.remove":{
          const pending=[topicId];
          for(let i=0;i<pending.length;i++){
            if(pending.length>64)fail("子树超过删除上限");
            pending.push(...item.topics[pending[i]].childIds);
          }
          units+=pending.length-1;
          details.push("将删除 "+pending.length+" 个主题");
          ops.push({op:"deleteTopic",id,topicId});return;
        }
        case "map.layout":put(withMindLayout(item,a.str(1))??fail("无效的布局"));return;
      }
    }
    if(ref.row!==undefined||ref.topicId&&!(item.kind==="mindmap"&&item.rootId===ref.topicId))fail("请对元素本身操作");
    switch(name){
      case "link.create":{
        const target=access(a.handle(1).ref);
        return create({...newConnector(endpoint(item,"east"),endpoint(target,"west"),"orthogonal"),label:a.size===3?a.str(2):""});
      }
      case "link.reconnect":case "link.route":{
        if(item.kind!=="connector")throw new Error("请选择连线");
        const from=name==="link.route"?item.from:endpoint(access(a.handle(1).ref),"east");
        const to=name==="link.route"?item.to:endpoint(access(a.handle(2).ref),"west");
        const routing=name==="link.route"?route(a.str(1)):item.routing;
        const {portCurve,autoPorts,...rest}=item;
        put({...rest,from,to,routing,waypoints:[]});return;
      }
      case "element.move":{
        const at={x:a.coord(1),y:a.coord(2)};
        if(item.kind==="mindmap")put({...item,origin:at});
        else if("at" in item)put({...item,at});
        else fail("连线请修改端点");
        return;
      }
      case "element.resize":{
        if(!("width" in item))throw new Error("对象没有可写尺寸");
        put({...item,width:a.coord(1),height:a.coord(2)});return;
      }
      case "element.rotate":{
        if(!("rotation" in item)||item.kind==="section"||item.kind==="attachment")throw new Error("对象不支持旋转");
        put({...item,rotation:a.coord(1)*Math.PI/180});return;
      }
      case "element.duplicate":{
        if(!("at" in item))throw new Error("请选择可独立复制的元素");
        const {interaction,...data}=item;
        return create({...data,id:allocateId(item.kind),at:{x:item.at.x+a.coord(1),y:item.at.y+a.coord(2)}});
      }
      case "element.remove":{
        if(touched.has(id)||id===ownerId(key)||flowGroupOf(doc,id))fail("不能删除当前入口、组成员或本次已修改的元素");
        removed.add(id);ops.push({op:"remove",id});return;
      }
      case "element.order":{
        const where=a.str(1);
        if(where!=="front"&&where!=="back")fail("层级应为 front 或 back");
        ops.push({op:"arrange",command:where==="front"?"front":"back",ids:[id]});return;
      }
      case "layout.arrange":ops.push({op:"arrange",ids:[id,a.handle(1).ref.id],command:a.str(2)});return;
      case "group.move":case "group.release":{
        const groupId=first.group??flowGroupOf(doc,id);
        if(!groupId||!first.group&&groupUnit(doc,groupId).some(k=>!available(k)))fail("请选择未受保护的组合");
        ops.push(name==="group.move"?{op:"transformGroup",groupId,dx:a.coord(1),dy:a.coord(2)}:{op:"ungroup",groupId});return;
      }
    }
    return fail("命令不适用于当前对象 · "+name);
  }
  const runtime:Runtime={
    call(name,args,out){
      const creating=isCreation(name),readonly=isQuery(name);
      if(!readonly&&++units>(automatic?8:64))fail("结构操作超出上限");
      if(automatic&&!readonly&&(!creating||c.retain!=="reuse"||!out||name==="group.create"))
        fail("自动操作仅支持命名、可复用的创建结果");
      const a=params(args,handles);
      for(const arg of args)if(arg&&typeof arg==="object")access(handles.get(arg.ref)!.ref);
      const prior=out&&creating&&Object.hasOwn(outputs,out)?outputs[out]:undefined;
      if(prior&&c.retain==="stop")fail("输出已存在 · "+out);
      let result:Handle|Scalar|undefined;
      if(prior){
        const item=access(prior);
        const axis=name==="table.append"?"row":name==="column.append"?"col":undefined;
        const expected=name==="map.create"||name==="topic.create"?"mindmap":axis?"table":
          name==="link.create"?"connector":name==="card.create"?"shape":
          name==="element.duplicate"?access(a.handle(0).ref).kind:name.split(".")[0];
        if(expected!==item.kind||(axis||name==="topic.create")&&prior.id!==a.handle(0).ref.id||
          Boolean(axis)!==(prior.row!==undefined)||(expected==="mindmap")!==!!prior.topicId)
          fail("保存的创建结果与当前命令不匹配 · "+out);
        result={ref:prior,axis};
      }else result=run(name,a);
      details.push(catalog[name].help+" · "+name+"("+args.map(x=>x&&typeof x==="object"?x.ref:String(x??"").slice(0,60)).join(", ")+")"+(prior?" · 复用":""));
      if(result&&typeof result==="object"){
        if(out){
          handles.set(out,result);
          if(c.retain&&creating&&!prior&&!result.group){
            outputs[out]=result.ref;changedOutput=true;
          }
        }
        if(result.group)return {};
        return scriptInputs(get,{result:result.ref},true).result;
      }
      return result;
    },
    write(intent){
      const handle=handles.get(intent.alias);
      if(!handle||handle.axis||handle.end||handle.group)throw new Error("写入需要明确的元素或单元格");
      const {ref}=handle;access(ref);touch(0,1);touched.add(ref.id);
      writes.push({target:ref,field:intent.field,value:intent.value});
    }
  };
  runProgram(program,inputs,runtime);
  if(!deferWrites)for(const value of applyWrites(get,writes).values())put(value);
  if(changedOutput){
    const item=get(ownerId(key));
    if(item)put(replaceEntry(item,topicOf(key),{...c,outputs}));
  }
  const tx=native({label:"执行画板脚本",patches:Array.from(items.values(),value=>({op:"putObject" as const,value}))},ops);
  if(tx.patches.length>256||units>(automatic?8:64))throw new Error("本次操作影响的对象过多");
  return {tx,writes,details,views,units,reads,fields};
}
