import type {BoardDocument,BoardObject} from "../core/document.ts";
import {isGantt,isId,isRecord} from "../core/document.ts";
import type {Program,Variables} from "../core/automation.ts";
import {automationNode} from "../core/automation.ts";
import {scopeParents,scopeMembers} from "./automation-scopes.ts";
import {scriptObjects} from "./script-objects.ts";
import {runJS,checkJS,staticObjectRefs,importedModules} from "./js-engine.ts";
import {transformed} from "./interaction-animation.ts";
import {shapePreset} from "./flow.ts";
import {webActions,type WebContext} from "./web-program.ts";

export type Access=(key:string)=>boolean;
export type Values=Record<string,unknown>;
export const owns=(doc:BoardDocument,id:string)=>Object.hasOwn(doc.objects,id)||
  Object.hasOwn(doc.flowGroups?.members??{},id)||!!doc.automation?.nodes?.[id]?.members;
export function editable(doc:BoardDocument,id:string|null,available:Access){
  if(id===null)return;
  if(!owns(doc,id)||!available(id))throw new Error("对象不存在、已锁定或隐藏 · "+id);
  if(!doc.objects[id]){
    const todo=new Set(scopeMembers(doc,id));
    for(const k of todo){
      if(!available(k))throw new Error("分组中有不可编辑的对象 · "+k);
      if(!doc.objects[k])for(const sub of scopeMembers(doc,k))todo.add(sub);
    }
  }
}
import {objectFields,setFields} from "../core/automation-fields.ts";
export {objectFields,setFields};

