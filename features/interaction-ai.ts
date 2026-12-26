import type {BoardDocument,BoardObject} from "../core/document.ts";
import {isId,isRecord} from "../core/document.ts";
import {flowGroupOf} from "../core/flow-groups.ts";
import {bindCell} from "../core/binding-keys.ts";
import type {CellLink,Interaction,Reference} from "../core/interactions.ts";
import {controlStyles} from "./component-library.ts";
import {presets} from "./components.ts";
import {createBoardGantt,initialGanttBox} from "./gantt-chart.ts";
import {footprint,variantHeight} from "./component-variants.ts";
import {fields,commands,validInteraction} from "../core/interactions.ts";
import type {Transaction,ChangeSet} from "../core/history.ts";
import {shapePreset} from "./flow.ts";
import {MAX_LABEL_LENGTH} from "./plain-text.ts";
import {catalog} from "./interaction-catalog.ts";
import {hostActions} from "./interaction-host.ts";
import {scriptBasics} from "./interaction-script.ts";
import {compileComponentScript} from "./interaction-modules.ts";
import {prepareTimeline,timelineScript} from "./interaction-animation.ts";
import {replayFrames} from "./interaction-replay.ts";
import {activateProgram,contextFor} from "./interaction-programs.ts";
import {planCommands,type BoardPlanner} from "./interaction-planner.ts";
import {entryKey} from "./interaction-entries.ts";
import {lookup,impacts} from "./interaction-edits.ts";
import {readField,type Lookup} from "./interaction-values.ts";
import {differences,reconcile,planRecords,type RecordRequest,type Choice} from "./interaction-records.ts";
import {referenceKey} from "./interaction-dependencies.ts";
import {display,linkField} from "./interaction-links.ts";

type Args=Record<string,unknown>;
type Available=(id:string)=>boolean;
const bad=(message:string):never=>{throw new Error(message);};
const integer=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v);

