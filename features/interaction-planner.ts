import {bindCell} from "../core/binding-keys.ts";
import {hostRequest} from "./interaction-host.ts";
import type {HostRequest} from "./interaction-host.ts";
import {arrow,flag,bindControl,chain,fromCoordinates,newControl,schedule,withOptions} from "./interaction-tools.ts";
import {setPredecessor} from "./task-dependencies.ts";
import {allocateId} from "../core/id.ts";
import type {BoardDocument,BoardObject,Connector,MindMap} from "../core/document.ts";
import {flowGroupOf,groupUnit} from "../core/flow-groups.ts";
import type {Transaction} from "../core/history.ts";
import type {CellLink,Interaction,Reference} from "../core/interactions.ts";
import {drawingEdit,port,shiftDrawing,wrapSection} from "./interaction-drawing.ts";
import {shapePreset,newConnector,withFlowNodeLabel,free,DEFAULT_FLOW_ROUTE} from "./flow.ts";
import {documentEdit,fromDocument,toCard} from "./interaction-document.ts";
import {newCard} from "./card-content.ts";
import {createSection} from "./sections.ts";
import {initialMindMap,parentIndex,planTopicAddition,planTopicMove,withMindLayout,withTopicInput} from "./mindmap.ts";
import type {Lookup} from "./interaction-values.ts";
import {cellLocation,readField} from "./interaction-values.ts";
import {applyWrites,countWrites,lookup} from "./interaction-edits.ts";
import type {Write} from "./interaction-edits.ts";
import {entry,ownerId,replaceEntry,topicOf} from "./interaction-entries.ts";
import {scriptInputs,bindingsOf,contextFor} from "./interaction-programs.ts";
import {runProgram} from "./interaction-script.ts";
import type {Program,Inputs,CommandArg,Scalar,Runtime} from "./interaction-script.ts";
import {blankTable,gridCommand,recordRows,bounds,members} from "./interaction-table.ts";
import type {Handle,ScriptArgs} from "./interaction-table.ts";
import {planRecords,recordRequest,reconcile,differences} from "./interaction-records.ts";
import {TaskLinks} from "./interaction-links.ts";
import {referenceKey} from "./interaction-dependencies.ts";
import {catalog,isCreation,isQuery,checkScope} from "./interaction-catalog.ts";
export type BoardPlanner=(prior:Transaction,operations:readonly unknown[])=>Transaction;
export type ViewIntent={name:string;ref:Reference;ids?:string[];query?:string;range?:ReturnType<typeof bounds>};
export type ScriptPlan={request?:HostRequest;tx:Transaction;generated:CellLink[];writes:Write[];rangeWrites:Write[];details:string[];views:ViewIntent[];units:number;reads:number;fields:number};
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

export type PlanningOptions={
  linkReader?:TaskLinks;inputs?:Inputs;automatic?:boolean;base?:Lookup;deferWrites?:boolean;
  clicked?:Reference;selection?:(id:string)=>import("./table.ts").CellRange|undefined;
};
/** Evaluate a worker-compiled, bounded program against a private object overlay.
 * No editor or resources are exposed to the language. */
