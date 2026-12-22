import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import type {BoardDocument} from "../core/document.ts";
import {readProjectInput,writeProjectArchive} from "../platform/project-archive.ts";
import {sampleAppSheet} from "../features/interaction-snapshot.ts";
import {initJSEngine} from "../features/js-engine.ts";
import {executeJS,scriptInput} from "../features/automation-runtime.ts";
import {automationCommand} from "../features/automation-commands.ts";
import {captureClipboard,decodeClipboard,encodeClipboard,pasteClipboard} from "../features/clipboard.ts";
import {EditorSession} from "../session/editor.ts";
import {AssetVault} from "../features/image-assets.ts";

const {document:doc}=await readProjectInput(await readFile(new URL("../docs/fixtures/Dawn-10.mgcanvas",import.meta.url)));
const available=()=>true,launch=doc.automation!.nodes!.launch.program!;
const camera={offset:{x:0,y:0},zoom:1};
await initJSEngine();

test("Dawn 10 stores native elements and TypeScript programs with portable static references",async()=>{
  assert.equal(doc.order.length,649);
  assert.equal(doc.scriptLibrary,undefined);
  assert.ok(doc.order.every(id=>!doc.objects[id].interaction?.script));
  assert.equal(launch.language,"ts");
  assert.deepEqual(launch.moduleNames,["晨星读数","高度曲线"]);
  assert.equal(launch.refs!["group-stage"],"group-stage");
  const source=async (key:string)=>(await readFile(new URL("../scripts/studio-js/dawn-"+key+".ts",import.meta.url),"utf8"))
    .replaceAll("\r\n","\n").trim();
  assert.equal(launch.source,await source("flight"));
  assert.equal(doc.automation!.modules!.晨星读数,await source("telemetry"));
  const preview=automationCommand(doc,{op:"previewAutomation",id:"launch",event:"frame",time:24,watch:["heightA","heightB"]},available);
  assert.deepEqual(preview.changes,[]);
  assert.equal((preview.report.watch as any).heightB.text,"15300 m");
  assert.throws(()=>automationCommand(doc,{op:"runAutomation",id:"launch",event:"frame",time:24},available),/预演/);
});

test("JS contact sheets isolate each frame, preserve order and never launch or write",()=>{
  const request={owner:"launch",times:[30,0,17,30]};
  const original=JSON.stringify(doc);
  const result=sampleAppSheet(doc,request);
  assert.equal(result.plannedWrites,0);
  assert.equal(result.duration,30);
  assert.equal(result.playing,true);
  assert.deepEqual(result.samples.map(s=>(s.objects.get("heightB") as any)?.text),["18000 m",undefined,"7800 m","18000 m"]);
  assert.deepEqual(result.samples[0],result.samples[3]);
  assert.throws(()=>sampleAppSheet(doc,{...request,events:[{event:"press"}]}),{path:"arguments.events"});
  assert.throws(()=>sampleAppSheet(doc,request,{hidden:new Set(["launch"])}),{code:"CONFLICT"});
  assert.throws(()=>sampleAppSheet(doc,request,{available:id=>id!=="scenario"}),{path:"arguments.times[0]"});
  assert.equal(JSON.stringify(doc),original);
});

test("JS contact sheets block private reads and non-frame operations",()=>{
  const request={owner:"launch",playing:false,times:[0,1]};
  function probe(source:string,original=doc){
    const nodes=original.automation!.nodes!;
    const launch={...nodes.launch,program:{source,language:"js" as const}};
    return sampleAppSheet({...original,automation:{...original.automation,nodes:{...nodes,launch}}},request);
  }
  const {samples}=probe('if(event.type!=="frame"||event.playing||state.touched)throw Error("reused"); state.touched=true;canvas.get("heightB").visible=event.time>0');
  assert.ok(samples[0].hidden.has("heightB")&&!samples[1].hidden.has("heightB"));
  for(const action of ["timeline.play()", "self.data.missions++", 'canvas.create("newObject")',
      'canvas.get("scenario").value="低燃料"', 'self.bind("value",self,"missions")'])
    assert.throws(()=>probe("if(event.time)"+action),{path:"arguments.times[1]"});
  const sensitive={...doc,objects:{...doc.objects,scenario:{...doc.objects.scenario,label:"密码"}}} as BoardDocument;
  assert.throws(()=>probe('canvas.get("heightB").text=canvas.get("scenario").value',sensitive),{path:"arguments.times[0]"});
  assert.equal(probe("return",sensitive).samples[0].objects.get("scenario")!.interaction!.value,"••••");
});

