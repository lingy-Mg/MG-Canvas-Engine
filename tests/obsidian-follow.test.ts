import assert from "node:assert/strict";
import {test} from "node:test";
import {checkedPermissions,fingerprint,FollowRecords,matchesPermission,type Permission} from "../obsidian-plugin/src/follow-records.ts";

const card={id:"note-1",link:"笔记/值班.md#安排",label:"### 值班 · 安排\n\n保密内容\n\n> [[笔记/值班.md#安排]]"};
async function permission():Promise<Permission>{
  return {id:card.id,documentId:"plan",path:"笔记/值班.md",subpath:"#安排",mode:"full",digest:await fingerprint(card)};
}
function local(){
  const state=new Map<string,unknown>();
  return {
    loadLocalStorage:(key:string)=>state.get(key)??null,
    saveLocalStorage:(key:string,value:unknown)=>{if(value===null)state.delete(key);else state.set(key,structuredClone(value));},
  };
}
test("remembered follows require the same board, card, label and exact Markdown source",async()=>{
  const entry=await permission();
  assert(await matchesPermission(entry,"plan",card));
  assert(!await matchesPermission(entry,"another",card));
  for(const change of [{label:card.label+"!"},{link:"替换.md"},{link:card.link+"二"},{id:"new"}])
    assert(!await matchesPermission(entry,"plan",{...card,...change}));
  for(const change of [{path:"../Other.md"},{path:"Other.md#x.md"},{path:"Other.pdf"},{path:"https://a.md"},
    {digest:"wrong"},{subpath:"|new"},{mode:"untrusted"},{documentId:"constructor"}])
    assert.deepEqual(checkedPermissions([null,{},false,{...entry,...change}]),[]);
});
test("body follows persist only explicit Markdown paths and exact ranges, never an implicit wildcard",async()=>{
  const entry=await permission(),body={...entry,mode:"body"};
  const target={path:"余书去向.md",subpath:"#^shelf"};
  const allowed=[{...body,targets:[target]},{...body,targets:[]}];
  assert.deepEqual(checkedPermissions(allowed),allowed);
  for(const targets of [null,undefined,{},[null],[{}],Array(17).fill(target),[entry],
    [{...target,subpath:"#"}],[{...target,subpath:"*"}],[{...target,path:"../别的.md"}],[{...target,path:"附件.pdf"}]])
    assert.deepEqual(checkedPermissions([{...body,targets}]),[]);
  assert.deepEqual(checkedPermissions([{...entry,targets:[target]}]),[]);
});
test("follow records are local to this vault, path and object, move with the open board, and contain no copied prose",async()=>{
  const app=local(),board=new FollowRecords(app,"组/排班.mgcanvas"),entry=await permission();
  board.change(entry.id,entry);
  board.change("note-2",{...entry,id:"note-2",mode:"excerpt"});
  assert.equal(board.read().length,2);
  assert(!JSON.stringify(board.read()).includes("保密内容"));
  assert.deepEqual(new FollowRecords(local(),"组/排班.mgcanvas").read(),[]);
  assert.deepEqual(new FollowRecords(app,"排班.mgcanvas").read(),[]);
  board.rename("组/改名.mgcanvas");
  assert.deepEqual(new FollowRecords(app,"组/排班.mgcanvas").read(),[]);
  board.change("note-2");
  assert.deepEqual(new FollowRecords(app,"组/改名.mgcanvas").read(),[entry]);
  board.change(entry.id);
  assert.deepEqual(board.read(),[]);
});
