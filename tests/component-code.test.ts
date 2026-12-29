import assert from "node:assert/strict";
import {test} from "node:test";
import {mixed} from "./fixtures/mixed.ts";
import {componentCode,componentSource,parseReference,usesObjectSyntax} from "../features/component-code.ts";
import {checkProgram} from "../features/interaction-ai.ts";
import {lookup,transactionFor} from "../features/interaction-edits.ts";
import {watchRules} from "../features/interaction-rules.ts";
import {activateProgram} from "../features/interaction-programs.ts";
import {planCommands} from "../features/interaction-planner.ts";
import {createTable,editTableAxis} from "../features/table.ts";
import {newComponent} from "../features/components.ts";
import {EditorSession} from "../session/editor.ts";
import {planBoardOperations} from "../features/board-commands.ts";
import type {Interaction} from "../core/interactions.ts";

const editor=()=>new EditorSession(mixed,{offset:{x:0,y:0},zoom:1});
const button:Interaction={kind:"button",version:2};

test("direct script references are lexical, deduplicated and saved by identity",()=>{
  const source='// object("ignored")\ncontent.set(object("提交预约"), "object(中文)")\nelement.move(object("流程图01"), 20, 44)';
  const c=componentCode(mixed,"btn",button,source);
  assert.deepEqual({...c.aliases},{boardRef1:{id:"shape-start"}});
  assert.equal(componentSource(mixed,c),source.replace("提交预约","流程图01"));
  assert.equal(usesObjectSyntax('let x = table.cell(grid, 1, 2)\n// object("a")'),false);
  assert.throws(()=>parseReference(mixed,'object("预约") + 1'));
  assert.throws(()=>componentCode(mixed,"btn",button,'element.move(object("missing"), 5, 6)'));
});

test("component bindings resolve the same target by topic ID or title and forbid unsupported writes",()=>{
  const c:Interaction={kind:"switch",version:1};
  const binding=componentCode(mixed,"toggle",c,'bind(object("预约").completed)');
  assert.deepEqual(binding.target,{id:"map-a",topicId:"child-a"});
  assert.equal(componentSource(mixed,binding),'bind(object("主题01").completed)');
  assert.equal(binding.script,undefined);
  assert.throws(()=>componentCode(mixed,"toggle",c,'bind(object("预约").text)'));
  assert.throws(()=>componentCode(mixed,"map-a",c,'bind(object("预约").completed)'));
});

test("a cell expression survives an inserted row, with no per-cell identities",()=>{
  const e=editor();
  const grid=createTable({x:50,y:50});
  const input=newComponent("text","field",{x:0,y:0});
  const commit=(value:typeof grid|typeof input)=>assert.ok(e.commitEdit({label:"edit",patches:[{op:"putObject",value}]},e.generation));
  commit(grid);
  const c=componentCode(e.doc,input.id,input.interaction,'bind(cell("表格01", 1, 1).text)');
  assert.throws(()=>parseReference(e.doc,'cell("表格01", 0, 2)'));
  commit({...input,interaction:c as typeof input.interaction});
  const table=e.doc.objects[grid.id];
  assert.ok(table.kind==="table");
  commit(editTableAxis(table,"row",0)!);
  assert.equal(componentSource(e.doc,e.doc.objects.field.interaction!),'bind(cell("表格01", 2, 1).text)');
});

test("an input can run an event script on its own changes without a primary target",()=>{
  const e=editor(),input=newComponent("text","field",{x:0,y:0});
  const c=componentCode(e.doc,input.id,input.interaction,'content.set(object("独立文字"), event.value)');
  assert.ok(e.commitEdit({label:"field",patches:[{op:"putObject",value:{...input,interaction:c}}]},e.generation));
  const current=e.doc.objects.field.interaction!,get=lookup(e.doc);
  const {program}=checkProgram(current,get);
  const apply=watchRules(e.doc,new Map([["field",activateProgram(current,program)]]))!;
  const tx=transactionFor(get,[{target:{id:"field"},field:"value",value:"已写入"}]);
  assert.ok(e.commitEdit(apply(e.doc,tx),e.generation));
  assert.equal((e.doc.objects.note as typeof mixed.objects.note).text,"已写入");
  e.undo();
  assert.equal((e.doc.objects.note as typeof mixed.objects.note).text,"独立文字");
});

test("object commands use native movement, resize, grouping and separate lock transactions",()=>{
  const e=editor();
  function run(source:string){
    const c=componentCode(e.doc,"btn",button,source);
    const {program}=checkProgram(c,lookup(e.doc));
    const plan=planCommands(e.doc,"btn",c,program,id=>!e.isLocked(id),(tx,ops)=>planBoardOperations(e,tx,ops));
    assert.ok(e.commitEdit(plan.tx,e.generation));
  }
  run('element.move(object("流程图01"), 80, 90)\nelement.resize(object("提交预约"), 180, 90)');
  const item=e.doc.objects["shape-start"];
  assert.ok(item.kind==="shape");
  assert.deepEqual(item.at,{x:80,y:90});
  assert.equal(item.width,180);
  run('group.create(object("流程图01"), object("流程图02"))');
  assert.ok(e.doc.flowGroups);
  e.undo();
  run('element.lock(object("脑图01"))');
  assert.ok(e.isLocked("map-a"));
});
