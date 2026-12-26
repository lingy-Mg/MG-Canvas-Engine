import assert from "node:assert/strict";
import {test} from "node:test";
import type {BoardDocument,MindMap,Topic} from "../core/document.ts";
import {diffDocuments} from "../core/history.ts";
import {executeBatch} from "../features/board-commands.ts";
import {captureStyle,readStyles} from "../features/creation-styles.ts";
import {AssetVault} from "../features/image-assets.ts";
import {mindDensity,mindSpacing,withMindDensity,withMindSpacing} from "../features/mindmap-density.ts";
import {layoutGroups,layoutMap,mindGapLimited,topicAt,topicBox} from "../features/mindmap-layout.ts";
import {planTopicPaste,selectedTopicTrees,withMindLayout,withMindStyle} from "../features/mindmap.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {encodeProjectArchive,readProjectArchive} from "../platform/project-archive.ts";
import {geometryChanged} from "../scene/avoidance.ts";
import {buildScene,hitDetail} from "../scene/board.ts";
import {EditorSession} from "../session/editor.ts";
import {mixed} from "./fixtures/mixed.ts";

const topic=(id:string,childIds:string[]=[],fields:Partial<Topic>={}):Topic=>({id,text:id,childIds,collapsed:false,...fields});
const source:MindMap={kind:"mindmap",id:"map",origin:{x:110,y:44},rootId:"root",layout:"right",topics:{
  root:topic("root",["a","b"]),a:topic("a",["a1","a2"]),a1:topic("a1",["leaf"]),leaf:topic("leaf"),a2:topic("a2"),
  b:topic("b",["b1","b2"]),b1:topic("b1"),b2:topic("b2"),
}};
const board=(map:MindMap):BoardDocument=>({...mixed,order:["map"],objects:{map},assets:{}});
const box=(map:MindMap,id:string)=>topicBox(map,id)!.box;
function horizontal(map:MindMap,a:string,b:string){
  const x=box(map,a),y=box(map,b);
  return Math.max(x.at.x-y.at.x-y.width,y.at.x-x.at.x-x.width);
}
function vertical(map:MindMap,a:string,b:string){
  const x=box(map,a),y=box(map,b);
  return y.at.y-x.at.y-x.height;
}

test("directional presets keep the root, fonts and lines while changing both axes and hit geometry",()=>{
  for(const layout of ["left","right","balanced"] as const){
    const map={...source,layout},original=layoutMap(map);
    for(const [mode,first,gap,h] of [["compact",66,33,33],["loose",154,66,44],["default",110,44,44]] as const){
      const next=withMindDensity(map,mode)!;
      assert.strictEqual(next.topics,map.topics);
      assert.deepEqual(box(next,"root"),box(map,"root"));
      assert.equal(horizontal(next,"root","a"),first);
      assert.equal(horizontal(next,"root","b"),first);
      assert.equal(horizontal(next,"a","a1"),gap);
      assert.equal(horizontal(next,"a1","leaf"),gap);
      assert.equal(box(next,"a1").height,h);
      assert.equal(box(next,"leaf").height,h);
      assert.deepEqual(layoutMap(next).map(n=>[n.lines,n.fontSize,n.side]),original.map(n=>[n.lines,n.fontSize,n.side]));
      if(mode==="compact"){
        assert(mindGapLimited(next));assert.equal(vertical(next,"a1","a2"),6);
        if(layout!=="balanced")assert.equal(vertical(next,"a2","b1"),20);
        const b=box(next,"a1"),p={x:b.at.x+b.width/2,y:b.at.y+b.height/2};
        assert.equal(hitDetail(buildScene(board(next)),p,4)?.topicId,"a1");
        assert.equal(topicAt(next,{...p,y:b.at.y+b.height+2},15)?.topicId,"a1");
        assert.equal(topicAt(next,{...p,y:b.at.y+b.height+4},15)?.topicId,"a2");
      }
    }
    assert.strictEqual(layoutMap(map),original);
  }
});

test("compact height protects wrapping, manual widths, heavy strokes, folds and mixed scopes at every scale",()=>{
  const topics={...source.topics,a:topic("a",["a1","a2","fixed","heavy","fold","task"]),
    a2:topic("a2",[],{text:"第一行\nSecond line"}),fixed:topic("fixed",[],{appearance:{width:180}}),
    heavy:topic("heavy",[],{appearance:{strokeWidth:8}}),fold:topic("fold",["hidden"],{collapsed:true}),hidden:topic("hidden"),
    task:topic("task",[],{completed:true}),b:topic("b",["b1","b2"],{branchStructure:{layout:"tree"}})};
  for(const scale of [.5,1,2]){
    const base={...source,topics,scale},compact=withMindDensity(base,"compact")!;
    for(const id of ["root","a","a2","fixed","heavy","fold","b","b1","b2"])assert.equal(box(compact,id).height,box(base,id).height,id);
    assert.equal(box(compact,"task").height,33*scale);
    assert.equal(box(compact,"leaf").height,33*scale);
    assert.equal(topicBox(compact,"hidden"),undefined);
    const group=layoutGroups(compact,layoutMap(compact))[0];
    const last=group.rows.find(t=>t.topic.id==="task")!.box;
    assert(group.attachments!.get("b")!.frame.at.y>last.at.y+last.height);
    const tree=withMindLayout(compact,"tree")!;
    assert.equal(mindDensity(tree),"default");
    assert.deepEqual(layoutMap(tree),layoutMap({...base,layout:"tree"}));
    assert.strictEqual(layoutMap(withMindLayout(tree,"right")!),layoutMap(compact));
  }
});