export function scriptDirectory(){
  const {writes,functions}=scriptBasics();
  const output:Record<string,string>={};
  for(const [name,def] of Object.entries(catalog))
    output[name]="("+def.params.join(",")+") → "+def.result+" · "+def.help;
  for(const [name,field] of Object.entries(writes))
    output[name]=(["task.complete","task.toggle","task.reopen"].includes(name)?"(@目标)":"(@目标,值)")+" · "+field;
  output["object"]='("ID 或唯一名称") → 元素或主题，保存时固定对象';
  output["cell"]='("表格编号或名称",行,列) → 单元格，行列从 1 开始';
  output["bind"]='(object("主题01").completed) → 放在首行，共享一个字段';
  output["app"]='独立 v2 脚本按钮。app() 无时钟，app(48,seek=slider,reset=clear,rate=speed,loop=repeat) 带时钟，命名参数可选。先声明状态、函数、动作和事件，再写每次渲染共用的 let、if 和 frame.*。';
  output["app.state"]='state count = 0 声明实例状态。on press { set count = count + 1 }，frame.text(caption,concat("数量 ",count))。状态随复位或重新打开清空。';
  output["app.fn"]='fn total(n) = n * 12 定义纯函数。action add(n) { set count = count + n } 定义可在事件中调用的动作。先声明再使用。';
  output["app.use"]='新建请用代码库。旧文件在 app() 后、state 等声明前写 use common。common 是另一应用按钮的别名。只导入 fn 和 action，使用当前应用的状态和别名，不能在共享动作中 save。';
  output["app.instance"]='旧文件兼容：instance(source) 复用来源按钮整份逻辑，使用自己的别名、参数和状态。别名需指向正常可用的按钮，最多 16 个依赖、深度 8，禁止循环。';
  output["app.library"]='先 setModule {name:"pricing",source:"fn cost(n)=12*n"}，再在 app() 下一行写 use library("pricing")。无须额外按钮。inspectLibrary 查看引用，removeModule 删除未使用模块。';
  output["app.layout"]='instantiateApp 省略 x,y 时自动找空位。layoutApps {ids:["left","right"],layout:"row",gap:24} 整套排列，支持 column 或 grid。inspectApp {id:"left",limit:0} 查看范围和参数兼容性，syncAppParameters 仅补齐缺失默认值。';
  output["js.program"]='setProgram {id?,language:"ts"|"js",event:"press"|"change"|"manual"|"web"|"load"|"click"|"message",source}。省略 id 是画板程序。函数体支持 import {total} from "./pricing"，setJSModule {name,source} 定义模块。同步运行，无 DOM、文件和网络。';
  output["js.data"]='setVariables {id?,defaults?,data?,reset?,bindings?}。对象、组和区域框持久化，省略 id 更新共享 globals。self.data、parent.data、state（本次会话）与 let（事件内）。控件值改变时读 event.value。';
  output["js.refs"]='canvas.get("对象编号") 保存时静态绑定，复制改写 refs。scope.get("名称") 仅查直接成员，同名需编号。可读写 text、value、x、y、width、height、fill。表格用 .cell(1,1).value。输入框用 self.bind("value",parent,"count",{twoWay:true})。';
  output["js.web"]='Web 组件用 setProgram 的 event:"web" 处理 load、click、change、message，读 event.type、name、data、value、url。工作台中 canvas.get("Web01").send("名称",数据) 发给已连接网页，也可 navigate、back、home、reload。HTML 用 mgCanvas.on / emit。previewAutomation 只报告 webActions 数量，批次不能操作实际网页。';
  output["js.trial"]='inspectAutomation {id?,includeSource?,includeValues?}。previewAutomation {id?,event?,value?,time?,watch?} 仅试算。runAutomation 同字段执行一次事务。timeline.play(60) 后以 event.type==="frame" 和 event.time 更新临时图形，逐帧只可预演。';
  output["js.library"]='defineComponent {id,name,members?,generic:true} 保存任意画板选区，insertComponent {name,newId,x?,y?} 放置普通可编辑分组。renameComponent {name,newName} 改库中名称。';
  output["app.component"]='defineComponent {id,name,labels?} 将整套组件保存到画板，labels 例如 {step:"每次增加数量",price:"单价"}，insertComponent {name,newId,parameters?,linked?} 默认独立。updateComponent {name,source} 发布到所有关联项。inspectComponents 查看定义，detachComponent 解除关联。';
  output["app.events"]='inspectProgram {id,event?} 查看事件、数据、代码来源。用 setEvent {id,event,body} 单改一个事件并独立保存。setParameters {id,parameters} 只改本份参数。';
  output["app.copy"]='用 {"op":"instantiateApp","id":"counter","newId":"second","x":960,"y":94} 复制整套应用。可选 parameters 覆盖同类型参数、members 加入额外对象、默认独立，linked:true 关联画板定义，没有时自动创建。用 mapping 找到新对象。';
  output["app.on"]='on press 响应主按钮，on reset 响应复位。on quantity { set count = number(event.value) } 使用别名绑定独立控件。event.value 为字符串，event.source 为来源别名。';
  output["app.save"]='仅按钮事件可用 save(record.text,total(count)) 规划持久写入。previewScript 只校验，返回 plannedWrites，不实际提交。';
  output["app.replay"]='previewScript 示例 {"op":"previewScript","id":"run","watch":["label"],"steps":[{"event":"press","expect":{"state":{"count":1}}},{"event":"reset"}]}。支持 time、playing、value、expect.objects 和 expect.plannedWrites，最多 32 步、8 个对象。watch 与 expect.objects 可用对象 ID 或脚本别名，ID 优先。实时 canvas_read 传 {"detail":"runtime","ids":["run"]} 读取活动状态和最近事件。';
  output["app.checks"]='批量验收用 {"op":"previewScript","id":"run","checksOnly":true,"steps":[{"event":"press","expect":{"state":{"count":1}}}]}。与 watch 互斥。成功返回 checkedSteps、plannedWrites 等统计，省略帧数据。';
  output["app.alias"]='副本的预演可在 event、watch 和 expect.objects 中写 @别名，固定指向当前实例绑定的对象，避免误读同名 ID。返回键名保留 @。';
  output["app.label"]='版本 2 按钮标题可写“登记 {param.step} 件”。检查副本时用 expect.objects 中相应按钮的 text 断言替换后的显示标题。';
  output["timeline"]='按钮脚本首行 timeline(秒数, seek=滑块, reset=复位按钮, rate=倍速选择, loop=循环开关)，命名参数可省。只读 event.time、event.duration、event.playing。查 frame 了解画面命令。';
  output["frame.follow"]="(@成员,@已变换对象,dx?,dy?,缩放?,角度?) 保留原稿相对距离，再按目标局部坐标追加偏移。";
  output["frame.attach"]="(@成员,@已变换对象,x,y,缩放?,角度?,anchorX?,anchorY?) 子件局部点 (anchorX,anchorY) 默认 (0,0)，固定到主体局部点 (x,y)，随主体变换。inspectAttachments 查挂点及行号，editAttachment 用实际对象 ID 修改单个挂点。";
  output["app.snapshot"]='实时 canvas_snapshot 或磁盘 png --frames 传 {"owner":"run","times":[0,2,5],"columns":3} 查看同一取景的真实渲染。events 可模拟操作，world 可裁局部。先用 previewScript 检查状态，再用拼图看遮挡和脱离。';
  output["frame.visible"]="(@成员,条件) 显示或隐藏对象或所在组";
  output["frame.group"]="(@成员,dx,dy,缩放?,角度?) 整组以成员左上角为原点，缩放 0 隐藏。仅时间轴内可用";
  output["frame.pose"]="(@单个对象,dx,dy,缩放?,角度?) 位移量基于原始设计，角度单位为度";
  output["frame.move"]="(@单个对象,dx,dy)";
  output["frame.text"]="(@文字或图形,文字)";
  output["frame.fill"]="(@文字或图形或路径,六位颜色)";
  output["frame.value"]="(@进度条,0到100) 或 (@展示组件,文字)";
  output["frame.disabled"]="(@已订阅控件,条件) 临时禁用，不会解除原稿的禁用";
  output["frame.size"]="(@图形,宽,高)";
  output["frame.functions"]="keys(t,t0,v0,t1,v1,...), ease(start,end,t), pick(bool,a,b), mix(a,b,u), fixed(n,digits), sin(x), cos(x), clock(t)";
  output["field.set"]="(@目标,字段名,值)";
  output["style.set"]="(@目标,样式名,值)";
  output["require"]='(条件,"说明")';
  output.functions=functions.join(", ");
  output.controls=Object.keys(presets).join(", ");
  output.gantt='全板任务视图沿用 control.create("gantt", 名称, x, y) 创建，默认显示全板任务。control.bind(图, 任务, "date") 限定范围。';
  output.variants="variants 或 variants.kind 按需查样式，settings.variant 设置。输入框可选 settings.fieldStyle（line/filled/stacked），可与 email 等功能组合。尺寸默认按样式推荐。";
  output.commands=commands.join(", ");
  output.fields=fields.join(", ");
  for(const [name,[,caption]] of Object.entries(hostActions))output["request."+name]=caption+" · 需工作台单独确认";
  return output;
}
export function scriptHelp(query:string){
  if(query==="variants"||query.startsWith("variants.")){
    if(query==="variants.")bad("未知控件类型");
    const result=controlStyles(query.split(".")[1]);
    if(!Object.keys(result).length||query.split(".").length>2)bad("未知控件类型");
    return result;
  }
  const index=scriptDirectory();
  if(!query||query==="index")return {families:[...new Set(Object.keys(index).map(name=>name.split(".")[0]))]};
  const prefix=query.endsWith(".")?query:query+".";
  const matches=Object.fromEntries(Object.entries(index).filter(([name])=>name===query||name.startsWith(prefix)));
  if(!Object.keys(matches).length)bad("未知脚本命令，请用 index 查询分类");
  return matches;
}

