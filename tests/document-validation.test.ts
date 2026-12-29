import assert from "node:assert/strict";
import test from "node:test";
import {readDocument,validateDocument} from "../core/document.ts";

const board={schemaVersion:1,id:"test",theme:"",objects:{},order:[],assets:{}};
const free={kind:"free",point:{x:3,y:4}};
const link={kind:"connector",routing:"straight",waypoints:[],label:"",arrow:"end",stroke:"black",to:free};
const shape={id:"box",kind:"shape",at:{x:0.5,y:0},width:1,height:1,rotation:0,shape:"rect",cornerRadius:0,fill:"",stroke:"",label:""};

test("structure errors precede version checks and deferred connector validation",()=>{
  const mixed={...board,schemaVersion:16,order:["bad","bad","lost","box"],assets:{a:{}},automation:{},scriptObjects:{},objects:{
    bad:{...link,id:"bad",from:{kind:"anchor",objectId:"box",portId:"east"},to:null,note:"",extra:1,label:null},
    box:{...shape,extra:true,width:0,shape:"round",label:null},
    text:{kind:"text",id:"text",extra:true},
    other:null
  }};
  assert.deepEqual(validateDocument(mixed),[
    {path:"order",message:"duplicate object bad"},
    {path:"order",message:"unknown object id"},
    {path:"assets.a",message:"invalid asset metadata"},
    {path:"objects.box.extra",message:"unsupported field"},
    {path:"objects.box.width",message:"expected a positive finite width"},
    {path:"objects.box.shape",message:"unsupported shape"},
    {path:"objects.box.label",message:"expected a string"},
    {path:"objects.text",message:"object absent from order"},
    {path:"objects.text.extra",message:"unsupported field"},
    {path:"objects.text",message:"invalid text object"},
    {path:"objects.other",message:"object absent from order"},
    {path:"objects.other",message:"invalid or mismatched object id"},
    {path:"schemaVersion",message:"附件引用使用版本 16"},
    {path:"schemaVersion",message:"日历使用版本 11，日期标注使用版本 12"},
    {path:"schemaVersion",message:"联动使用版本 9，扩展脚本与表格映射使用版本 10，每板最多一万个控件和 2 MiB 脚本"},
    {path:"objects.bad.from",message:"endpoint must be finite or bound to a valid port or object position"},
    {path:"objects.bad.to",message:"endpoint must be finite or bound to a valid port or object position"},
    {path:"objects.bad.extra",message:"unsupported field"},
    {path:"objects.bad.note",message:"invalid element note"},
    {path:"objects.bad",message:"invalid connector route or style"},
  ]);
});

test("invalid topics still report cycles in disconnected branches",()=>{
  const topic={text:"",collapsed:false,childIds:[]};
  const tree={...board,order:["map"],objects:{map:{id:"map",kind:"mindmap",origin:{x:0,y:0},rootId:"root",layout:"right",topics:{
    root:{...topic,id:"root",childIds:["branch","branch","absent"],note:"",date:"bad",task:{}},
    branch:{...topic,id:"branch",childIds:["root"]},
    lost:{...topic,id:"lost",childIds:["lost"],side:"right"},
  }}}};
  assert.deepEqual(validateDocument(tree),[
    {path:"objects.map.topics.root.task",message:"invalid task data"},
    {path:"objects.map.topics.root.date",message:"invalid topic date"},
    {path:"objects.map.topics.root.note",message:"invalid element note"},
    {path:"objects.map.topics.root",message:"child appears more than once: branch"},
    {path:"objects.map.topics.root",message:"unknown child id"},
    {path:"objects.map.topics.branch",message:"root cannot have a parent"},
    {path:"objects.map.topics.root",message:"tree cycle"},
    {path:"objects.map.topics.lost",message:"tree cycle"},
    {path:"objects.map.topics.lost",message:"topic unreachable from root"},
    {path:"objects.map.topics.lost",message:"side applies only to first-level branches"},
  ]);
});

test("a blocked dependent precedes its cyclic connector parents",()=>{
  const bound=(id:string,objectId:string)=>({...link,id,from:{kind:"anchor",objectId,along:0.5}});
  const cycle={...board,order:["a","b","c"],objects:{a:bound("a","b"),b:bound("b","c"),c:bound("c","b")}};
  assert.deepEqual(validateDocument(cycle),[
    {path:"objects.a",message:"cyclic connector binding"},
  ]);
});

test("legacy fractional geometry migrates only after structural validation",()=>{
  const doc={...board,order:["box"],objects:{box:shape}};
  assert.deepEqual(validateDocument(doc),[{path:"objects.box",message:"坐标和宽高必须为整数"}]);
  const migrated=readDocument(doc);
  assert.deepEqual(validateDocument(migrated),[]);
  assert.equal(migrated.schemaVersion,1);
});