test("legacy spacing stays independent. Each profile survives old JSON, editable JSON, archive and copying",async()=>{
  for(const spacing of [10,17,22,26]){
    const legacy={...source,spacing};
    assert.equal(mindDensity(legacy),"default");
    const compact=withMindDensity(legacy,"compact")!;
    assert.equal(mindSpacing(compact),10);
    const first=withMindStyle(compact,compact.layout,compact.theme,{spacing:12})!;
    const loose=withMindSpacing(withMindDensity(first,"loose")!,30)!;
    assert.equal(mindSpacing(loose),30);
    assert.equal(mindSpacing(withMindDensity(loose,"default")!),spacing);
    const back=withMindDensity(loose,"compact")!;
    assert.equal(mindSpacing(back),12);
    assert.equal(mindSpacing(withMindLayout(back,"grid")!),spacing);
    assert.strictEqual(withMindDensity(back,"compact"),back);
    assert.equal(withMindDensity(back,"other"),undefined);
    assert.equal(withMindSpacing(back,81),undefined);
    const reset=withMindSpacing(back,10)!;
    assert.deepEqual(reset.density,{mode:"compact",loose:30});
    assert.equal(mindSpacing(reset),10);
    assert.deepEqual(withMindDensity(withMindSpacing(withMindDensity(reset,"loose")!,26)!,"default"),legacy);
    const original=board(back),vault=new AssetVault();
    const old=encodeProject(original,vault),packed=JSON.parse(old);
    assert.equal(packed.document.objects.map.density,undefined);
    assert.deepEqual(packed.mindDensities.map,back.density);
    const {mindDensities,...fallback}=packed;
    assert.deepEqual(decodeProject(JSON.stringify(fallback)).document.objects.map,legacy);
    for(const invalid of [{mode:"tight"},{loose:81},{other:true},{compact:3},null]){
      assert.throws(()=>decodeProject(JSON.stringify({...packed,mindDensities:{map:invalid}})));
      assert.deepEqual(readStyles({mindmap:{density:invalid}}),{});
    }
    for(const encoded of [old,encodeProject(original,vault,{encoding:"editable"})])
      assert.deepEqual(decodeProject(encoded).document.objects.map,back);
    assert.deepEqual((await readProjectArchive(await encodeProjectArchive(original,vault))).document.objects.map,back);
    assert.deepEqual(readStyles(JSON.parse(JSON.stringify(captureStyle(back)))).mindmap?.density,back.density);
    const trees=selectedTopicTrees(back,()=>true);
    assert.deepEqual(trees[0].density,back.density);
    assert.deepEqual(planTopicPaste(loose,"b",trees)?.map.density,loose.density);
  }
});

test("switching density is one undoable operation and refreshes avoidance and bound connectors",()=>{
  const wire={...mixed.objects["free-line"],id:"wire",from:{kind:"anchor" as const,objectId:"map",topicId:"leaf",portId:"east" as const}};
  const doc={...board(source),order:["map","wire"],objects:{map:source,wire}};
  const editor=new EditorSession(doc,{offset:{x:41,y:21},zoom:1.3}),vault=new AssetVault(),before=editor.doc;
  const command={op:"setMapLayout",id:"map",layout:"right",density:"compact"};
  const camera=editor.camera;
  const batch=executeBatch(editor,vault,[command]);
  assert.equal(batch.results[0].density,"compact");
  assert.equal(editor.history.past.length,1);
  assert.equal(executeBatch(editor,vault,[command]).changed,false);
  assert.equal(editor.history.past.length,1);
  assert.deepEqual(editor.camera,camera);
  const after=editor.doc,change=diffDocuments(before,after);
  assert.deepEqual(change.invalidatedMaps,["map"]);assert.deepEqual(change.invalidatedConnectors,["wire"]);
  assert(geometryChanged(before.objects.map,after.objects.map));
  editor.undo();assert.deepEqual(editor.doc,before);editor.redo();assert.deepEqual(editor.doc,after);
  assert.throws(()=>executeBatch(editor,vault,[{...command,layout:"grid"}]));
  assert.throws(()=>executeBatch(editor,vault,[{...command,density:"unknown"}]));
  assert.deepEqual(editor.doc,after);
  executeBatch(editor,vault,[{op:"mindmap",id:"new",x:0,y:0,markdown:"# 主题\n- 项目",density:"loose"}]);
  assert.equal(mindDensity(editor.doc.objects.new as MindMap),"loose");
});
