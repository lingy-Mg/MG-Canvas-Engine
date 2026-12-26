import {test} from "node:test";
import assert from "node:assert/strict";
import {assertDocument,type BoardDocument} from "../core/document.ts";
import {automationNode} from "../core/automation.ts";
import {newComponent} from "../features/components.ts";
import {scriptObjects} from "../features/script-objects.ts";
import {initJSEngine} from "../features/js-engine.ts";
import {automationCommand} from "../features/automation-commands.ts";
import {AssetVault} from "../features/image-assets.ts";
import {commitWeb} from "../features/web-component.ts";
import {webActions,webEvent} from "../features/web-program.ts";
import {encodeProjectArchive,readProjectInput} from "../platform/project-archive.ts";
import {EditorSession} from "../session/editor.ts";

await initJSEngine();
const camera={offset:{x:0,y:0},zoom:1};
const status=()=>({url:"/a/index.html",ready:true,canGoBack:false});
function setup(){
  const button=newComponent("button","b",{x:0,y:0});
  const doc:BoardDocument={schemaVersion:9,id:"board",theme:"paper",objects:{b:button},order:["b"],assets:{}};
  const e=new EditorSession(doc,camera),vault=new AssetVault();
  const {id}=commitWeb(e,vault,{kind:"project",entry:"a/index.html",files:["a/index.html","b/index.html"].map(path=>
    ({path,bytes:new TextEncoder().encode("<p>"+path+"</p>")}))},{x:200,y:0},e.generation);
  const program=(target:string,source:string)=>{
    const result=automationCommand(e.doc,{op:"setProgram",language:"ts",source,id:target},()=>true);
    assert(e.commitEdit({label:"code",patches:result.changes},e.generation));
  };
  return {e,vault,id,program};
}

test("a web script receives typed events, updates a button and replies over its own port",async()=>{
  const {e,id,vault,program}=setup();
  assert.equal(scriptObjects(e.doc).resolve("Web01").id,id);
  program(id,`
    if (event.type === "message" && event.name === "pick") {
      if (self.kind !== "web" || self.source !== "project" || self.entry !== "a/index.html" ||
        !self.ready || self.canGoBack || self.url !== event.url || canvas.query({control:"web"})[0] !== self) throw Error("wrong page")
      canvas.get("按钮01").text = event.data.title
      self.data.last = event.value.title
      self.send("picked", {title: self.data.last})
    }
  `);
  assert.equal(automationNode(e.doc,id).program?.event,"web");
  const event=webEvent(JSON.stringify({type:"message",name:"pick",data:{title:"灯塔"},id:"wrong",url:"wrong"}),status().url)!;
  const result=automationCommand(e.doc,{op:"runAutomation",id},()=>true,{},{status,event});
  assert.deepEqual(result.web,[{id,action:"send",name:"picked",data:{title:"灯塔"}}]);
  assert(e.commitEdit({label:"event",patches:result.changes},e.generation));
  const after=e.doc;
  assert.equal(after.objects.b.kind==="shape"&&after.objects.b.label,"灯塔");
  e.undo();assert.equal(automationNode(e.doc,id).data,undefined);
  const reopened=(await readProjectInput(await encodeProjectArchive(after,vault))).document;
  assert.equal(automationNode(reopened,id).data?.last,"灯塔");
  assert.equal(scriptObjects(reopened).identify({id})?.id,"Web01");
  assert.equal(automationNode(reopened,id).program?.event,"web");
});

test("canvas controls can address Web by ID and preview without delivering messages",()=>{
  const {e,id,program}=setup();
  program("b",`const web=canvas.get("Web01")
    web.move(5,0).postMessage(42).navigate("../b/?q=1#anchor")`);
  assert.equal(automationNode(e.doc,"b").program?.refs?.Web01,id);
  const preview=automationCommand(e.doc,{op:"previewAutomation",id:"b"},()=>true);
  assert.equal(preview.web,undefined);assert.equal(preview.report.webActions,2);
  assert.deepEqual(preview.changes,[]);
  const run=()=>automationCommand(e.doc,{op:"runAutomation",id:"b"},()=>true);
  assert.deepEqual(run().web,[{id,action:"send",name:"message",data:42},{id,action:"navigate",url:"../b/?q=1#anchor"}]);
  assert.throws(()=>automationCommand(e.doc,{op:"runAutomation",id:"b"},key=>key!==id));
  for(const action of ["reload","back","home"]){
    program("b",'canvas.get("Web01").'+action+'()');
    assert.deepEqual(run().web,[{id,action}]);
    assert.throws(()=>automationCommand(e.doc,{op:"previewAutomation",event:"frame",id:"b"},()=>true),/动画帧/);
  }
  program("b",'canvas.get("Web01").reload().send("x")');
  assert.throws(run,/加载/);
  program("b",'__web.push({id:"b",action:"reload"})');
  assert.throws(run,/目标不是/);
});

test("a published attachment number and a pre-existing name survive Web support",()=>{
  const {e,id,vault}=setup();
  const doc={...e.doc,scriptObjects:{ids:{b:"按钮01",[id]:"附件02"},last:{"按钮":1,"附件":2},names:{b:"Web01"}}};
  assertDocument(doc);
  const old=new EditorSession(doc,camera);
  const page=commitWeb(old,vault,{kind:"empty"},{x:10,y:340},old.generation);
  assertDocument(old.doc);
  const index=scriptObjects(old.doc);
  assert.equal(index.resolve("Web01").id,"b");
  assert.equal(index.resolve("附件02").id,id);
  assert.equal(index.resolve("Web02").id,page.id);
});

test("only bounded, named data can pass from a page or script",()=>{
  const packet=(type:string,data:unknown,name="field")=>webEvent(JSON.stringify({type,name,data}),"/a");
  for(const type of ["click","change","message"])assert.equal(packet(type,false)?.value,false);
  for(const type of ["load","frame","press","setProgram"])assert.equal(packet(type,1),undefined);
  assert.equal(webEvent("{",""),undefined);
  assert.equal(webEvent({type:"message",name:"x",data:1},""),undefined);
  assert.equal(packet("change","x".repeat(65536)),undefined);
  assert.equal(packet("message",1,""),undefined);
  let deep:unknown=0;
  for(let i=0;i<20;i++)deep=[deep];
  assert.equal(packet("message",deep),undefined);
  assert.throws(()=>webActions(new Array(33).fill({id:"w",action:"send",name:"x",data:1}),()=>{}));
  assert.throws(()=>webActions([{id:"w",action:"send",name:"x",data:deep}],()=>{}));
});
