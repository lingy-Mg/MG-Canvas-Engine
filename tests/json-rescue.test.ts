import assert from "node:assert/strict";
import test from "node:test";
import {assertDocument,type BoardDocument} from "../core/document.ts";
import {AssetVault} from "../features/image-assets.ts";
import {parseDamagedJson,rescueJsonProject} from "../platform/json-rescue.ts";
import {decodeBase64,decodeProject,encodeProject} from "../platform/project.ts";
import {readRecoverableProjectInput,readValidatedProjectInput} from "../platform/project-archive.ts";
import {png} from "./fixtures/images.ts";
import {mixed} from "./fixtures/mixed.ts";

const left={kind:"shape",id:"left",at:{x:10,y:20},label:"合法的 ,} 、\\\" 和 [ , ]"};
const right={kind:"text",id:"right",at:{x:250,y:110},text:"仍可编辑"};
const editable={format:"mg-canvas.project",version:3,id:"fixture",objects:[left,right]};
const base:BoardDocument={schemaVersion:1,id:"fixture",theme:"paper",assets:{},
  objects:{note:mixed.objects.note},order:["note"]};
function recover(text:string){
  assert.throws(()=>decodeProject(text));
  const result=rescueJsonProject(text);
  assert(result?.rescueIssues?.length);
  assertDocument(result.document);
  const saved=encodeProject(result.document,new AssetVault(result.assets),result);
  const check=decodeProject(saved);
  assert.deepEqual(structuredClone(check.document),structuredClone(result.document));
  assert.deepEqual(check.assets,result.assets);
  return result;
}

test("only the interactive reader accepts an isolated bad value and a trailing comma",async()=>{
  const broken=JSON.stringify(editable).replace('},{','},(globalThis.shouldNeverRun=true),{').replace('}]}','},],}');
  await assert.rejects(readValidatedProjectInput(broken));
  const result=await readRecoverableProjectInput(broken);
  const {document:doc}=recover(broken);
  assert.equal(doc.order.length,3);
  assert.equal(doc.objects.left.kind==="shape"&&doc.objects.left.label,left.label);
  assert.equal(doc.objects.right.kind==="text"&&doc.objects.right.text,right.text);
  assert(result.rescueIssues?.some(item=>item.path==="objects[1]"&&item.placeholder));
  assert(result.rescueIssues?.some(item=>item.reason.includes("尾逗号")));
  assert(!("shouldNeverRun" in globalThis));
});

test("a malformed field retains its original path in a native ZIP manifest",()=>{
  const raw={format:"mg-canvas.archive",version:1,document:base};
  const text=JSON.stringify(raw).replace('"width":200','"width":bad');
  const parsed=parseDamagedJson(text);
  assert(parsed);
  assert.equal(parsed.issues[0].path,"document.objects.note.width");
  assert.equal(parsed.issues[0].objectId,"note");
  assert.deepEqual(JSON.parse(JSON.stringify(parsed.value)),{
    ...raw,document:{...base,objects:{note:{...mixed.objects.note,width:null}}},
  });
  assert.equal(rescueJsonProject(text),undefined);
  assert.deepEqual(parseDamagedJson(JSON.stringify(raw))?.issues,[]);
});

test("syntax-only damage on a valid object is locatable in indexed and dotted-key inputs",()=>{
  const edited=recover(JSON.stringify(editable).replace('},{',' ,},{'));
  assert.equal(edited.rescueIssues?.[0].objectId,"left");
  const note={...mixed.objects.note,id:"note.width"};
  const raw={...base,objects:{...base.objects,[note.id]:note},order:["note",note.id]};
  const wire=JSON.stringify({format:"mg-canvas.project",version:1,document:raw,assets:{}});
  const broken=wire.replace('}},"order"',',}},"order"');
  const result=recover(broken);
  assert.deepEqual(result.document,raw);
  assert.equal(result.rescueIssues?.[0].objectId,"note.width");
});