test("Dawn 10 timeline control events, manual recovery and recording persist independently of playback",async()=>{
  const editor=new EditorSession(doc,camera);
  function run(id:string,event="press",time=0,value?:string,playing=false){
    const result=automationCommand(editor.doc,{op:"runAutomation",id,event,time,value,playing},available);
    if(result.changes.length)assert.ok(editor.commitEdit({label:"执行",patches:result.changes},editor.generation));
    return result.clock;
  }
  assert.equal(run("scenario","change",0,"手动回收")?.action,"stop");
  assert.deepEqual(run("launch"),{action:"play",seconds:60,speed:1,loop:false});
  assert.equal(run("launch","press",4,undefined,true)?.action,"pause");
  assert.equal(run("launch","press",4)?.action,"resume");
  assert.deepEqual(run("scrub","change",4,"38"),{action:"seek",time:38});
  assert.throws(()=>run("deploy","press",37),/38/);
  run("deploy","press",38);
  assert.equal(editor.doc.automation!.nodes!.launch.data!.opened,38);
  run("record","press",41);
  const {document:saved}=await readProjectInput(await writeProjectArchive(editor.doc,new Map()));
  assert.deepEqual(saved.automation!.nodes!.record.data!.last,{time:41,mode:"手动回收",first:26,second:26});
  assert.equal(saved.automation!.nodes!.launch.data!.missions,1);
  assert.equal(run("restart")?.action,"stop");
  assert.equal(editor.doc.automation!.nodes!.launch.data!.opened,-1);
  assert.equal(editor.doc.automation!.nodes!.launch.data!.missions,1);
  assert.equal(doc.automation!.nodes!.launch.data!.missions,0);
});

test("Dawn 10 projection checks tower clearance, canopy timing and touchdown across five trajectories",()=>{
  for(const [mode,opened,start] of [["标准任务",-1,40],["手动回收",38,38],["手动回收",-1,46],
    ["低燃料",-1,40],["信号中断",-1,40]] as const){
    const editor=new EditorSession(doc,camera);
    const configure=(id:string,extra:Record<string,unknown>={})=>{
      const plan=automationCommand(editor.doc,{op:"runAutomation",id,...extra},available);
      if(plan.changes.length)editor.commitEdit({label:id,patches:plan.changes},editor.generation);
    };
    configure("scenario",{value:mode});
    if(opened>0)configure("deploy",{time:opened});
    const snapshot=scriptInput(editor.doc,launch,available);
    for(const t of [0,5.2,6,7.5,13,17,21,24,27,30,35,38,38.5,41,45,46,47,49,57,58,60]){
      const {fields,hidden,data}=executeJS(editor.doc,"launch",launch,available,{type:"frame",time:t},{},snapshot);
      const path=(id:string)=>{
        const p=fields.get(id);assert.ok(p?.kind==="path",id);return p;
      };
      const top=(id:string)=>{
        const p=path(id);return p.at.y+Math.min(...p.vertices.map(v=>v.y));
      };
      const text=(id:string)=>{
        const item=fields.get(id)??doc.objects[id];assert.ok(item.kind==="text");return item.text;
      };
      assert.equal(data.size,0);
      assert.ok(top("pod-2")>=108);
      assert.equal(hidden.has("chute"),t<=start||t>=58);
      if(!hidden.has("chute"))for(const key of doc.flowGroups!.members["group-chute"])assert.ok(top(key)>=108);
      if(t===24){
        assert.equal(text("heightB"),mode==="信号中断"?"—":mode==="低燃料"?"12240 m":"15300 m");
        assert.ok(top("arm")>path("stage").at.y+80);
      }
      if(t===38&&mode==="手动回收"&&opened<0)assert.equal(text("phaseLabel"),"等待开伞");
      if(t>=49)assert.deepEqual(path("stage").at,{x:582,y:546});
      if(t>=58)assert.deepEqual(path("pod").at,{x:1302,y:560});
      if(t===60)assert.equal(text("fuelA"),mode==="低燃料"?"2%":"16%");
    }
  }
});

test("the entire launch scene can move to another board with colliding module names, without old coordinates",async()=>{
  const vault=new AssetVault();
  const packet=decodeClipboard(encodeClipboard(captureClipboard(doc,doc.order,vault)!))!;
  const remote:BoardDocument={schemaVersion:1,objects:{},assets:{},order:[],id:"remote",theme:"paper",
    automation:{modules:{晨星读数:"export const readings=0"}}};
  const editor=new EditorSession(remote,camera);
  assert.ok(pasteClipboard(editor,vault,packet,{delta:{x:2500,y:200}}));
  const {document:copied}=await readProjectInput(await writeProjectArchive(editor.doc,new Map()));
  const [key,node]=Object.entries(copied.automation!.nodes!).find(([,v])=>v.program?.refs?.["group-stage"])!;
  const program=node.program!,ref=program.refs!;
  assert.notEqual(key,"launch");
  assert.notEqual(ref["group-stage"],"group-stage");
  assert.equal(program.source,launch.source);
  assert.equal(program.modules!.晨星读数,doc.automation!.modules!.晨星读数);
  assert.equal(copied.automation!.modules!.晨星读数,"export const readings=0");
  const result=executeJS(copied,key,program,available,{type:"frame",time:49});
  const stage=copied.flowGroups!.members[ref["group-stage"]!][0];
  const item=result.fields.get(stage);
  assert.ok(item?.kind==="path");
  assert.deepEqual(item.at,{x:3082,y:746});
  editor.undo();
  assert.deepEqual(editor.doc.order,[]);
});
