import assert from "node:assert/strict";
import {test} from "node:test";
import {assertDocument,type BoardObject,type ShapeObject} from "../core/document.ts";
import {cloneFragment,selectionDocument} from "../features/clipboard.ts";
import {AssetVault} from "../features/image-assets.ts";
import {wireframeClips,wireframeList} from "../features/wireframe-content.ts";
import {insertWireframe,resizeWireframe,wireframeInfo,wireframes} from "../features/wireframes.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {encodeProjectArchive,readProjectInput} from "../platform/project-archive.ts";
import {EditorSession} from "../session/editor.ts";
import {movePatches} from "../session/transform.ts";

const point=(x:number,y:number)=>({x,y});
const shape=(id:string,x:number,y:number):ShapeObject=>({id,kind:"shape",shape:"rect",at:point(x,y),rotation:0,
  width:60,height:36,cornerRadius:4,label:"按钮",fill:"#eeeeee",stroke:"#111111"});
function setup(index=0){
  const e=new EditorSession({id:"wireframes",schemaVersion:1,theme:"paper",objects:{},assets:{},order:[]},
    {zoom:1,offset:point(0,0)});
  assert(insertWireframe(e,wireframes[index],point(0,0),"外框"));
  const group=e.selectedGroup!,frame=()=>wireframeInfo(e.doc,group)!;
  const put=(...items:BoardObject[])=>assert(e.commitEdit({label:"修改",patches:items.map(value=>({op:"putObject",value}))},e.generation));
  const follow=()=>put({...frame().outline,wireframe:{contents:[]}});
  const clip=()=>put({...frame().outline,wireframe:{...frame().outline.wireframe!,clip:true}});
  const ids=()=>frame().outline.wireframe?.contents;
  return {e,frame,put,follow,clip,ids};
}

for(const [i,preset] of wireframes.entries())test(preset.label+" follows only fully contained objects, independently editable",()=>{
  const {e,frame,put,follow,clip,ids}=setup(i);
  const a=shape("a",80,100);
  put(a,shape("header",70,5),shape("partial",preset.width-25,150));
  assert.equal(ids(),undefined);assert.equal(wireframeClips(e.doc).size,0);
  e.select(frame().outline.id);
  assert(e.moveSelection(point(10,0)));
  assert.deepEqual(e.doc.objects.a,a);
  follow();assert.deepEqual(ids(),["a"]);
  const before=e.doc;
  assert(e.moveSelection(point(20,30)));
  assert.deepEqual((e.doc.objects.a as ShapeObject).at,point(100,130));
  e.undo();assert.deepEqual(e.doc,before);e.redo();
  put(shape("b",130,200),shape("c",-120,200));
  assert.deepEqual(ids(),["a","b"]);
  e.select("c");assert.deepEqual(e.selectedIds,["c"]);
  assert(e.moveSelection(point(180,0)));assert.deepEqual(ids(),["a","b","c"]);
  clip();assert.equal(wireframeClips(e.doc).size,3);
  assert(e.moveSelection(point(-50,0)));assert.deepEqual(ids(),["a","b","c"]);
  const prior=e.doc;
  assert(e.moveSelection(point(-120,0)));assert.deepEqual(ids(),["a","b"]);
  e.undo();assert.deepEqual(e.doc,prior);e.redo();
  const {wireframe,...outline}=frame().outline;
  put(outline);assert.equal(ids(),undefined);assert.equal(wireframeClips(e.doc).size,0);
  const at=e.doc.objects.a;
  e.select(outline.id);assert(e.moveSelection(point(40,0)));assert.deepEqual(e.doc.objects.a,at);
});

test("moving a group between two frames transfers its members in a single undo step",()=>{
  const {e,frame,put,follow,ids}=setup();
  put(shape("a",40,100),shape("b",148,100));
  e.selectObjects(["a","b"]);assert(e.groupSelection());
  follow();assert.deepEqual(ids(),["a","b"]);
  assert(insertWireframe(e,wireframes[1],point(800,0),"手机"));
  const group=e.selectedGroup!,phone=()=>wireframeInfo(e.doc,group)!;
  put({...phone().outline,wireframe:{contents:[],clip:true}});
  const before=e.doc;
  e.select("a");assert(e.moveSelection(point(800,0)));
  assert.deepEqual(ids(),[]);assert.deepEqual(phone().outline.wireframe?.contents,["a","b"]);
  assert.deepEqual(wireframeClips(e.doc).get("a"),phone().content);
  e.undo();assert.deepEqual(e.doc,before);
  e.select(frame().outline.id);assert(e.moveSelection(point(25,0)));
  assert.deepEqual((e.doc.objects.a as ShapeObject).at,point(65,100));
  assert.deepEqual((e.doc.objects.b as ShapeObject).at,point(173,100));
  assert.deepEqual(phone().box.at,point(800,0));
});

