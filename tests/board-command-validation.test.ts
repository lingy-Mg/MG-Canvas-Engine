import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {executeBatch,loadInteractionCommands} from "../features/board-commands.ts";
import {AssetVault} from "../features/image-assets.ts";
import {decodeProject} from "../platform/project.ts";
import {EditorSession} from "../session/editor.ts";

function session(){
  const project=decodeProject(readFileSync(new URL("../docs/fixtures/Meeting-Room-Mobile-QA.mgcanvas",import.meta.url),"utf8"));
  const editor=new EditorSession(project.document,{zoom:1,offset:{x:0,y:0}});
  return {editor,vault:new AssetVault(project.assets)};
}
const card={op:"card",id:"note",kind:"sticky",x:0,y:0,text:"草稿"};
const attachment={op:"addAttachment",assetId:"file",base64:"YQ==",
  value:{id:"memo",kind:"attachment",assetId:"file",name:"memo.txt",at:{x:300,y:0}}};
const group={op:"groupObjects",groupId:"pair",members:["note","memo"]};

test("batch validation checks operation and field names before programming access and member IDs",()=>{
  const {editor,vault}=session(),before=editor.history;
  editor.programmingEnabled=false;
  const run=(op:unknown)=>()=>executeBatch(editor,vault,[card,op]);
  const location={operationIndex:1,path:"arguments.operations[1]"};
  assert.throws(run({op:"toString",extra:true}),{...location,code:"INVALID",message:"Unknown operation: toString"});
  assert.throws(run({op:"previewScript",extra:true}),{...location,code:"INVALID",message:"Unexpected field: extra"});
  assert.throws(run({op:"previewScript"}),{...location,code:"UNSUPPORTED"});
  assert.equal(editor.history,before);
});

test("a staged group protects its new members and a rejected edit rolls back the entire batch including files",()=>{
  const {editor,vault}=session(),before=editor.history,revision=vault.revision;
  const prefix=[card,attachment,group],edit={op:"update",id:"memo",fields:{name:"edited.txt"}};
  assert.throws(()=>executeBatch(editor,vault,[...prefix,edit]),{
    code:"CONFLICT",operationIndex:3,path:"arguments.operations[3]",message:"Member edits require the current group ID: pair"
  });
  assert.equal(editor.history,before);
  assert.equal(vault.revision,revision);
  assert.equal(vault.get("file"),undefined);
  executeBatch(editor,vault,[...prefix,{...edit,group:"pair"},{op:"ungroup",groupId:"pair"},edit]);
  assert.equal(vault.get("file")?.bytes[0],97);
  assert.equal(editor.doc.flowGroups?.members.pair,undefined);
  assert.equal(editor.doc.objects.memo.kind,"attachment");
  if(editor.doc.objects.memo.kind==="attachment")assert.equal(editor.doc.objects.memo.name,"edited.txt");
  editor.undo();
  assert.equal(editor.doc,before.doc);
});

test("script trials may omit a newly created group but an explicit wrong group wins over the replay limit",async()=>{
  const {editor,vault}=session(),before=editor.history;
  const trial={op:"previewScript",id:"note",steps:Array(129).fill({})};
  await loadInteractionCommands([trial]);
  const prefix=[card,attachment,group];
  assert.throws(()=>executeBatch(editor,vault,[...prefix,{...trial,group:"other"}]),{code:"CONFLICT",operationIndex:3});
  assert.throws(()=>executeBatch(editor,vault,[...prefix,trial]),{code:"TOO_LARGE",operationIndex:3});
  assert.equal(editor.history,before);
  assert.equal(vault.get("file"),undefined);
});