export function makeControl(id:string,op:Args):BoardObject{
  const c=validInteraction(op.config)?op.config:undefined;
  const footprintHint=footprint(c?.settings?.variant);
  const chart=c?.kind==="gantt";
  const {x,y,label,width=chart?initialGanttBox.width:footprintHint?.[0]??192}=op;
  const height=op.height!==undefined?op.height:chart?initialGanttBox.height:c&&integer(width)?Math.max(52,variantHeight(c,width)):52;
  if(!integer(x)||!integer(y)||!integer(width)||!integer(height)||width<1||height<1||
    typeof label!=="string"||label.length>MAX_LABEL_LENGTH)throw new Error("检查控件名称、整数坐标和正整数尺寸");
    return {...(chart?createBoardGantt({x,y},id):shapePreset("process",{x,y},id)),at:{x,y},label,width,height};
}

export function checkProgram(c:Interaction,get:Lookup,available?:Available){
  if(!c.script?.trim()||!c.trigger&&(c.command!=="script"||!["button","progress","display","gantt"].includes(c.kind)))
    throw new Error("点击脚本请使用 command:script，自动脚本请指定 trigger:change");
  const inputs=contextFor(c,get),program=compileComponentScript(c,inputs,get,available);
  if(program.timeline&&(!timelineScript(c)||c.trigger))bad("时间轴只用于独立按钮");
  if(c.trigger){
    activateProgram(c,program);
    const field=c.field??(c.target?"text":c.kind==="task"?"completed":"value"),old=c.target?inputs.target[field]:c.kind==="task"?!!c.task?.completed:c.value??"";
    if(old===undefined)bad("自动脚本目标字段不可用");
    inputs.event={field,old,value:typeof old==="boolean"?!old:old};
  }
  return {inputs,program};
}

