import assert from "node:assert/strict";
import {test} from "node:test";
import {noteToolState} from "../app/element-note-view.ts";
import {MAX_ELEMENT_NOTE,readDocument} from "../core/document.ts";
import {captureClipboard,captureTopicClipboard,decodeClipboard,encodeClipboard,pasteClipboard,pasteTopicClipboard} from "../features/clipboard.ts";
import {deleteElementNotes,elementNoteTarget,saveElementNote} from "../features/element-notes.ts";
import {AssetVault} from "../features/image-assets.ts";
import {layoutMap} from "../features/mindmap-layout.ts";
import {getMap,moveTopic} from "../features/mindmap.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {encodeProjectArchive,readProjectInput} from "../platform/project-archive.ts";
import {EditorSession} from "../session/editor.ts";
import {mixed} from "./fixtures/mixed.ts";

const {picture:_picture,...objects}=mixed.objects;
const board=readDocument({...mixed,objects,order:mixed.order.filter(id=>id!=="picture"),assets:{}});
const session=()=>new EditorSession(board,{offset:{x:0,y:0},zoom:1});
const node={objectId:"shape-start"},line={objectId:"link-main"},topic={objectId:"map-a",topicId:"child-a"};
const refs:Parameters<typeof elementNoteTarget>[1][]=[node,line,topic];
const vault=new AssetVault();
const read=(editor:EditorSession,ref:typeof refs[number])=>elementNoteTarget(editor.doc,ref)?.note;

test("the note tool needs a supported, visible owner and offers locked notes for reading only",()=>{
  const editor=session();
  assert(noteToolState(editor).disabled);
  assert(noteToolState(editor,{objectId:"note"}).disabled);
  for(const ref of refs)assert(!noteToolState(editor,ref).disabled);
  assert(saveElementNote(editor,node,"结束后回访",editor.generation));
  editor.setLayerLocks([node.objectId,line.objectId],true);
  assert(noteToolState(editor,line).disabled);
  const state=noteToolState(editor,node);
  assert(!state.disabled);
  assert.match(state["aria-label"],/只读/);
  assert.equal(state["data-has-note"],"true");
  editor.setLayerVisibility([topic.objectId],false);
  assert(noteToolState(editor,topic).disabled);
});

test("notes follow each element without changing layouts, ports, or titles and undo as one edit",()=>{
  const editor=session();
  const layout=()=>layoutMap(getMap(editor,topic.objectId)!).map(row=>[row.topic.id,row.box]);
  const before=layout(),shape=editor.doc.objects[node.objectId],connector=editor.doc.objects[line.objectId];
  for(const ref of refs)assert(saveElementNote(editor,ref,"会议记录\r\n补充说明",editor.generation));
  assert.deepEqual(editor.doc.objects[node.objectId],{...shape,note:"会议记录\n补充说明"});
  assert.deepEqual(editor.doc.objects[line.objectId],{...connector,note:"会议记录\n补充说明"});
  assert.deepEqual(layout(),before);
  const noted=editor.doc;
  const text=read(editor,topic);
  assert(saveElementNote(editor,topic,text!,editor.generation,text));
  assert.strictEqual(editor.doc,noted);
  assert(moveTopic(editor,{mapId:topic.objectId,topicId:topic.topicId},{target:"child-b",place:"child"}));
  assert.equal(read(editor,topic),text);
  assert(saveElementNote(editor,topic,"　 ",editor.generation,text));
  assert.equal(read(editor,topic),undefined);
  editor.undo();
  assert.equal(read(editor,topic),text);
  editor.redo();
  assert.equal(read(editor,topic),undefined);
});

