import assert from "node:assert/strict";
import test from "node:test";
import {createCanvasTools} from "../app/canvas-tool-host.ts";
import {AssetVault} from "../features/image-assets.ts";
import {shapePreset} from "../features/flow.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {createLiveCommands} from "../platform/live-commands.ts";
import {SceneProjection} from "../scene/projector.ts";
import {EditorSession} from "../session/editor.ts";
import {boardTransport,progress,waitForChoice} from "../skills/mg-work-progress/scripts/progress.mjs";

const main = "session-1", other = "session-2";
const data = {title:"长标题导出",now:"正在对比两种缩放比例",feedback:"等打印分支通过后交付",
  rows:[["复现","完成","已复现"],["修复","复验","第 2 轮"],["打印","进行中","对照分页"]]};

function workbench(count=0){
  const order=Array.from({length:count},(_,i)=>"outer"+i);
  const objects=Object.fromEntries(order.map((id,i)=>[id,{...shapePreset("process",
    {x:2500+(i%100)*300,y:900+Math.floor(i/100)*120},id),label:"其他区域的资料"}]));
  const editor = new EditorSession({schemaVersion:1,id:"qa",theme:"paper",objects,assets:{},order},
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

test("radio selection is tentative until the user confirms, persists, and can be revised",async()=>{
  const b=workbench(), e=b.editor;
  const pending={...data,choice:["保留字号并分页","缩小字号放一页"],rows:[...data.rows,["版式","待确认","请选择"]]};
  const first=await b.write(b.revision());
  const panel=await b.write(first.stamp,pending);
  const pick=panel.area+".pick", submit=panel.area+".submit";
  const read=()=>progress(b.call,main,undefined);
  const select=(input:string)=>b.edit([{op:"triggerInteraction",id:pick,input}]);
  const click=()=>b.edit([{op:"triggerInteraction",id:submit}]);
  assert.equal((await read()).choice?.selected,null);
  await assert.rejects(click(),/未启用/);
  await select(pending.choice[0]);
  await select(pending.choice[1]);
  const draft=await read();
  assert.equal(draft.choice?.selected,pending.choice[1]);
  assert.equal(draft.choice?.confirmed,null);
  await assert.rejects(b.write(draft.stamp,{...data,rows:pending.rows}),/保留单选/);
  await assert.rejects(b.write(panel.stamp,pending),/已改变/);
  await b.write(draft.stamp,{...pending,now:"其他分支继续工作"});
  assert.equal((await read()).choice?.selected,pending.choice[1]);
  await click();
  assert.equal((await read()).choice?.confirmed,pending.choice[1]);
  await select(pending.choice[0]);
  assert.equal((await read()).choice?.confirmed,null);
  await click();
  const accepted=await read();
  assert.equal(accepted.choice?.confirmed,pending.choice[0]);
  const reopened=decodeProject(encodeProject(e.doc,new AssetVault([]))).document;
  assert.equal(reopened.objects[pick].interaction?.value,pending.choice[0]);
  assert.deepEqual(reopened.objects[submit].interaction,e.doc.objects[submit].interaction);
  await assert.rejects(b.write(accepted.stamp,{...data,rows:[...data.rows,["版式","完成",pending.choice[1]]]}),/保留单选/);
  await b.write(accepted.stamp,{...data,rows:[...data.rows,["版式","完成",pending.choice[0]]]});
  assert.ok(!e.doc.objects[pick] && !e.doc.objects[submit]);
});

test("a seven-row recap fits above a nearby mind map without moving either one",async()=>{
  const b=workbench();
  const rows=[...data.rows,["排版","完成","两页"],["版式","完成","原字号"],["打包","完成","合并"],["复核","完成","页序正确"]];
  const first=await b.write(b.revision(),{...data,rows});
  const {x,y}=first.at;
  await b.edit([{op:"mindmap",id:"notes",x:x+200,y:y+900,markdown:"# 保留"}]);
  const bounds=b.scene.group("notes")!.bounds;
  await b.edit([{op:"update",id:"notes",fields:{origin:{x:x+200,y:y+900+(y+807-bounds.min.y)}}}]);
  const neighbor=b.editor.doc.objects.notes;
  const decision={task:"打包",question:"两页样张要存成几个文件？",context:"排版已确认。",
    answer:"合并",result:"一个文件。",next:"复核完成。"};
  const completed={...data,rows,decision};
  const recap=await b.write(first.stamp,completed);
  assert.deepEqual(recap.at,first.at);
  assert.deepEqual(b.editor.doc.objects.notes,neighbor);
  assert.ok(b.scene.group("notes")!.bounds.min.y-b.scene.group(first.area)!.bounds.max.y>=64);
});

test("a standalone decision keeps its question, scope and exact answer through review",async()=>{
  const b=workbench();
  const decision={task:"样张打包",question:"两页样张要存成几个 PDF 文件？",
    context:"字号和分页已经确定，这次只选文件数量。",next:"确认后核对文件数和页序。"};
  const pending={...data,decision,choice:["合并为一份 PDF","按页拆成两份 PDF"],
    impacts:["生成一个双页文件","每页单独保存"],rows:[...data.rows,[decision.task,"待确认","等文件数量"]]};
  const panel=await b.write(b.revision(),pending);
  function label(key:string){
    const obj=b.editor.doc.objects[panel.area+"."+key];
    assert.ok(obj.kind==="shape");
    return obj.label;
  }
  assert.equal(panel.choice?.question,decision.question);
  assert.equal(label("hint"),decision.task);
  assert.equal(label("topic"),pending.title);
  assert.equal(label("context"),decision.context);
  assert.equal(label("next"),decision.next);
  const answer=pending.choice[0];
  await b.edit([{op:"triggerInteraction",id:panel.area+".pick",input:answer}]);
  const draft=await progress(b.call,main,undefined);
  assert.equal(label("feedback"),decision.question);
  assert.equal(label("receipt"),pending.impacts[0]);
  const switched={...pending,decision:{...decision,question:"要改字号吗？"}};
  await assert.rejects(b.write(draft.stamp,switched),/原问题/);
  await b.edit([{op:"triggerInteraction",id:panel.area+".submit"}]);
  const accepted=await waitForChoice(b.call,main,"qa",panel.choice!.ticket);
  const recap={...data,rows:[...data.rows,[decision.task,"完成",answer]],
    decision:{...decision,answer,result:"两页放在同一个文件内。",next:"页序已核对。"}};
  const wrong={...recap,decision:{...recap.decision,answer:"一份"}};
  await assert.rejects(b.write(accepted.stamp!,wrong),/不符/);
  const done=await b.write(accepted.stamp!,recap);
  assert.equal(label("feedback"),decision.question);
  assert.equal(label("answer"),answer);
  assert.equal(label("tag"),"已确认");
  assert.equal(label("next"),recap.decision.next);
  assert.ok(!b.editor.doc.objects[panel.area+".pick"]);
  await b.write(done.stamp,{...data,rows:recap.rows});
  assert.ok(!b.editor.doc.objects[panel.area+".answer"]);
  assert.equal(label("feedback"),data.feedback);
});

test("dragging the whole section leaves its pending question live, moving one card does not",async()=>{
  const b=workbench(), e=b.editor;
  const pending={...data,choice:["合并","拆分"],impacts:["生成一份文件","生成两份文件"],
    rows:[["交付方式","待确认","请选择"],...data.rows]};
  const panel=await b.write(b.revision(),pending);
  const {x,y}=panel.at;
  e.select(panel.area);
  e.down(1,"mouse",{x:x+12,y:y+10},panel.area,false);
  e.move(1,{x:x+2012,y:y+90},false,true);
  e.up(1,{x:x+2012,y:y+90},undefined,false,true);
  const moved=await progress(b.call,main,undefined);
  assert.deepEqual(moved.at,{x:x+2000,y:y+80});
  assert.equal(moved.stamp,panel.stamp);
  assert.equal(moved.choice?.ticket,panel.choice?.ticket);
  const stage=await b.write(panel.stamp,{...pending,now:"等待你的确认"});
  assert.deepEqual(stage.at,moved.at);
  const ticket=stage.choice!.ticket;
  let probes=0;
  const poll=async(name:string,args:Record<string,unknown>)=>{
    assert.equal(name,"canvas_read");
    if (args.detail==="status"){
      if (++probes===2) await b.edit([{op:"triggerInteraction",id:panel.area+".pick",input:"拆分"}]);
      if (probes===4) await b.edit([{op:"triggerInteraction",id:panel.area+".submit"}]);
    } else if (probes<4) assert.equal((args.ids as string[]).length,5);
    return b.call(name,args);
  };
  const result=await waitForChoice(poll,main,"qa",ticket,{seconds:3,interval:1});
  assert.equal(probes,4);
  assert.equal(result.confirmed,"拆分");
  assert.equal(result.index,1);
  assert.equal((await progress(b.call,main,undefined)).stamp,result.stamp);
  await b.edit([{op:"update",id:panel.area+".task0",fields:{at:{x,y}}}]);
  await assert.rejects(waitForChoice(b.call,main,"qa",ticket),/已变化/);
  await assert.rejects(b.write(result.stamp!,pending),/已改变/);
  await assert.rejects(waitForChoice(b.call,main,"other",ticket),/权限已变化/);
});

test("three choices fit a short panel and waiting times out without accepting a draft",async()=>{
  const b=workbench();
  const pending={...data,rows:[["交付","待确认","请选择"]],choice:["合并","拆分","暂存"],impacts:["一个文件","两份文件","稍后交付"]};
  const panel=await b.write(b.revision(),pending);
  await b.edit([{op:"triggerInteraction",id:panel.area+".pick",input:"暂存"}]);
  const status=await progress(b.call,main,undefined);
  assert.ok(status.labels?.includes("稍后交付"));
  const result=await waitForChoice(b.call,main,"qa",panel.choice!.ticket,{seconds:1});
  assert.equal(result.event,"timeout");
  assert.equal(result.confirmed,undefined);
});

test("background sessions pin each request including native waits and reject ambiguous or missing targets",async()=>{
  const b=workbench();
  const exchange=async(name:string,args:Record<string,unknown>)=>{
    if(name==="canvas_boards")return {boards:[{boardId:"qa",sessionId:"qa"},{boardId:"qa",sessionId:"copy"}]};
    const {boardId,sessionId,...rest}=args;
    assert.equal(boardId,"qa");
    assert.equal(sessionId,"qa");
    return b.call(name,rest);
  };
  await assert.rejects(boardTransport(exchange,"qa",undefined),/多个副本/);
  await assert.rejects(boardTransport(exchange,"missing",undefined),/不可用/);
  const call=await boardTransport(exchange,"qa","qa");
  const pending={...data,rows:[["验收","待确认","确认版式"]],choice:["合并","拆分"]};
  const panel=await progress(call,main,{board:"qa",stamp:b.revision(),data:pending});
  let count=0;
  let saving=true;
  const events=await boardTransport(async(name:string,args:Record<string,unknown>)=>{
    assert.notEqual(name,"canvas_boards");
    if(saving){saving=false;throw Object.assign(Error("saving"),{code:"BUSY"});}
    if(name!=="canvas_wait")return exchange(name,args);
    assert.equal(args.sessionId,"qa");
    assert.equal(args.boardId,"qa");
    assert.equal(args.baseRevision,b.revision());
    const stage=++count===1?{id:panel.area+".pick",input:"拆分"}:{id:panel.area+".submit"};
    await b.edit([{op:"triggerInteraction",...stage}]);
    return {event:"changed"};
  },"qa","qa");
  const result=await waitForChoice(events,main,"qa",panel.choice!.ticket,{seconds:2,interval:1});
  assert.equal(result.confirmed,"拆分");
  assert.equal(count,2);
});

test("a large board keeps placement local and returns only this panel to the assistant",async t=>{
  const measure=async(count:number)=>{
    const b=workbench(count);
    let fullPages=0;
    const distinct=new Set<string>();
    const call=async(name:string,args:Record<string,unknown>)=>{
      if (name==="canvas_read" && args.detail!=="status") {
        assert.ok(args.ids || args.scope==="viewport" || args.idPrefix==="progress."+main);
        if (args.detail==="full"){
          assert.ok((args.ids as string[]).every(id=>id.startsWith("progress."+main)));
          for(const id of args.ids as string[]) distinct.add(id);
          fullPages++;
        }
      }
      return b.call(name,args);
    };
    const first=await progress(call,main,{board:"qa",stamp:b.revision(),data});
    await progress(call,main,{board:"qa",stamp:first.stamp,data:{...data,now:"复验中"}});
    const report=JSON.stringify(await progress(call,main,undefined));
    assert.ok(!report.includes("其他区域的资料"));
    return {bytes:Buffer.byteLength(report),fullPages,objects:distinct.size};
  };
  const small=await measure(0), large=await measure(10000);
  t.diagnostic(JSON.stringify({small,large}));
  assert.equal(small.fullPages,large.fullPages);
  assert.equal(large.objects,28);
  assert.ok(large.bytes<small.bytes+10);
});