function point(get:Lookup,raw:unknown,available:Available){
  if(!isRecord(raw)||!isId(raw.id)||!integer(raw.row)||!integer(raw.col)||!available(raw.id))throw new Error("请指定可用表格和零基行列");
  const item=get(raw.id);
  if(item?.kind!=="table"||!item.cells[raw.row]?.[raw.col])bad("指定单元格不存在");
  return {id:raw.id,row:raw.row,col:raw.col};
}

/** A trial never dispatches effects to the real editor, views or the host. */
export function trialProgram(doc:BoardDocument,id:string,c:Interaction,op:Args,available:Available,native:BoardPlanner,
  validate:(tx:Transaction)=>Pick<ChangeSet,"added"|"updated"|"removed">){
  const get=lookup(doc);
  const {inputs,program}=checkProgram(c,get,available);
  if(program.timeline){
    if(op.clicked!==undefined||op.selection!==undefined)bad("应用与时间轴预演不接受表格点击或选区");
    const player=prepareTimeline(doc,c,program,available);
    const trial=replayFrames(doc,c,player,op,available,validate);
    return {preview:true,applied:false,automatic:false,added:0,updated:0,removed:0,writes:0,changes:[],
      details:["隔离预演，保存意图只做校验，不修改工程"],views:[],truncated:false,...trial};
  }
  if(op.steps!==undefined||op.watch!==undefined||op.checksOnly!==undefined)bad("steps、watch 和 checksOnly 仅用于应用或时间轴预演");
  const clicked=op.clicked===undefined?undefined:point(get,op.clicked,available);
  const selection=op.selection;
  const start=selection===undefined?undefined:point(get,selection,available);
  const end=start&&isRecord(selection)?point(get,{id:start.id,row:selection.endRow,col:selection.endCol},available):undefined;
  const plan=planCommands(doc,entryKey(id,c.sourceTopic),c,program,available,native,{
    inputs,automatic:!!c.trigger,clicked,selection:key=>start&&end&&key===start.id?{anchor:start,focus:end}:undefined,
  });
  const change=validate(plan.tx),changes=impacts(get,plan.tx,plan.writes);
  return {preview:true,applied:false,automatic:!!c.trigger,added:change.added.length,updated:change.updated.length,removed:change.removed.length,
    writes:plan.writes.length,changes:changes.slice(0,10).map(v=>({...v,from:v.from.slice(0,160),to:v.to.slice(0,160)})),
    truncated:changes.length>10||changes.some(v=>v.from.length>160||v.to.length>160)||plan.details.length>10||plan.details.some(line=>line.length>240)||plan.views.length>10,
    details:plan.details.slice(0,10).map(line=>line.slice(0,240)),views:plan.views.slice(0,10).map(v=>v.name),...(plan.request?{requiresConfirmation:plan.request.caption}:{})};
}