test("an invalid target, locked/hidden layer or stale draft cannot update notes",()=>{
  const editor=session(),generation=editor.generation;
  assert(!saveElementNote(editor,node,"x".repeat(MAX_ELEMENT_NOTE+1),generation));
  assert(!saveElementNote(editor,{objectId:"note"},"正文",generation));
  assert(!saveElementNote(editor,{...topic,topicId:"constructor"},"正文",generation));
  assert(!saveElementNote(editor,node,"旧草稿",Symbol()));
  editor.setLayerLocks([node.objectId],true);
  assert(!saveElementNote(editor,node,"锁定",generation));
  editor.setLayerVisibility([topic.objectId],false);
  assert(!saveElementNote(editor,topic,"隐藏",generation));
  assert.equal(editor.history.revision,0);
  assert(saveElementNote(editor,line,"新备注",generation));
  assert(!saveElementNote(editor,line,"旧草稿",generation));
  assert.equal(read(editor,line),"新备注");
});

test("batch deletion removes only notes, including multiple topics in one map, with one undo",()=>{
  const editor=session(),generation=editor.generation;
  const initial=JSON.parse(JSON.stringify(editor.doc));
  const otherTopic={...topic,topicId:"child-b"};
  const notes=[...refs,otherTopic].map((ref,i)=>({ref,note:`备注 ${i}`}));
  for(const {ref,note} of notes)assert(saveElementNote(editor,ref,note,generation));
  const noted=editor.doc,revision=editor.history.revision;
  assert(!deleteElementNotes(editor,[],generation));
  assert(!deleteElementNotes(editor,notes,Symbol()));
  assert(!deleteElementNotes(editor,[notes[0],{...notes[1],note:"旧内容"}],generation));
  editor.setLayerLocks([line.objectId],true);
  assert(!deleteElementNotes(editor,notes,generation));
  editor.setLayerLocks([line.objectId],false);
  editor.setLayerVisibility([topic.objectId],false);
  assert(!deleteElementNotes(editor,notes,generation));
  editor.setLayerVisibility([topic.objectId],true);
  assert.strictEqual(editor.doc,noted);
  assert.equal(editor.history.revision,revision);
  assert(deleteElementNotes(editor,[...notes,notes[2]],generation));
  assert.deepEqual(JSON.parse(JSON.stringify(editor.doc)),initial);
  editor.undo();
  assert.deepEqual(editor.doc,noted);
  editor.redo();
  assert.deepEqual(JSON.parse(JSON.stringify(editor.doc)),initial);
});

test("notes round-trip through ZIP and both JSON formats, and native clipboard remaps them",async()=>{
  const editor=session();
  for(const ref of refs)assert(saveElementNote(editor,ref,"随元素保存\n"+(ref.topicId??ref.objectId),editor.generation));
  const legacy=encodeProject(editor.doc,vault),legacyData=JSON.parse(legacy);
  assert(!legacyData.document.objects[node.objectId].note&&!legacyData.document.objects[topic.objectId].topics[topic.topicId].note);
  assert.throws(()=>decodeProject(JSON.stringify({...legacyData,flowNotes:{note:"无效对象"}})),/流程备注/);
  assert.throws(()=>decodeProject(JSON.stringify({...legacyData,topicNotes:{"map-a":{"child-a":" "}}})),/主题备注/);
  for(const input of [legacy,encodeProject(editor.doc,vault,{encoding:"editable"}),await encodeProjectArchive(editor.doc,vault)]){
    const {document}=await readProjectInput(input);
    assert.deepEqual(document,JSON.parse(JSON.stringify(editor.doc)));
  }
  const copied=decodeClipboard(encodeClipboard(captureClipboard(editor.doc,[node.objectId,line.objectId],vault)!))!;
  const pasted=session();
  assert(pasteClipboard(pasted,vault,copied));
  for(const [index,ref] of [node,line].entries())assert.equal(read(pasted,{objectId:pasted.selectedIds[index]}),read(editor,ref));
  const branch=decodeClipboard(encodeClipboard(captureTopicClipboard(editor.doc,{mapId:topic.objectId,topicId:topic.topicId},vault)!))!;
  const added=pasteTopicClipboard(pasted,branch,{mapId:"map-b",topicId:"root-b"});
  assert(added);
  assert.equal(read(pasted,{objectId:added.mapId,topicId:added.topicId}),read(editor,topic));
});