export function planCommands(doc:BoardDocument,key:string,c:Interaction,program:Program,available:(id:string)=>boolean,
  native:BoardPlanner,options:PlanningOptions={}):ScriptPlan{
  const {automatic,base=lookup(doc),deferWrites,clicked,selection}=options;
  const inputs=options.inputs??contextFor(c,base);
  let request:HostRequest|undefined,locks:Set<string>|undefined,bindings:Map<string,Set<string>>|undefined;
  function* objects(){
    for(const id of doc.order){
      const item=get(id);
      if(item)yield item;
    }
    for(const id of created)yield get(id)!;
  }
  const indexed=new Map<NonNullable<Interaction["links"]>,Map<number,Map<number,Reference>>>();
  let indexedCells=0;
  const removedTopics=new Set<string>();
  const items=new Map<string,BoardObject>(),removed=new Set<string>(),created=new Set<string>();
  const get=(id:string)=>removed.has(id)?undefined:items.get(id)??base(id);
  const handles=new Map<string,Handle>(),outputs={...c.outputs},views:ViewIntent[]=[],details:string[]=[],ops:unknown[]=[];
  const generated:CellLink[]=[],reconciled:Write[]=[],writes:Write[]=[],touched=new Set<string>();
  let reads=0,fields=0,units=0,changedOutput=false;
  let currentLine=0;
  const rangeEdits=new Map<string,{ref:Reference;line:number}>(),writeLines=new Map<Write,number>();
  function record(ref:Reference){rangeEdits.set(referenceKey(ref),{ref,line:currentLine});}
  let characters=0;
  function documentBudget(chars:number,additional=0){
    if(chars>12000||(characters+=chars)>48000)fail("单篇文档最多 12000 字，一次脚本累计处理 48000 字");
    if((units+=additional)>(automatic?8:64))fail("导入的主题超过操作上限");
  }
  const selections=new Map<ViewIntent,Handle>();
  function touch(read:number,count=0){
    if((reads+=read)>10000)fail("单次脚本最多检查 10000 格");
    if((fields+=count)>256)fail("单次操作最多写入 256 个字段");
  }
  const access=(r:Reference)=>{
    const obj=get(r.id);
    if(!obj||r.lost||!created.has(r.id)&&!available(r.id))throw new Error("引用已删除、锁定或隐藏 · "+r.id);
    if(r.topicId&&(obj.kind!=="mindmap"||!obj.topics[r.topicId]||removedTopics.has(r.id+"/"+r.topicId)))fail("主题引用已失效");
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
      case "board.request":request=hostRequest(a.str(0));details.push(request.caption+" · 需要单独确认");return;
      case "task.create":case "control.create":return create(newControl(get,a,name==="task.create"));
      case "section.wrap":return create(wrapSection(a,access));
      case "line.create":{
        const line=newConnector(free({x:a.coord(0),y:a.coord(1)}),free({x:a.coord(2),y:a.coord(3)}),"straight");
        return create(a.size>4?arrow(line,a.str(4)):line);
      }
      case "shape.create":{
        const kind=a.size>3?a.str(3):"rect";
        if(!["rect","triangle","diamond"].includes(kind))fail("图形应为 rect、diamond 或 triangle");
        const at={x:a.coord(1),y:a.coord(2)};
        return create({...withFlowNodeLabel(shapePreset(kind==="triangle"?"triangle":kind==="diamond"?"decision":"process",at),a.str(0)),at});
      }
      case "text.create":return create({id:allocateId("text"),kind:"text",at:{x:a.coord(1),y:a.coord(2)},text:a.str(0),
        width:208,height:44,rotation:0,fontSize:16,align:"left",color:"#334155"});
      case "document.create":{
        const text=a.str(0),width=a.size>3?a.coord(3):undefined;
        if(width!==undefined&&width<1)fail("文档宽度须为正数");
        documentBudget(text.length);
        return create(newCard("markdown",{x:a.coord(1),y:a.coord(2)},text,undefined,width));
      }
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
        const group=allocateId("group"),members=Array.from({length:a.size},(_,i)=>a.handle(i).ref.id);
        ops.push({op:"groupObjects",groupId:group,members});return {group,ref:{id:members[0]}};
      }
    }
    return runTarget(name,a);
  }

  function runTarget(name:Parameters<Runtime["call"]>[0],a:ScriptArgs):Handle|Scalar|undefined{
    const first=a.handle(0),ref=first.ref,item=access(ref),id=item.id;
    if(name.startsWith("view."))return queueView();
    switch(name){
      case "document.fromBranch":case "card.fromText":return create(toCard(item,a,documentBudget,name==="card.fromText"));
      case "map.fromDocument":{
        const map=fromDocument(item,a,documentBudget);
        return create(map,map.rootId);
      }
      case "attachment.save":
        if(item.kind!=="attachment")fail("请选择附件");
        request=hostRequest("attachment.save",id);details.push(request.caption+" · "+id);return;
      case "element.lock":
        if(ref.row!==undefined||ref.topicId&&(item.kind!=="mindmap"||item.rootId!==ref.topicId)||flowGroupOf(doc,id))fail("请选择独立元素");
        details.push("锁定 · "+(readField(get,ref,"text")||id).slice(0,60));
        (locks??=new Set(doc.layerLocks?.ids)).add(id);return;
      case "path.create":case "ink.create":return create(fromCoordinates(item,first,a,name==="ink.create",touch));
      case "control.bind":put(bindControl(item,a.handle(1).ref,a.str(2),get));return;
      case "layout.flow":{
        const ids=Array.from({length:a.size},(_,i)=>a.handle(i).ref.id);
        ops.push({op:"layoutFlow",ids});return;
      }
      case "control.source":case "control.options":put(withOptions(item,a.handle(1),get,touch,name==="control.source"));return;
      case "link.arrow":put(arrow(item,a.str(1)));return;
      case "task.after":case "task.unlink":case "gantt.schedule":case "gantt.resolve":
        return scheduleTasks();
    }
    return runTableCommands();

    function scheduleTasks():undefined {
      if(name==="task.after"||name==="task.unlink"){
        put(setPredecessor(get,ref,name==="task.after"?a.handle(1).ref:undefined,a.size>2?a.num(2):0));
        return;
      }
      if(item.kind!=="mindmap"||!ref.topicId)throw new Error("请选择脑图分支");
      const batch=schedule(item,ref.topicId,get,a,name==="gantt.resolve");
      touch(0,batch.length);writes.push(...batch);touched.add(id);return;
    }

    function runTableCommands():Handle|Scalar|undefined {
      switch(name){
        case "table.connect":return connectRows();
        case "table.clicked":case "table.selection":return tableSelection();
        case "table.linked":return linkedTask();
        case "table.pull":case "table.push":return syncRange();
      }
      const requestForRecords=recordRequest(name,a);
      if(requestForRecords)return mapRecords(requestForRecords);
        if(tableOp.test(name)){
        if(item.kind!=="table")throw new Error("目标不是表格");
        return gridCommand(name,item,a,{touch,put,get,details,record:automatic?undefined:record});
      }
      return editDrawing();
    }

    function queueView():undefined {
      if(name==="view.focus"&&(!item.interaction||!["form","select","radio","multi","text","textarea","number","range","date","dates","variable"].includes(item.interaction.kind)))fail("请选择输入控件");
      if(name==="view.outline"&&!ref.topicId)fail("请选择脑图主题");
      const intent:ViewIntent={ref,name};
      if(name==="view.outline"&&a.size>1)intent.query=a.str(1);
      if(name==="view.select"&&a.size>1)intent.ids=Array.from({length:a.size},(_,i)=>a.handle(i).ref.id);
      if(name==="view.range")selections.set(intent,first);
      views.push(intent);return;
    }

    function connectRows():undefined {
      if(item.kind!=="table")throw new Error("请选择生成节点的标题列");
      const {rows,col}=recordRows(item,first,a.size>1?a.num(1)-1:undefined);
      const pairs=chain(item,rows,col,objects(),touch);
      units+=Math.max(0,pairs.length-1);
      if(units>64)fail("连线操作超过 64 项");
      for(const [from,to] of pairs)create(newConnector(endpoint(access(from),"east"),endpoint(access(to),"west"),"orthogonal"));
      return;
    }

    function tableSelection(){
      const t=base(id);
      if(t?.kind!=="table")throw new Error("请选择表格");
      if(name==="table.clicked"){
        if(clicked?.id!==id||clicked.row===undefined||clicked.col===undefined)throw new Error("请点击本表格中的单元格");
        return {ref:bindCell(t,clicked.row,clicked.col)};
      }
      const range=selection?.(id);
      if(!range)throw new Error("请先选中本表格的范围");
      return {ref:bindCell(t,range.anchor.row,range.anchor.col),end:bindCell(t,range.focus.row,range.focus.col)};
    }

    function linkedTask(){
      const links=item.interaction?.links;
      touch(1);
      if(!links)throw new Error("单元格没有绑定目标");
      let target=options.linkReader?.lookup(ref,links)?.task;
      if(!target){
        let index=indexed.get(links);
        if(!index){
          if((indexedCells+=links.length)>10000)fail("单次脚本最多建立 10000 个映射索引");
          indexed.set(links,index=new Map());
          for(const l of links)if(!l.cell.lost&&l.cell.row!==undefined){
            let cols=index.get(l.cell.row);
            if(!cols)index.set(l.cell.row,cols=new Map());
            cols.set(l.cell.col!,l.task);
          }
        }
        target=index.get(ref.row!)?.get(ref.col!);
      }
      if(!target)throw new Error("单元格没有绑定目标");
      access(target);return {ref:target};
    }

    function syncRange():undefined {
      if(item.kind!=="table")throw new Error("请选择表格区域");
      const scope=members(item,first),rows=new Set(scope.rows.map(i=>item.bindingKeys?.rows[i]??i));
      const cols=new Set(scope.cols.map(i=>item.bindingKeys?.cols[i]??i)),links=item.interaction?.links??[];
      touch(links.length);
      const selected=links.filter(l=>rows.has(l.cell.row!)&&cols.has(l.cell.col!));
      if(selected.some(l=>l.cell.lost||l.task.lost||!created.has(l.task.id)&&!available(l.task.id)))fail("请先修复范围内失效、隐藏或锁定的绑定");
      const dirty=differences(get,selected);
      const batch=reconcile(get,id=>created.has(id)||available(id),new Map(dirty.map(l=>[l,name==="table.pull"?"task":"cell"])));
      touch(0,batch.fields);reconciled.push(...batch.inputs);
      for(const l of dirty)record(l.cell);
      for(const value of batch.staged.values())put(value);
      details.push("范围内 "+selected.length+" 个绑定 · 核对 "+dirty.length+" 个差异");
      return;
    }

    function mapRecords(requestForRecords:NonNullable<ReturnType<typeof recordRequest>>):undefined {
      if(item.kind==="table"&&["tasks","nodes","column","match"].includes(requestForRecords.action)){
        const {rows,col}=recordRows(item,first,requestForRecords.end);
        requestForRecords.cell=bindCell(item,rows[0],col);
        requestForRecords.rows=rows;
        details.push(item.id+" · 第 "+(col+1)+" 列 · 处理行 "+rows.map(r=>r+1).join("、"));
      }
      const op=planRecords(get,id=>created.has(id)||available(id),requestForRecords);
      touch(op.reads,op.changes.length);units+=Math.max(0,op.units-1);
      bindings??=new Map();
      let refs=bindings.get(id);
      if(!refs)bindings.set(id,refs=new Set());
      for(const change of op.changes)refs.add(referenceKey(change.cell));
      for(const row of op.staged.values())if(!get(row.id))create(row);else put(row);
      generated.push(...op.generated);
      details.push("涉及 "+op.changes.length+" 个单元格 · 新增 "+op.units+" 项"+
        (op.reused||op.empty?" · 复用 "+op.reused+" · 值不同 "+op.changed+" · 跳过空行 "+op.empty:""));
      return;
    }

    function editDrawing():Handle|Scalar|undefined {
      if(name==="link.create"||name==="link.reconnect"){
        const i=name==="link.create"?0:1,from=a.handle(i).ref,to=a.handle(i+1).ref;
        const start=port(access(from),from,a.size>3?a.str(3):"east");
        const end=port(access(to),to,a.size>4?a.str(4):"west");
        if(!i)return create({...newConnector(start,end,"orthogonal"),label:a.size>=3?a.str(2):""});
        if(item.kind!=="connector")throw new Error("请选择连线");
        const {autoPorts,unedited,...rest}=item;
        put({...rest,from:start,to:end});return;
      }
      const document=documentEdit(name,item,a,documentBudget);
      if(document){put(document);return;}
      const drawing=drawingEdit(name,item,a,access,doc);
      if(drawing){put(drawing);return;}
      if(name.startsWith("topic.")||name==="map.layout"){
        if(item.kind!=="mindmap"||!ref.topicId)throw new Error("请选择脑图主题");
        return editTopic(item,ref.topicId);
      }
      return editElement();
    }

    function editTopic(item:MindMap,topicId:string):Handle|Scalar|undefined {
      const topic=item.topics[topicId];
      switch(name){
        case "topic.create":{
          const where=a.size>2?a.str(2):"child";
          if(!["child","before","after"].includes(where))fail("位置应为 child、before 或 after");
          const child=allocateId("topic"),plan=planTopicAddition(item,topicId,where==="child"?"child":where==="before"?"sibling-before":"sibling",child);
          if(!plan)throw new Error("无法添加主题");
          put(withTopicInput(plan.map,child,a.str(1),true));return {ref:{id,topicId:child}};
        }
        case "topic.parent":case "topic.sibling":case "topic.child":case "topic.find":
          return relatedTopic(item,topicId);
        case "topic.fold":{
          const collapsed=a.value(1);
          if(typeof collapsed!=="boolean")throw new Error("折叠需要布尔值");
          put({...item,topics:{...item.topics,[topicId]:{...topic,collapsed}}});return;
        }
        case "topic.side":ops.push({op:"setBranchSide",id,topicId,side:a.str(1)});return;
        case "topic.move":{
          const parent=a.handle(1).ref;
          if(parent.id!==id||!parent.topicId)throw new Error("请选择同一张图内的父主题");
          const place=a.size>2?a.str(2):"child";
          if(place!=="before"&&place!=="after"&&place!=="child")throw new Error("位置应为 child、before 或 after");
          put(planTopicMove(item,topicId,{target:parent.topicId,place})??fail("不能移入自身或后代"));return;
        }
        case "topic.remove":return removeBranch(item,topicId);
        case "map.layout":put(withMindLayout(item,a.str(1))??fail("无效的布局"));return;
      }
      return editElement();
    }

    function relatedTopic(item:MindMap,topicId:string){
      const topic=item.topics[topicId];
      let hit:string|undefined;
      if(name==="topic.parent")hit=parentIndex(item).get(topicId);
      else if(name==="topic.sibling"){
        const parent=parentIndex(item).get(topicId),ids=parent?item.topics[parent].childIds:[];
        touch(ids.length);
        hit=ids[ids.indexOf(topicId)+a.num(1)];
      }
      else if(name==="topic.child")hit=topic.childIds[a.num(1)-1];
      else{
        const field=a.size>2?a.str(2):"text",text=a.str(1);
        if(field!=="text"&&field!=="note")throw new Error("可查找 text 或 note");
        const queue=[topicId];
        for(let i=0;i<queue.length;i++){
          touch(1);
          const t=item.topics[queue[i]];
          if(t[field]===text){
            if(hit)fail("主题匹配不唯一");
            hit=t.id;
          }
          if(queue.length+t.childIds.length>10000)fail("搜索超过 10000 个主题");
          queue.push(...t.childIds);
        }
      }
      const ref={id,topicId:hit??fail("没有匹配的主题")};
      access(ref);return {ref};
    }

    function removeBranch(item:MindMap,topicId:string):undefined {
      const pending=[topicId];
      for(let i=0;i<pending.length;i++){
        if(pending.length>64)fail("子树超过删除上限");
        pending.push(...item.topics[pending[i]].childIds);
      }
      const original=base(id);
      for(const child of pending){
        const topicKey=id+"/"+child;
        if(key===topicKey||removedTopics.has(topicKey)||original?.kind!=="mindmap"||!original.topics[child]||
          writes.some(w=>w.target.id===id&&w.target.topicId===child))fail("不能删除当前入口、本次新增、已删除或已更新的主题");
        removedTopics.add(topicKey);
      }
      units+=pending.length-1;
      details.push("将删除 "+pending.length+" 个主题");
      ops.push({op:"deleteTopic",id,topicId});return;
    }

    function editElement():Handle|Scalar|undefined {
      if(ref.row!==undefined||ref.topicId&&!(item.kind==="mindmap"&&item.rootId===ref.topicId))fail("请对元素本身操作");
      switch(name){
        case "link.route":{
          if(item.kind!=="connector")throw new Error("请选择连线");
          const routing=a.str(1)==="auto"?(item.from.kind==="anchor"&&item.from.portId?DEFAULT_FLOW_ROUTE:"straight"):route(a.str(1));
          const {portCurve,unedited,...rest}=item;
          if(routing!==item.routing)put({...rest,routing,...(routing==="curve"?{portCurve:true as const}:{})});
          return;
        }
        case "element.shift":{
          const moved=shiftDrawing(doc,a,access,get,items.values(),touch);
          units+=Math.max(0,moved.size-1);
          for(const obj of moved.values())put(obj);
          return;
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
        case "element.duplicate":return duplicateElement();
        case "element.remove":{
          if(touched.has(id)||id===ownerId(key)||flowGroupOf(doc,id))fail("不能删除当前入口、组成员或本次已修改的元素");
          if(item.kind==="mindmap")units+=Object.keys(item.topics).length-1;
          removed.add(id);ops.push({op:"remove",id});return;
        }
        default:return arrangeElement();
      }
    }

    function duplicateElement(){
      if(!("at" in item))throw new Error("请选择可独立复制的元素");
      const {interaction,...data}=item;
      const copy=flag(a,3);
      if(copy&&(interaction?.script||interaction?.effects||interaction?.links||interaction?.hotspots||interaction?.kind==="hotspot"))
        fail("只能保留基本控件绑定，复杂联动请在工作台复制并审核");
      return create({...data,...(copy&&interaction?{interaction}:{}),id:allocateId(item.kind),at:{x:item.at.x+a.coord(1),y:item.at.y+a.coord(2)}});
    }

    function arrangeElement(){
      switch(name){
        case "element.order":{
          const where=a.str(1);
          if(!["front","back","forward","backward"].includes(where))fail("层级应为 front、back、forward 或 backward");
          ops.push({op:"arrange",command:where,ids:[id]});return;
        }
        case "layout.arrange":{
          const ids=[id,a.handle(1).ref.id,...Array.from({length:a.size-3},(_,i)=>a.handle(i+3).ref.id)];
          const command=a.str(2);
          if(command.startsWith("distribute-")&&ids.length<3)fail("等距分布至少需要三个元素");
          ops.push({op:"arrange",ids,command});return;
        }
        case "group.move":case "group.release":{
          const groupId=first.group??flowGroupOf(doc,id);
          if(!groupId||!first.group&&groupUnit(doc,groupId).some(k=>!available(k)))fail("请选择未受保护的组合");
          ops.push(name==="group.move"?{op:"transformGroup",groupId,dx:a.coord(1),dy:a.coord(2)}:{op:"ungroup",groupId});return;
        }
      }
      return fail("命令不适用于当前对象 · "+name);
    }
  }

  function reuseOutput(name:Parameters<Runtime["call"]>[0],a:ScriptArgs,prior:Reference,out?:string):Handle {
    const item=access(prior);
    const axis=name==="table.append"?"row":name==="column.append"?"col":undefined;
    const expected=name==="map.create"||name==="map.fromDocument"||name==="topic.create"?"mindmap":axis?"table":
      name==="link.create"||name==="line.create"?"connector":["card.create","task.create","control.create","document.create","document.fromBranch","card.fromText"].includes(name)?"shape":
      name==="element.duplicate"?access(a.handle(0).ref).kind:name.split(".")[0];
    if(expected!==item.kind||(axis||name==="topic.create")&&prior.id!==a.handle(0).ref.id||
      Boolean(axis)!==(prior.row!==undefined)||(expected==="mindmap")!==!!prior.topicId)
      fail("保存的创建结果与当前命令不匹配 · "+out);
    return {ref:prior,axis};
  }

  const runtime:Runtime={
    at(line){currentLine=line;},
    call(name,args,out){
      const creating=isCreation(name),readonly=isQuery(name);
      if(!readonly&&++units>(automatic?8:64))fail("结构操作超出上限");
      if(automatic&&!readonly&&(!creating||c.retain!=="reuse"||!out||name==="group.create"))
        fail("自动操作仅支持命名、可复用的创建结果");
      const a=params(args,handles);
      args.forEach((arg,i)=>{
        if(!arg||typeof arg!=="object")return;
        const h=a.handle(i),obj=access(h.ref);
        const issue=checkScope(name,i,h.axis??(h.members||h.end?"range":h.ref.row!==undefined?"cell":obj.kind==="table"?"table":"object"));
        if(issue)fail(issue);
      });
      const prior=out&&creating&&Object.hasOwn(outputs,out)?outputs[out]:undefined;
      if(prior&&c.retain==="stop")fail("输出已存在 · "+out);
      const result=prior?reuseOutput(name,a,prior,out):run(name,a);
      details.push("第 "+currentLine+" 行 · "+catalog[name].help+" · "+name+"("+args.map(x=>x&&typeof x==="object"?x.ref:String(x??"").slice(0,60)).join(", ")+")"+(prior?" · 复用":""));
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
      if(!handle||handle.axis||handle.end||handle.group||handle.members)throw new Error("写入需要明确的元素或单元格");
      const {ref}=handle;access(ref);touch(0,1);touched.add(ref.id);
      const write={target:ref,field:intent.field,value:intent.value};
      if(!automatic&&ref.row!==undefined)writeLines.set(write,currentLine);
      writes.push(write);
    }
  };
  runProgram(program,inputs,runtime);
  if(request&&(units!==1||writes.length||views.length))fail("工作台操作需单独运行，请勿与文档修改混用");
  if(!deferWrites)commitWrites();
  resolveViews();
  if(changedOutput){
    const item=get(ownerId(key));
    if(item){
      const topic=topicOf(key),current=entry(item.interaction,topic);
      put(replaceEntry(item,topic,{...(current&&current.script===c.script?current:c),outputs}));
    }
  }
  const planned=native({label:"执行画板脚本",patches:Array.from(items.values(),value=>({op:"putObject" as const,value}))},ops);
  if(locks&&planned.patches.length)fail("请单独运行锁定操作");
  const tx:Transaction=locks?{...planned,patches:[...planned.patches,{op:"setLocks",ids:[...locks]}]}:planned;
  if(tx.patches.length>256||units>(automatic?8:64))throw new Error("本次操作影响的对象过多");
  if(!automatic)countWrites(tx,writes,fields-writes.length);
  // For preview only. These edits are already in the private draft and must never be replayed as writes.
  const rangeWrites:Write[]=[...reconciled];
  for(const {ref} of rangeEdits.values()){
    const value=readField(get,ref,"text");
    if(value!==undefined&&value!==readField(base,ref,"text"))rangeWrites.push({target:ref,field:"text",value});
  }
  return {tx,generated,writes,rangeWrites,details,views,units,reads,fields,request};

  function commitWrites(){
    for(const write of writes){
      const {target,field,value}=write;
      if(target.row===undefined||!items.has(target.id))continue;
      const before=readField(base,target,field),draft=readField(get,target,field);
      const line=rangeEdits.get(referenceKey(target))?.line,fieldLine=writeLines.get(write);
      if(before!==undefined&&before!==draft&&draft!==value)
        details.push("重叠写入 · "+cellLocation(get,target)+" · "+field+" · "+(line?"第 "+line+" 行":"")+"区块值 "+(draft??"").slice(0,60)+
          "，最终按"+(fieldLine?"第 "+fieldLine+" 行":"")+"字段写入 "+value.slice(0,60));
    }
    const prior=bindings&&writes.length?new Map(items):undefined;
    for(const value of applyWrites(get,writes).values())put(value);
    if(bindings&&prior){
      const links=new TaskLinks();
      for(const [id,selected] of bindings){
        const config=get(id)?.interaction;
        if(config?.links)links.add(config,selected);
      }
      links.sync(new Set(writes.map(w=>w.target.id)),id=>prior.get(id)??base(id),get,id=>created.has(id)||available(id),batch=>{
        touch(0,batch.length);
        for(const value of applyWrites(get,batch).values())put(value);
        writes.push(...batch);
      });
    }
  }

  function resolveViews(){
    for(const v of views){
      if(v.ids)for(const id of v.ids)access({id});
      const item=access(v.ref),selection=selections.get(v);
      if(!selection)continue;
      if(item.kind!=="table")throw new Error("请选择表格区域");
      const area=bounds(item,selection);
      if(selection.members&&(Math.abs(area.focus.row-area.anchor.row)+1!==selection.members.rows.length||
          Math.abs(area.focus.col-area.anchor.col)+1!==selection.members.cols.length))fail("选区必须连续，不能包含被筛掉的行列");
      v.range=area;
    }
  }
}