// This code runs inside QuickJS with JSON copies. An untrusted return value
// still has to pass the same access, transaction and document checks as edits.
const prelude=`
const __bindings=Object.create(null), __writes=Object.create(null), __created=Object.create(null), __data=Object.create(null);
const __nodes=Object.create(null), __raw=input.objects, __globals=input.globals;
const globals=__globals, event=input.event, state=input.state;
let __clock=null;
const timeline={
  play(seconds=60,speed=1,loop=false){__clock={action:"play",seconds,speed,loop}},
  resume(){__clock={action:"resume"}}, pause(){__clock={action:"pause"}}, stop(){__clock={action:"stop"}},
  seek(time){__clock={action:"seek",time}}
};
// Index direct children only if needed. A frame can move many groups without
// scanning the same drawing once per group or installing setters on each path.
let __groups;
function __children(id){
  if(!__groups){
    __groups=new Map();
    for(const key of Object.keys(__raw)){
      const owner=__raw[key].parent;
      if(!__groups.has(owner))__groups.set(owner,[]);
      __groups.get(owner).push(key);
    }
  }
  return __groups.get(id)||[];
}
function __lookup(name,owner){
  const list=(owner===undefined?Object.keys(__raw):__children(owner)).filter(k=>{
    const o=__raw[k]; return o.name===name||o.number===name||k===name;
  });
  if(list.length!==1)throw Error((list.length?"同名对象，请使用编号 · ":"未找到对象 · ")+name);
  return __node(list[0]);
}
class __Node {
  constructor(id,raw){
    Object.defineProperty(this,"id",{value:id,enumerable:true});
    this.name=raw.name; this.number=raw.number; this.kind=raw.kind; this.control=raw.control;
  }
  get parent(){return __node(__raw[this.id].parent)}
  get data(){return __data[this.id]??=__raw[this.id].data||{}}
  get(name){return __lookup(name,this.id)}
  get children(){return __children(this.id).map(__node)}
  transform(dx=0,dy=0,scale=1,rotation=0,px=0,py=0){
    if(this.kind==="group"){for(const child of this.children)child.transform(dx,dy,scale,rotation,px,py)}
    else (__writes[this.id]??={}).transform=[dx,dy,scale,rotation,px,py];
    return this;
  }
  move(dx,dy){
    if(!Number.isFinite(dx)||!Number.isFinite(dy))throw Error("位移需要数字");
    if(this.kind==="group"){for(const child of this.children)child.move(dx,dy)}
    else if(this.x!==undefined){this.x+=dx;this.y+=dy}
    return this;
  }
  get visible(){return __raw[this.id].visible!==false}
  set visible(v){
    __raw[this.id].visible=!!v;
    if(this.kind==="group"){for(const child of this.children)child.visible=v}
    else (__writes[this.id]??={}).visible=!!v;
  }
  bind(field,owner,key,options={}){
    if(!owner||!Object.hasOwn(owner,"id")||typeof key!=="string")throw Error("需要变量所属对象和键名");
    (__bindings[this.id]??=Object.create(null))[field]={owner:owner.id,key,twoWay:!!options.twoWay};
    return this;
  }
  unbind(field){(__bindings[this.id]??=Object.create(null))[field]=null;return this}
  cell(row,col){
    const id=this.id,raw=__raw[id],r=row-1,c=col-1,a=r+","+c;
    if(!Number.isInteger(r)||!Number.isInteger(c)||raw.table?.[r]?.[c]===undefined)throw Error("单元格超出表格");
    return {get value(){return __writes[id]?.cells?.[a]??raw.table[r][c]},
      set value(v){(((__writes[id]??={}).cells??={}))[a]=String(v)}};
  }
}
for(const k of ["x","y","width","height","rotation","text","fill","stroke","strokeWidth","fontSize","value","disabled","color","transparent"]){
  Object.defineProperty(__Node.prototype,k,{
    get(){return __raw[this.id][k]},
    set(v){const raw=__raw[this.id];if(raw[k]!==v){raw[k]=v;(__writes[this.id]??={})[k]=v}}
  });
}
const __web=[];
class __Web extends __Node {
  get source(){return __raw[this.id].source}
  get entry(){return __raw[this.id].entry}
  get ready(){return __raw[this.id].ready===true}
  get canGoBack(){return __raw[this.id].canGoBack===true}
  get url(){return __raw[this.id].url??""}
  set url(url){this.navigate(url)}
  send(name,data=null){__web.push({id:this.id,action:"send",name,data});return this}
  postMessage(data){return this.send("message",data)}
  navigate(url){__web.push({id:this.id,action:"navigate",url});return this}
  home(){__web.push({id:this.id,action:"home"});return this}
  back(){__web.push({id:this.id,action:"back"});return this}
  reload(){__web.push({id:this.id,action:"reload"});return this}
}
function __node(id){
  if(id===null)return {id:null,data:globals,get:n=>__lookup(n,null)};
  if(!Object.hasOwn(__raw,id))throw Error("引用已失效 · "+id);
  const Node=__raw[id].kind==="web"?__Web:__Node;
  return __nodes[id]??=new Node(id,__raw[id]);
}
const canvas={
  get(name,bound){
    if(bound&&Object.prototype.hasOwnProperty.call(input.refs,name)){
      const id=input.refs[name]; if(!id)throw Error("引用已失效 · "+name);
      return __node(id);
    }
    return __lookup(name);
  },
  query(filter={}){return Object.keys(__raw).map(__node).filter(o=>Object.entries(filter).every(([k,v])=>o[k]===v))},
  create(id,fields={}){
    if(__raw[id])throw Error("对象编号已使用");
    __groups=undefined; __created[id]=true; __raw[id]={kind:"shape",name:id,parent:null,x:0,y:0};
    return Object.assign(__node(id),fields);
  }
};
const self=__node(input.id), parent=self.parent??self, scope=parent;
`;
const postlude=`
return {bindings:__bindings,fields:__writes,created:__created,data:__data,globals:__globals,clock:__clock,state,web:__web};
`;
const preamble={prelude,postlude,bindObjects:true};

function modulesFor(doc:BoardDocument,p:Program){
  return {...doc.automation?.modules,...p.modules};
}
function resolveProgramRefs(doc:BoardDocument,source:string,language:Program["language"],old:Program|undefined,rebind:unknown){
  const refs:Record<string,string|null>=Object.create(null);
  if(rebind!==undefined&&!isRecord(rebind))throw Error("refs 需要键值对象");
  for(const name of staticObjectRefs(source,language)){
    if(isRecord(rebind)&&Object.hasOwn(rebind,name)){
      const target=rebind[name];
      if(typeof target!=="string"||!owns(doc,target))throw Error("重新绑定的对象不存在 · "+name);
      refs[name]=target;continue;
    }
    if(old?.refs&&Object.hasOwn(old.refs,name)){refs[name]=old.refs[name];continue;}
    if(owns(doc,name))refs[name]=name;
    else refs[name]=scriptObjects(doc).resolve(name).id;
  }
  if(isRecord(rebind)&&Object.keys(rebind).some(k=>!Object.hasOwn(refs,k)))throw Error("请指定源码中 canvas.get 的静态引用");
  return refs;
}