test("objects snapped flush to content edges and thin dividers can follow",()=>{
  const {e,put,follow,ids}=setup();
  follow();
  put(shape("a",0,54),{id:"rule",kind:"path",at:point(15,250),vertices:[point(0,0),point(110,0)],
    closed:false,stroke:"#112233",strokeWidth:2});
  assert.deepEqual(ids(),["a","rule"]);
  e.select("rule");assert(e.moveSelection(point(-50,0)));
  assert.deepEqual(ids(),["a","rule"]);
  assert(e.moveSelection(point(-110,0)));assert.deepEqual(ids(),["a"]);
});

test("shrink without releasing hidden contents, preserve locks, undo removal and ungroup",()=>{
  const {e,frame,put,follow,clip,ids}=setup();
  follow();clip();put(shape("inside",520,125),shape("other",790,200));
  const before=e.doc.objects.inside;
  const resize=(width:number)=>assert(e.commitEdit({label:"尺寸",patches:movePatches(resizeWireframe(frame(),width,360)!)},e.generation));
  resize(320);assert.deepEqual(ids(),["inside"]);assert.deepEqual(e.doc.objects.inside,before);
  resize(900);assert.deepEqual(ids(),["inside"]);assert.deepEqual(e.doc.objects.inside,before);
  e.select(frame().outline.id);assert(e.setLayerLocks(["inside"],true));
  assert(!e.moveSelection(point(40,0)));assert.deepEqual(e.doc.objects.inside,before);
  assert(e.setLayerLocks(["inside"],false));
  assert(e.commitEdit({label:"删除",patches:[{op:"removeObject",id:"inside"}]},e.generation));
  assert.deepEqual(ids(),[]);e.undo();assert.deepEqual(ids(),["inside"]);
  const id=frame().outline.id;
  e.select(id);assert(e.ungroupSelection());assert.equal(wireframeClips(e.doc).size,0);
  assert(!("wireframe" in e.doc.objects[id]));
  e.undo();assert.deepEqual(ids(),["inside"]);
});

test("copy the frame with independent member IDs, omit hidden contents, round-trip projects",async()=>{
  const {e,frame,put,follow,clip}=setup();
  put(shape("a",60,80),shape("b",180,200));follow();clip();
  assert.deepEqual(selectionDocument(e.doc,["a"])!.order,["a"]);
  const fragment=selectionDocument(e.doc,frame().ids,new Set(["b"]))!;
  assertDocument(fragment);
  assert.deepEqual(wireframeList(fragment)[0].outline.wireframe,{contents:["a"],clip:true});
  const copy=cloneFragment(e.doc,fragment,new Map(),point(900,0))!;
  assert(e.commitEdit({label:"复制",patches:[...movePatches(copy.objects),copy.groupPatch!]},e.generation));
  const clone=wireframeList(e.doc).find(row=>row.group!==frame().group)!;
  const [child]=clone.outline.wireframe!.contents;
  assert.notEqual(child,"a");
  assert.deepEqual((e.doc.objects[child] as ShapeObject).at,point(960,80));
  assert.deepEqual(frame().outline.wireframe!.contents,["a","b"]);
  const vault=new AssetVault();
  const legacy=encodeProject(e.doc,vault);
  for(const saved of [decodeProject(legacy),decodeProject(encodeProject(e.doc,vault,{},"editable")),
      await readProjectInput(await encodeProjectArchive(e.doc,vault))]){
    assert.deepEqual(saved.document,structuredClone(e.doc));
    assert.equal(wireframeClips(saved.document).size,3);
  }
  for(const contents of [["missing"],["a","a"],[child],[frame().outline.id]]){
    const data=JSON.parse(legacy);
    data.wireframes[frame().outline.id].contents=contents;
    assert.throws(()=>decodeProject(JSON.stringify(data)));
  }
});
