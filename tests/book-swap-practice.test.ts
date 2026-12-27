import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import template from "../app/book-swap.json" with {type:"json"};
import {createBookSwapPractice,practiceParent} from "../app/book-swap-practice.ts";
import {EditorSession} from "../session/editor.ts";
import {topicDraft,finishTopicDraft,deleteTopic} from "../features/mindmap.ts";
import {layoutMap,topicWorldBox} from "../features/mindmap-layout.ts";

test("practice starts from an independent copy of the downloadable book swap board",()=>{
  assert.deepEqual(template,JSON.parse(readFileSync(new URL("../docs/fixtures/Book-Swap.mgcanvas",import.meta.url),"utf8")));
  const first=createBookSwapPractice(),second=createBookSwapPractice();
  assert.notEqual(first.document.id,second.document.id);
  assert.notEqual(first.document.objects.prep,second.document.objects.prep);
});

test("the sample task fits between the board headings and the swap flow",()=>{
  const lesson=createBookSwapPractice(),editor=new EditorSession(lesson.document,{zoom:1,offset:{x:0,y:0}});
  const draft=topicDraft(editor,practiceParent,"child")!;
  assert(finishTopicDraft(editor,draft,"补充书券"));
  const {prep,["prep-heading"]:title,deposit}=editor.doc.objects;
  assert(prep.kind==="mindmap"&&title.kind==="text"&&deposit.kind==="shape");
  for(const row of layoutMap(prep)){
    const {at,height}=topicWorldBox(prep,row.box);
    assert(at.y>title.at.y+title.height&&at.y+height<deposit.at.y,row.topic.id);
  }
  deleteTopic(editor,practiceParent);
  assert.equal(lesson.step(editor.doc,undefined,false),"missing");
  editor.undo();
  assert.equal(lesson.step(editor.doc,undefined,false),"save");
});

test("only a confirmed named child of People advances to saving, including after undo",()=>{
  const lesson=createBookSwapPractice(),editor=new EditorSession(lesson.document,{zoom:1,offset:{x:0,y:0}});
  const add=(parent:string,text:string)=>{
    const draft=topicDraft(editor,{...practiceParent,topicId:parent},"child")!;
    assert(finishTopicDraft(editor,draft,text));
  };
  assert.equal(lesson.step(editor.doc,undefined,false),"select");
  assert.equal(lesson.step(editor.doc,practiceParent,false),"add");
  add("room","搬桌子");
  add("people","");
  assert.equal(lesson.step(editor.doc,practiceParent,true),"write");
  assert.equal(lesson.step(editor.doc,practiceParent,false),"add");
  add("people","核对书单");
  assert.equal(lesson.step(editor.doc,undefined,false),"save");
  lesson.savedDocument=editor.doc;
  assert.equal(lesson.step(editor.doc,undefined,false),"done");
  editor.undo();
  assert.equal(lesson.step(editor.doc,practiceParent,false),"add");
});