export function programFor(doc:BoardDocument,id:string|null,source:string,options:Values):Program{
  const old=automationNode(doc,id).program,language=options.language??old?.language??"js";
  const item=id?doc.objects[id]:undefined;
  const event=options.event??old?.event??(item?.kind==="attachment"&&item.web?"web":item?.interaction?.kind==="button"?"press":"manual");
  if(language!=="js"&&language!=="ts"||typeof event!=="string"||!event)throw Error("请指定 js 或 ts 和事件");
  const refs=resolveProgramRefs(doc,source,language,old,options.refs);
  const local=options.modules??old?.modules;
  if(local!==undefined&&(!isRecord(local)||Object.values(local).some(v=>typeof v!=="string")))throw Error("程序模块需要名称与源码");
  const plan:Program={source,language,event,...(local?{modules:local as Program["modules"]}:{}),...(Object.keys(refs).length?{refs}:{})};
  const modules=modulesFor(doc,plan);
  const names=new Set<string>();
  function add(name:string){
    const key=[name,name+".ts",name+".js"].find(k=>Object.hasOwn(modules,k));
    if(!key)throw Error("找不到模块 · "+name);
    if(names.has(key))return;
    names.add(key);
    for(const n of importedModules(modules[key],"ts"))add(n);
  }
  for(const name of importedModules(source,language))add(name);
  checkJS({source,language,modules,...preamble});
  return {...plan,...(names.size?{moduleNames:[...names]}:{})};
}

type InputRow=Values&{parent:string|null};
export function scriptInput(doc:BoardDocument,p:Program,access:Access,web?:WebContext){
  const parents=scopeParents(doc),index=scriptObjects(doc),objects:Record<string,InputRow>=Object.create(null);
  const used=new Set(Object.values(p.refs??{}));
  for(const id of [...doc.order,...Object.keys(doc.flowGroups?.members??{}),...Object.keys(doc.automation?.nodes??{}).filter(k=>doc.automation!.nodes![k].members)]){
    if(!access(id))continue;
    const o=doc.objects[id],entry=o&&index.identify({id}),node=automationNode(doc,id);
    const row:InputRow={id,parent:parents.get(id)??null,name:entry?.name??id,number:entry?.id??id,
      ...(o?objectFields(o):{kind:"group"}),...(node.data?{data:node.data}:{})};
    if(row.kind==="web")Object.assign(row,web?.status(id));
    if(o?.kind==="table"&&(used.has(id)||o.cells.length*o.cells[0].length<=4096))row.table=o.cells.map(r=>r.map(c=>c.text));
    objects[id]=row;
  }
  return objects;
}
/** Live geometry is fractional. It never goes through the integer-only
 * persistence codec. Keep frame writes limited to drawing properties. */