test("a missing member separator stays inside its record and does not change string content",()=>{
  const text=JSON.stringify(editable).replace('},{','},{"id":"broken" "kind":"text"},{');
  const result=recover(text);
  const {objects,order}=result.document;
  assert.equal(order.length,3);
  assert.equal(objects.left.kind==="shape"&&objects.left.label,left.label);
  assert.equal(objects.right.kind==="text"&&objects.right.text,right.text);
  assert(result.rescueIssues?.some(item=>item.path==="objects[1]"&&item.placeholder));
});

test("the editable reader reports old fractional geometry instead of silently opening it",()=>{
  const result=recover(JSON.stringify({...editable,objects:[{...right,at:{x:3.7,y:5}}]}));
  const item=result.document.objects.right;
  assert(item.kind==="text"&&item.at.x===4&&item.text===right.text);
  assert(result.rescueIssues?.some(issue=>issue.path==="objects[0]"&&issue.objectId==="right"));
});

test("bad editable rows do not erase neighbours, links, defaults or duplicate content",()=>{
  const damaged={...editable,objects:[left,
    {kind:"table",id:"broken",cells:[["x"],[]]},
    {...right,id:"left"},
    {kind:"shape",id:"target",at:{x:340,y:210}},
    {kind:"connector",id:"line",from:"left",to:"target"}],
    view:{zoom:0},groups:["left"],lockedIds:["target"],extraMetadata:true};
  const {document:doc,rescueIssues}=recover(JSON.stringify(damaged));
  assert.equal(doc.order.length,5);
  const duplicate=doc.objects[doc.order[2]];
  assert(duplicate.kind==="text"&&duplicate.text===right.text&&duplicate.id!=="left");
  const link=doc.objects.line;
  assert(link.kind==="connector"&&link.from.kind==="anchor"&&link.from.objectId==="left");
  assert.deepEqual(doc.layerLocks?.ids,["target"]);
  for(const path of ["objects[1]","objects[2].id","view","groups","extraMetadata"])
    assert(rescueIssues?.some(item=>item.path===path),path);
});

test("corrupt editable resources are isolated and a valid bitmap reopens byte-for-byte",()=>{
  const image={kind:"image",at:{x:250,y:5},width:48,height:30};
  const meta={mime:"image/png",pixelWidth:8,pixelHeight:5};
  const wire={...editable,objects:[left,{...image,id:"missing",assetId:"bad"},{...image,id:"ok",assetId:"good"}],
    assets:[{...meta,id:"bad",base64:"!!!!"},{...meta,id:"good",base64:png},{...meta,id:"good",base64:""}]};
  const result=recover(JSON.stringify(wire));
  assert.equal(result.assets.length,1);
  assert.deepEqual(result.assets[0].bytes,decodeBase64(png,4096));
  assert.equal(result.document.objects.ok.kind,"image");
  assert(result.rescueIssues?.some(item=>item.path==="assets[0].base64"));
  assert(result.rescueIssues?.some(item=>item.objectId==="missing"&&item.placeholder));
});

test("legacy numbered packed cards retain their original content and valid public identity",()=>{
  const card={...mixed.objects["shape-start"],id:"memo",label:"旧版便签",content:{kind:"sticky" as const,fontSize:16}};
  const wire=JSON.parse(encodeProject({...base,objects:{memo:card},order:["memo"]},new AssetVault()));
  assert.match(wire.document.objects.memo.stroke,/^mgcanvas:card-style/);
  wire.document.scriptObjects={ids:{memo:"便签07"},last:{便签:7},names:{memo:"验收记录"}};
  wire.document.order.push("lost");
  const result=recover(JSON.stringify(wire));
  assert.deepEqual(result.document.objects.memo,card);
  assert.deepEqual(result.document.scriptObjects,wire.document.scriptObjects);
  assert(result.rescueIssues?.some(item=>item.path==="document.order"));
});

