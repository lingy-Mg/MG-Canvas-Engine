import {test} from "node:test";
import assert from "node:assert/strict";
import {demo} from "../app/demo.ts";
import {captureView,geometryFor,mergeBounds,readMemory,rememberGeometry,restoredView,sameView,viewCamera} from "../app/desktop-placement.ts";
import {AssetVault} from "../features/image-assets.ts";
import {encodeProject,readProjectNames} from "../platform/project.ts";
import {encodeProjectArchive,readProjectInput} from "../platform/project-archive.ts";

test("board center and zoom survive a different viewport and every native encoding",async()=>{
  const view=captureView({offset:{x:800,y:-300},zoom:2},1200,800)!;
  assert.deepEqual(view,{center:{x:-100,y:350},zoom:2});
  assert.deepEqual(viewCamera(view,800,600),{offset:{x:600,y:-400},zoom:2});
  const vault=new AssetVault(),names={title:"View",view};
  for(const data of [await encodeProjectArchive(demo,vault,names),encodeProject(demo,vault,names,"editable"),encodeProject(demo,vault,names)]){
    const project=await readProjectInput(data);
    assert.deepEqual(project.view,view);
    assert.equal(project.document.id,demo.id);
  }
  assert.equal((await readProjectInput(await encodeProjectArchive(demo,vault))).view,undefined);
});

test("preview and opened board use the same view preference and fallback",()=>{
  const file={center:{x:50,y:-20},zoom:.8},local={center:{x:0,y:15},zoom:1.25};
  assert.equal(restoredView("local",file,local),local);
  assert.equal(restoredView("local",file),file);
  assert.equal(restoredView("file",file,local),file);
  assert.equal(restoredView("file",undefined,local),undefined);
  assert.equal(restoredView("fit",file,local),undefined);
  assert.equal(restoredView("local",undefined),undefined);
});

test("unusable views fall back without rejecting the board",()=>{
  for(const view of [null,{}, {zoom:Infinity,center:{x:0,y:0}},{zoom:1,center:{x:NaN,y:0}},
    {zoom:0,center:{x:0,y:0}},{zoom:1,center:{x:1e30,y:0}}])
    assert.deepEqual(readProjectNames({title:"Board",view}),{title:"Board"});
});

test("window position is independent of size and maximization",()=>{
  const local={x:-1200,y:20,width:900,height:600,maximized:false};
  const global={x:300,y:10,width:1200,height:800,maximized:true};
  assert.deepEqual(mergeBounds(global,global,local),{...global,x:-1200,y:20});
  assert.deepEqual(mergeBounds(global,local),{...local,x:300,y:10});
  assert.deepEqual(mergeBounds(local),local);
});

test("invalid window memory does not discard other settings or the local view",()=>{
  const view={center:{x:120,y:220},zoom:1.25},windowPosition={x:-1000,y:50},windowSize={width:860,height:620,maximized:true};
  assert.deepEqual(readMemory({windowSize,windowPosition,view}),{windowSize,windowPosition,view});
  for(const bad of [null,false,"",[],{}, {...windowSize,height:0},{...windowSize,width:2**32},{...windowSize,maximized:"true"}])
    assert.deepEqual(readMemory({windowSize:bad,windowPosition,view}),{windowPosition,view});
  assert.deepEqual(readMemory({windowSize,windowPosition:{x:0,y:2**31},view}),{windowSize,view});
  assert.deepEqual(readMemory(null),{});
});

test("viewport resize and floating point noise do not count as navigating a board",()=>{
  const original={center:{x:1/3,y:-42.01},zoom:1.17};
  const restored=captureView(viewCamera(original,789,554),789,554);
  assert.ok(sameView(original,restored));
  assert.ok(!sameView(original,{...original,zoom:1.18}));
  assert.ok(!sameView(original,{...original,center:{x:1,y:-42.01}}));
  assert.ok(!sameView(original,undefined));
});

test("size and position retain independent DPI even when only one is remembered",()=>{
  const display={id:"d".repeat(64),x:-2560,y:-100,scale:1.5};
  const current={x:100,y:120,width:900,height:640,maximized:false,scale:1,layout:"a".repeat(64),
    display:{id:"c".repeat(64),x:0,y:0,scale:1}};
  const position={x:-2000,y:240,display},size={width:1200,height:900,maximized:true,scale:1.25};
  assert.deepEqual(mergeBounds(current,size),{...current,...size});
  assert.deepEqual(mergeBounds(current,undefined,position),{...current,...position});
  assert.deepEqual(mergeBounds(current,size,position),{...current,...size,...position});
  const legacy=mergeBounds(current,{width:900,height:650,maximized:false},{x:-500,y:50});
  assert.equal(legacy.display,undefined);
  assert.equal(legacy.scale,undefined);
});

test("closing without a secondary display does not discard the docked window or local view",()=>{
  const view={center:{x:0,y:45},zoom:1.25};
  const docked={x:-2200,y:130,width:1440,height:960,maximized:true,scale:1.5,layout:"a".repeat(64),
    display:{id:"1".repeat(64),x:-2560,y:0,scale:1.5}};
  const single={x:120,y:100,width:920,height:650,maximized:false,scale:1,layout:"b".repeat(64),
    display:{id:"2".repeat(64),x:0,y:0,scale:1}};
  const memory=readMemory({view});
  rememberGeometry(memory,docked,true,true);
  rememberGeometry(memory,single,true,true);
  const reopened=readMemory(JSON.parse(JSON.stringify(memory)));
  const restore=(layout:string)=>{
    const record=geometryFor(reopened,layout);
    return mergeBounds({...single,layout},record.windowSize,record.windowPosition);
  };
  assert.deepEqual(restore(docked.layout),docked);
  assert.deepEqual(restore(single.layout),single);
  assert.deepEqual(restore("c".repeat(64)),{...single,layout:"c".repeat(64)});
  rememberGeometry(reopened,{...docked,width:1350,x:-1900},true,false);
  assert.deepEqual(restore(docked.layout),{...docked,width:1350});
  assert.deepEqual(restore(single.layout),single);
  assert.deepEqual(reopened.view,view);
  for(const id of "123456")rememberGeometry(reopened,{...single,layout:id.repeat(64)},false,true);
  assert.deepEqual(Object.keys(reopened.layouts!),[..."6543"].map(c=>c.repeat(64)));
});

test("broken DPI and monitor metadata fall back to physical rectangles independently",()=>{
  const size={width:900,height:650,maximized:false},position={x:90,y:100},layout="f".repeat(64);
  const record={windowSize:{...size,scale:0},windowPosition:{...position,display:{id:layout,x:0,y:0,scale:1e9}}};
  const entry=readMemory({...record,layouts:{[layout]:record,broken:record}});
  assert.deepEqual(entry,{windowSize:size,windowPosition:position,layouts:{[layout]:{windowSize:size,windowPosition:position}}});
});