function frameFields(base:BoardObject,changed:Values){
  if(base.interaction&&!isGantt(base))throw Error("动画帧只能修改非控件的外观");
  for(const [field,v] of Object.entries(changed)){
    if(field==="text"&&String(v).length<=4096)continue;
    if(["x","y","rotation"].includes(field)&&typeof v==="number"&&Math.abs(v)<=1e7)continue;
    if(["width","height","fontSize","strokeWidth"].includes(field)&&typeof v==="number"&&v>=0&&v<=(field==="fontSize"?360:field==="strokeWidth"?256:1e6))continue;
    if(["fill","stroke","color"].includes(field)&&typeof v==="string"&&/^(?:#[0-9a-f]{6}(?:[0-9a-f]{2})?|transparent)$/i.test(v))continue;
    throw Error("无效的临时画面属性 · "+field);
  }
}
export type Clock={action:"play"|"pause"|"stop"|"seek"|"resume";seconds?:number;time?:number;speed?:number;loop?:boolean};

function resultFields(doc:BoardDocument,access:Access,event:Values,created:Values,edits:Values){
  const hidden=new Set<string>(),fields=new Map<string,BoardObject>();
  for(const [key,v] of Object.entries(edits)){
    if(!isRecord(v))throw Error("对象修改无效");
    if(!created[key])editable(doc,key,access);
  }
  if(Object.keys(created).length>128)throw Error("一次最多新建 128 个对象");
  for(const key of new Set([...Object.keys(created),...Object.keys(edits)])){
    const fresh=Object.hasOwn(created,key);
    if(fresh&&(!isId(key)||owns(doc,key)||Object.hasOwn(doc.assets,key)))throw Error("新对象编号无效或重复");
    if(!fresh)editable(doc,key,access);
    const base=fresh?shapePreset("process",{x:0,y:0},key):doc.objects[key];
    if(!base)throw Error("此分组不支持直接写入图形属性");
    const {visible,transform,...changed}=(edits[key]??{}) as Values;
    if(visible!==undefined&&event.type!=="frame")throw Error("visible 仅用于临时动画帧");
    if(visible===false)hidden.add(key);
    if(event.type==="frame"){
      if(fresh)throw Error("动画帧不能创建持久化对象");
      frameFields(base,changed);
    }
    const output=setFields(base,changed);
    fields.set(key,transform===undefined?output:transformResult(output,transform));
  }
  return {hidden,fields};
}

function transformResult(output:BoardObject,transform:unknown){
  if(!Array.isArray(transform)||transform.length!==6||!transform.every(v=>Number.isFinite(v)&&Math.abs(v)<=1e7)||
      transform[2]<0.0001||transform[2]>1000)throw Error("变换参数无效");
  const [dx,dy,scale,angle,x,y]=transform;
  return transformed(output,{x,y},dx,dy,scale,angle*Math.PI/180);
}

function validateClock(clock:Clock|null){
  if(clock&&(!["play","pause","stop","seek","resume"].includes(clock.action)||
      clock.action==="play"&&(!Number.isFinite(clock.seconds)||!(clock.seconds!>0&&clock.seconds!<=86400)||!Number.isFinite(clock.speed)||!(clock.speed!>0&&clock.speed!<=100))||
      clock.action==="seek"&&(!Number.isFinite(clock.time)||clock.time!<0)))throw Error("时间轴参数无效");
}

export function executeJS(doc:BoardDocument,id:string|null,p:Program,access:Access,event:Values,state:Values={},objects=scriptInput(doc,p,access)){
  const {value,logs}=runJS({...preamble,source:p.source,language:p.language,modules:modulesFor(doc,p),
    input:{id,event,objects,state,globals:doc.automation?.globals??{},refs:p.refs??{}}});
  if(!isRecord(value)||!isRecord(value.bindings)||!isRecord(value.data)||!isRecord(value.fields)||!isRecord(value.globals)||!isRecord(value.created)||!isRecord(value.state))
    throw Error("程序返回了无效的变更数据");
  const {hidden,fields}=resultFields(doc,access,event,value.created,value.fields);
  const data=new Map<string|null,Variables>();
  for(const [key,v] of [...Object.entries(value.data),[null,value.globals] as const]){
    if(!isRecord(v))throw Error("变量需要键值对象");
    if(JSON.stringify(automationNode(doc,key).data??{})!==JSON.stringify(v)){
      editable(doc,key,access);
      data.set(key,v as Variables);
    }
  }
  const clock=value.clock as Clock|null;
  validateClock(clock);
  const web=webActions(value.web,key=>{
    editable(doc,key,access);
    const target=doc.objects[key];
    if(target?.kind!=="attachment"||!target.web)throw Error("目标不是 Web 组件");
  });
  if(event.type==="frame"&&(data.size||clock||web.length||Object.keys(value.bindings).length))
    throw Error("动画帧只能修改临时画面，不能写入数据、绑定、时钟或操作网页");
  return {fields,data,logs,clock,state:value.state,hidden,bindings:value.bindings,web};
}