test("legacy style overlays, attachment bytes and independent objects survive another invalid entry",()=>{
  const shape=mixed.objects["shape-start"];
  const doc={...base,objects:{...base.objects,[shape.id]:shape},order:["note",shape.id]};
  const wire=JSON.parse(encodeProject(doc,new AssetVault()));
  wire.document.assets={bin:{id:"bin",mime:"application/octet-stream",byteLength:3}};
  wire.assets={bin:"AQID",extra:"AA=="};
  wire.flowLabelSizes={[shape.id]:18,missing:23};
  wire.document.scriptObjects={ids:{},last:{unknown:7}};
  const result=recover(JSON.stringify(wire));
  const item=result.document.objects[shape.id];
  assert(item.kind==="shape"&&item.labelFontSize===18);
  assert.deepEqual(result.assets[0].bytes,Uint8Array.of(1,2,3));
  for(const path of ["flowLabelSizes.missing","document.scriptObjects","assets.extra"])
    assert(result.rescueIssues?.some(issue=>issue.path===path),path);
});

test("a sparse error in a large legacy style column isolates one row, including nested topic data",()=>{
  const items=Array.from({length:100},(_,i)=>({...mixed.objects["shape-start"],id:"node-"+i}));
  const map=mixed.objects["map-a"];
  const doc={...base,objects:{...Object.fromEntries(items.map(item=>[item.id,item])),[map.id]:map},
    order:[...items.map(item=>item.id),map.id]};
  const wire=JSON.parse(encodeProject(doc,new AssetVault()));
  wire.flowLabelSizes=Object.fromEntries(items.map((item,i)=>[item.id,i===47?-1:18]));
  wire.topicNotes={[map.id]:{"child-a":"正常备注","child-b":13}};
  const result=recover(JSON.stringify(wire));
  for(const item of items){
    const restored=result.document.objects[item.id];
    assert(restored.kind==="shape"&&restored.labelFontSize===(item.id==="node-47"?undefined:18));
  }
  const restored=result.document.objects[map.id];
  assert(restored.kind==="mindmap"&&restored.topics["child-a"].note==="正常备注");
  for(const [path,id] of [["flowLabelSizes.node-47","node-47"],["topicNotes.map-a.child-b","map-a"]])
    assert(result.rescueIssues?.some(issue=>issue.path===path&&issue.objectId===id),path);
});

test("bare legacy snapshots keep readable content without guessing unavailable originals",()=>{
  const result=recover(JSON.stringify(mixed));
  assert.deepEqual(result.document.objects.note,mixed.objects.note);
  assert.equal(result.assets.length,0);
  assert(result.rescueIssues?.some(issue=>issue.objectId==="picture"&&issue.placeholder));
});

test("never guess a format, future schema, unresolved boundary, encryption or empty board",()=>{
  const texts=[
    JSON.stringify({...editable,version:999}),JSON.stringify({...editable,baseVersion:999}),
    JSON.stringify({...editable,format:"another-project"}),JSON.stringify({...editable,objects:[],invalid:true}),
    JSON.stringify({format:"mg-canvas.archive",version:2,document:base}),
    JSON.stringify({format:"mg-canvas.project",version:1,document:{...base,schemaVersion:999},assets:{}}),
    JSON.stringify({...editable,version:999}).replace("},{","},bad,{"),
    JSON.stringify(editable).slice(0,-3),JSON.stringify(editable).replace('"left"','"left'),
    "\u0089MGCE\r\n\u001a"+JSON.stringify(editable),"", "{}", "[]",
  ];
  for(const text of texts)assert.equal(rescueJsonProject(text),undefined);
  assert.equal(parseDamagedJson(texts[4]),undefined);
  assert.equal(parseDamagedJson(texts[5]),undefined);
  assert.equal(parseDamagedJson(texts[6]),undefined);
  assert.equal(rescueJsonProject(JSON.stringify(editable)),undefined);
});
