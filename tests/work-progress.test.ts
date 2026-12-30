import assert from "node:assert/strict";
import test from "node:test";
import {createCanvasTools} from "../app/canvas-tool-host.ts";
import {AssetVault} from "../features/image-assets.ts";
import {createLiveCommands} from "../platform/live-commands.ts";
import {SceneProjection} from "../scene/projector.ts";
import {EditorSession} from "../session/editor.ts";
import {progress} from "../skills/mg-work-progress/scripts/progress.mjs";

const main = "session-1", other = "session-2";
const data = {title:"长标题导出",now:"正在对比两种缩放比例",feedback:"等打印分支通过后交付",
  rows:[["复现","完成","已复现"],["修复","复验","第 2 轮"],["打印","进行中","对照分页"]]};

function workbench(){
  const editor = new EditorSession({schemaVersion:1,id:"qa",theme:"paper",objects:{},assets:{},order:[]},
    {offset:{x:0,y:0},zoom:1});
  const vault = new AssetVault([]),scene = new SceneProjection(editor.doc);
  editor.listen(change=>{scene.update(editor.doc,change);scene.setHidden(editor.hiddenIds);});
  const live = createLiveCommands({editor,vault,epoch:"qa",busy:()=>false});
  const tools = createCanvasTools({editor,vault:()=>vault,live:()=>live,scene,
    size:()=>({width:1600,height:900,usableWidth:1600,windowWidth:1600,windowHeight:900})});
  async function call(name:string,args:Record<string,unknown>){
    const result = (await tools.callTool(name,args)).structuredContent;
    if (!result.ok) throw Error(JSON.stringify(result));
    return result;
  }
  const revision = ()=>live.status().revision;
  const write = (stamp:string, next=data, key=main)=>progress(call,key,{board:"qa",stamp,data:next});
  const edit = (operations:unknown[])=>call("canvas_edit",{operations,baseRevision:revision(),operationId:crypto.randomUUID()});
  return {editor,revision,call,edit,write,scene};
}

test("progress checks all pages, keeps separate conversations clear and leaves the user's board in place",async()=>{
  const b = workbench();
  await b.edit(Array.from({length:101},(_,i)=>({op:"node",id:"n"+i,label:"笔记",x:i<100?i*300:740,y:i<100?-500:440})));
  const original = b.editor.doc, camera = b.editor.camera;
  const first = await b.write(b.revision());
  const second = await b.write(b.revision(),data,other);
  assert.notEqual(first.area,second.area);
  for(const result of [first,second]){
    const {min,max} = b.scene.group(result.area)!.bounds;
    for (const id of [...original.order,first.area,second.area]){
      if (result.area===id) continue;
      const rect = b.scene.group(id)!.bounds;
      assert.ok(max.x+64<=rect.min.x || max.y+64<=rect.min.y || min.x>=rect.max.x+64 || min.y>=rect.max.y+64);
    }
  }
  assert.deepEqual(b.editor.camera,camera);
  for(const id of original.order) assert.deepEqual(b.editor.doc.objects[id],original.objects[id]);
  assert.equal((await b.write(first.stamp)).changed,false);
  b.editor.undo();
  assert.ok(b.editor.doc.objects[first.area]);
  assert.ok(!b.editor.doc.objects[second.area]);
});

test("parallel work, feedback, retries and cancellations update in place and undo together",async()=>{
  const b = workbench(), first = await b.write(b.revision()), before = b.editor.doc;
  const next = {...data,now:"正在重新定位",feedback:"已确认改用 A4",
    rows:[["复现","进行中","新样例未复现"],["修复","受阻","等待复现"],["打印","取消","本轮跳过"],["纸型","待确认","需核对"]]};
  const retry = await b.write(first.stamp,next);
  assert.deepEqual(retry.at,first.at);
  const read = await progress(b.call,main,undefined);
  assert.ok(read.labels?.includes("已完成   0 / 3"));
  assert.ok(read.labels?.includes(next.feedback));
  assert.equal(read.stamp,retry.stamp);
  await assert.rejects(b.write(first.stamp),/已改变/);
  const completed = {...next,now:"复验已通过",rows:next.rows.map(([name,state])=>[name,state==="取消"?state:"完成","已核对"])};
  const finish = await b.write(retry.stamp,completed);
  assert.ok((await progress(b.call,main,undefined)).labels?.includes("已完成   3 / 3"));
  assert.equal((await b.write(finish.stamp,completed)).changed,false);
  b.editor.undo();
  b.editor.undo();
  assert.deepEqual(b.editor.doc,before);
});

test("stops on a switched board, user edits, locks, undo and read-only access",async()=>{
  const b = workbench(), first = await b.write(b.revision());
  await assert.rejects(progress(b.call,main,{board:"other",stamp:first.stamp,data}),/切换/);
  const id = first.area+".feedback";
  await b.edit([{op:"update",id,fields:{label:"保留我的意见"}}]);
  const changed = b.editor.doc;
  await assert.rejects(b.write(first.stamp),/已改变/);
  assert.equal(b.editor.doc,changed);
  await b.edit([{op:"setLocked",ids:[id],locked:true}]);
  await assert.rejects(b.write(first.stamp),/锁定/);
  b.editor.undo();
  b.editor.undo();
  b.editor.undo();
  await assert.rejects(b.write(first.stamp),/已改变/);
  assert.equal(b.editor.doc.order.length,0);
  await assert.rejects(b.write(b.revision()),/重做/);
  assert.ok(b.editor.canRedo);
  b.editor.setReadOnly(true);
  await assert.rejects(b.write(b.revision()),/只读/);
});

test("a concurrent user edit invalidates the plan without a partial progress area",async()=>{
  const b = workbench();
  async function race(name:string,args:Record<string,unknown>){
    const result = await b.call(name,args);
    if (name==="canvas_plan") await b.edit([{op:"node",id:"mine",label:"手写内容",x:420,y:300}]);
    return result;
  }
  await assert.rejects(progress(race,main,{board:"qa",stamp:b.revision(),data}),/STALE/);
  assert.deepEqual(b.editor.doc.order,["mine"]);
});

test("a new row never grows the area across a neighboring note",async()=>{
  const b = workbench(), first = await b.write(b.revision());
  await b.edit([{op:"node",id:"note",label:"保留",x:first.at.x+100,y:first.at.y+500}]);
  const before = b.editor.doc;
  await assert.rejects(b.write(first.stamp,{...data,rows:[...data.rows,["新分支","待办","等确认"]]}),/空间不足/);
  assert.equal(b.editor.doc,before);
});