function targetRef(raw:unknown,get:Lookup,available:Available):Reference|undefined{
  if(raw===undefined)return;
  if(!isRecord(raw)||!isId(raw.id)||Object.keys(raw).some(k=>k!=="id"&&k!=="topicId")||!available(raw.id))
    throw new Error("对象不可用或引用无效");
  const item=get(raw.id),topicId=raw.topicId;
  if(topicId===undefined)return {id:raw.id};
  if(!isId(topicId)||item?.kind!=="mindmap"||!Object.hasOwn(item.topics,topicId))throw new Error("目标主题不存在");
  return {id:raw.id,topicId};
}

/** Review one page or reconcile an explicit subset using stable cell keys from the same revision. */
export function reviewRecords(doc:BoardDocument,owner:BoardObject,op:Args,put:(item:BoardObject)=>void,available:Available){
  const {choices,offset=0,limit=20}=op;
  if(!integer(offset)||offset<0||!integer(limit)||limit<1||limit>100)throw new Error("请指定有效分页，最多 100 条");
  const get=lookup(doc),links=owner.interaction?.links;
  if(!links)throw new Error("没有表格绑定");
  const conflicts=differences(get,links);
  if(choices===undefined){
    const items=conflicts.slice(offset,offset+limit).map(link=>{
      const {cell,task,field,both}=link;
      const current=readField(get,cell,"text")!,expected=display(link,readField(get,task,field)!);
      return {cell,task,field,both:!!both,taskGroup:flowGroupOf(doc,task.id),current:current.slice(0,160),expected:expected.slice(0,160),
        truncated:current.length>160||expected.length>160};
    });
    return {id:owner.id,total:conflicts.length,items,nextOffset:offset+limit<conflicts.length?offset+limit:null};
  }
  if(!Array.isArray(choices)||!choices.length||choices.length>256||op.offset!==undefined||op.limit!==undefined)
    throw new Error("请明确选择 1 至 256 项差异，提交时不要传分页");
  const byKey=new Map(conflicts.map(link=>[referenceKey(link.cell),link]));
  const selected=new Map<CellLink,Choice>();
  for(const choice of choices){
    if(!isRecord(choice)||Object.keys(choice).some(k=>!["cell","use","taskGroup"].includes(k))||
       !validInteraction({version:1,kind:"display",target:choice.cell})||!isRecord(choice.cell)||choice.cell.lost||
       choice.use!=="task"&&choice.use!=="cell")throw new Error("请提供稳定单元格引用和采用方向 task 或 cell");
    const link=byKey.get(referenceKey(choice.cell as Reference));
    if(!link||selected.has(link))throw new Error("差异已变化或重复选择，请重新核对");
    if(choice.taskGroup!==flowGroupOf(doc,link.task.id))bad("请提供任务的直接父组 taskGroup");
    selected.set(link,choice.use);
  }
  const result=reconcile(get,available,selected);
  for(const value of result.staged.values())put(value);
  return {id:owner.id,resolved:selected.size};
}

export function mapTableRecords(doc:BoardDocument,owner:BoardObject,op:Args,put:(item:BoardObject)=>void,available:Available){
  const get=lookup(doc),{action,mode="both",row,col,rows,topicId,treeRoot,columnId,end,keyCol,x,y,labels,matchBy}=op;
  if(typeof action!=="string"||!["bind","tasks","records","nodes","match","column","tree","unlink","restore","refresh"].includes(action)||
    typeof mode!=="string"||!["both","push","read","import","export"].includes(mode))throw new Error("未知表格绑定动作或方向");
  if([end,keyCol,x,y].some(v=>v!==undefined&&!integer(v))||labels!==undefined&&(!Array.isArray(labels)||labels.some(v=>typeof v!=="string")))
    bad("请检查行列、坐标和状态名称");
  let cell:Reference;
  if(owner.kind==="table"&&integer(row)&&integer(col)&&topicId===undefined&&treeRoot===undefined&&columnId===undefined){
    cell=bindCell(owner,row,col);
    if(cell.lost||action==="tree"||keyCol!==undefined&&(!integer(keyCol)||!owner.cells[0][keyCol]))bad("表格行列越界或动作不适用");
  }else if(owner.kind==="mindmap"&&isId(topicId)&&isId(treeRoot)&&isId(columnId)&&row===undefined&&col===undefined&&
      Object.hasOwn(owner.topics,treeRoot)&&Object.hasOwn(owner.topics,topicId)&&["tree","bind","unlink","restore","refresh"].includes(action)){
    cell={id:owner.id,topicId,treeRoot,columnId};
  }else throw new Error("请选择普通表格的零基行列或树型单元格");
  const task=targetRef(op.task,get,available),template=targetRef(op.template,get,available);
  if(["bind","tasks","records","match"].includes(action)!==!!task)bad("请检查此动作是否需要 task 引用");
  if(task&&op.taskGroup!==flowGroupOf(doc,task.id))bad("请提供目标的直接父组 taskGroup");
  if(["tasks","nodes","records"].includes(action)&&!["read","both"].includes(mode))bad("生成记录请选择 read 或 both");
  if(["bind","tree","column","match"].includes(action)&&typeof op.field!=="string")bad("请指定映射字段 field");
  if(op.field!==undefined&&typeof op.field!=="string")bad("无效的绑定字段");
  if(template&&action!=="nodes"||action!=="nodes"&&(x!==undefined||y!==undefined))bad("仅 nodes 接受样板和位置");
  if(rows!==undefined&&(end!==undefined||!["match","column","tasks","nodes"].includes(action)||
      !Array.isArray(rows)||!rows.length||rows.length>256||new Set(rows).size!==rows.length||
      rows.some(r=>!integer(r)||owner.kind!=="table"||!owner.cells[r])))bad("rows 应为不重复的零基行号，不能与 end 混用");
  if(end!==undefined&&!["match","column","nodes","tasks"].includes(action))bad("该动作不支持截止行");
  if(keyCol!==undefined&&!["match","column"].includes(action))bad("该动作不支持标题列");
  if(matchBy!==undefined&&(action!=="match"||typeof matchBy!=="string"||!["text","id","note","tags"].includes(matchBy)))
    bad("matchBy 仅用于 match，请指定 text、id、note 或 tags");
  const field=linkField(typeof op.field==="string"?op.field:"text");
  const result=planRecords(get,available,{action,mode,cell,task,template,rows,end,keyCol,x,y,labels,field,matchBy} as RecordRequest);
  for(const [key,item] of result.staged){
    if(key!==owner.id&&get(key)&&flowGroupOf(doc,key)!==op.taskGroup)bad("请提供目标的直接父组 taskGroup");
    put(item);
  }
  return {id:owner.id,action,mode,mapped:result.changes.length,writes:result.writes.length,created:result.created};
}
