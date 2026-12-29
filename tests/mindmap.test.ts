import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSession } from "../session/editor.ts";
import { MindMapInput } from "../features/mindmap-input.ts";
import {mindPlacement,placementBox} from "../features/placement.ts";
import { deleteTopic,dropPlan,finishTopicDraft,foldTopic,getMap,importTopicOutline,moveTopic,newMindDraft,parentIndex,reorderTopic,setMindStyle,topicDraft,topSide,visibleTopic } from "../features/mindmap.ts";
import type { TopicDraft,TopicRef } from "../features/mindmap.ts";
import { topicEditKey } from "../features/plain-text.ts";
import { layoutGroups,layoutMap,topicBox,topicBoxes } from "../features/mindmap-layout.ts";
import { buildScene,hitTest } from "../scene/board.ts";
import { mindPalette } from "../scene/mindmap-palette.ts";
import { mindBranches } from "../scene/mindmap-branches.ts";
import { segmentPoint } from "../core/path-geometry.ts";
import { worldToScreen,screenToWorld } from "../core/geometry.ts";
import { AssetVault } from "../features/image-assets.ts";
import { decodeProject,encodeProject } from "../platform/project.ts";
import { mixed } from "./fixtures/mixed.ts";
import type { BoardDocument,MindMap,Topic } from "../core/document.ts";
const p=(x:number,y:number)=>({x,y});
function env(document:BoardDocument=mixed){
  const e=new EditorSession(document,{offset:p(193,270),zoom:1.4});
  const ready:TopicDraft[]=[];
  const query=(point:ReturnType<typeof p>)=>hitTest(buildScene(e.doc),screenToWorld(point,e.camera),5/e.camera.zoom);
  const mind=new MindMapInput(e,query,draft=>ready.push(draft));
  e.listen(()=>mind.sync());
  return {e,mind,ready,screen:(world:ReturnType<typeof p>)=>worldToScreen(world,e.camera)};
}
function add(e:EditorSession,ref:TopicRef,text:string,kind:"child"|"sibling"="child"):string{
  const draft=topicDraft(e,ref,kind);assert(draft);
  assert(finishTopicDraft(e,draft,text));
  return draft.topicId;
}
const ref=(topicId:string,mapId="map-a"):TopicRef=>({mapId,topicId});
function center(map:MindMap,id:string,offset=0){
  const box=topicBoxes(map).find(t=>t.topic.id===id)?.box;assert(box);
  return p(box.at.x+box.width/2,box.at.y+box.height/2+offset);
}

test("directional siblings share their parent-facing edge and keep vertical order when widths vary sharply",()=>{
  const wide="电气设备安装、运行和调试前的操作步骤及验收记录".repeat(2);
  const topic=(id:string,childIds:string[]=[],text=id):Topic=>({id,text,childIds,collapsed:false});
  const data:Record<string,Topic>={
    root:topic("root",["a","b","c","d"]),
    a:topic("a",["side-a","side-b","side-c","side-d"]),b:topic("b",[],wide),c:topic("c",[],wide),d:topic("d"),
    "side-a":topic("side-a"),"side-b":topic("side-b",[],wide),"side-c":topic("side-c",[],wide),"side-d":topic("side-d"),
  };
  for(const layout of ["left","right","balanced"] as const){
    const topics=layout==="balanced"?{...data,root:topic("root",[...data.root.childIds,"opposite"]),
      a:{...data.a,side:"right" as const},b:{...data.b,side:"right" as const},
      c:{...data.c,side:"right" as const},d:{...data.d,side:"right" as const},
      opposite:{...topic("opposite",[],wide),side:"left" as const}}:data;
    const map:MindMap={...mixed.objects["map-a"],rootId:"root",topics,layout};
    const rows=layoutMap(map),branches=[...mindBranches(map,rows)];
    const inward=layout==="left"?-1:1;
    for(const ids of [data.root.childIds,data.a.childIds]){
      const paths=ids.map(id=>{
        const branch=branches.find(line=>line.target===id)!;
        const [from,c1,c2,to]=branch.points;
        const row=rows.find(row=>row.topic.id===id)!;
        assert.deepEqual(to,{x:row.box.at.x+(inward<0?row.box.width:0),y:row.box.at.y+row.box.height/2});
        assert(inward*(to.x-from.x)>0);
        return {from,to,controls:{c1,c2}};
      });
      // Aligned siblings have the same horizontal Bézier component at every step.
      for(let step=1;step<=100;step++){
        const points=paths.map(path=>segmentPoint(path,step/100));
        assert(points.every(pt=>Math.abs(pt.x-points[0].x)<1e-6));
        assert(points.every((pt,i)=>i===0||pt.y>points[i-1].y));
      }
    }
    const scene=buildScene({...mixed,order:[map.id],objects:{[map.id]:map}})[0];
    const curves=scene.items.filter(item=>item.kind==="path"&&item.curved);
    assert.equal(curves.length,rows.length-1);
    assert(curves.every(item=>item.kind==="path"&&item.points.length===4&&!item.segments));
  }

  const embedded:MindMap={...mixed.objects["map-a"],rootId:"root",layout:"right",topics:{...data,
    d:{...data.d,childIds:["extra"],branchStructure:{layout:"org"}},extra:topic("extra")}};
  const [outer]=layoutGroups(embedded,layoutMap(embedded));
  const [incoming,aroundFrame]=[...mindBranches(outer.view,outer.rows,outer.attachments)].filter(line=>line.target==="d");
  assert.equal(incoming.points.length,4);
  assert.equal(incoming.points.at(-1)!.x,outer.attachments!.get("d")!.frame.at.x);
  assert.equal(aroundFrame.segments,undefined);
  assert.deepEqual(aroundFrame.points[0],incoming.points.at(-1));
  const frameRoot=outer.attachments!.get("d")!.root;
  assert.deepEqual(aroundFrame.points.at(-1),{x:frameRoot.at.x+frameRoot.width/2,y:frameRoot.at.y});
});

test("a wide topic only pushes out its own descendants, including on the left of a balanced map",()=>{
  const topic=(id:string,childIds:string[]=[],side?:Topic["side"]):Topic=>({id,text:id,childIds,collapsed:false,side});
  for(const side of ["left","right"] as const)for(const layout of [side,"balanced"] as const){
    const base:MindMap={...mixed.objects["map-a"],layout,scale:1.1,rootId:"root",topics:{
      root:topic("root",["a","b","c"]),a:topic("a",["aa","ab"],side),b:topic("b",["ba"],side),
      c:topic("c",[],side==="left"?"right":"left"),aa:topic("aa",["aaa"]),ab:topic("ab"),aaa:topic("aaa"),ba:topic("ba"),
    }};
    const changed={...base,topics:{...base.topics,a:{...base.topics.a,appearance:{width:168}},
      aa:{...base.topics.aa,text:"1".repeat(150)}}};
    const edge=(map:MindMap,id:string)=>{
      const {box,side}=topicBox(map,id)!;
      return box.at.x+(side==="left"?box.width:0);
    };
    const shift=(id:string)=>Math.abs(edge(changed,id)-edge(base,id));
    for(const id of ["a","b","ba","c"])assert(shift(id)<1e-6);
    const growth=topicBox(changed,"a")!.box.width-topicBox(base,"a")!.box.width;
    for(const id of ["aa","ab"])assert(Math.abs(shift(id)-growth)<1e-6);
    assert(shift("aaa")>shift("aa"));
    for(const line of mindBranches(changed,layoutMap(changed)))assert.equal(line.segments,undefined);
  }
});

test("new independent map is staged without history; initial text and creation undo together",()=>{
  const {e}=env(),baseline=e.doc;
  const abandoned=newMindDraft(e,p(300,500));
  assert(!e.doc.objects[abandoned.map.id]);assert.equal(e.history.past.length,0);
  const draft=newMindDraft(e,p(800,500));
  assert.equal(buildScene(e.doc,{objects:new Map([[draft.map.id,draft.map]]),extra:[draft.map.id]}).at(-1)?.id,draft.map.id);
  assert(!e.doc.objects[draft.map.id]);assert(finishTopicDraft(e,draft,"网络规划"));
  assert.equal(getMap(e,draft.map.id)?.topics[draft.topicId].text,"网络规划");assert.equal(e.history.past.length,1);
  e.undo();assert.strictEqual(e.doc,baseline);e.redo();assert.equal(e.doc.objects[draft.map.id].kind,"mindmap");
});

test("mind layout reuses recent settings and recomputes older settings after eviction or undo",()=>{
  const {e}=env(),initial=getMap(e,"map-a")!,original=layoutMap(initial);
  const tune=(spacing:number)=>setMindStyle(e,initial.id,initial.layout,initial.theme,{spacing});
  assert(tune(25));
  const recent=layoutMap(getMap(e,initial.id)!);
  for(let spacing=26;spacing<44;spacing++){
    assert(tune(spacing));
    const map=getMap(e,initial.id)!;
    assert.equal(map.topics,initial.topics);
    layoutMap(map);
    assert.equal(layoutMap({...map,spacing:25}),recent);
  }
  for(let i=0;i<19;i++)e.undo();
  const fromUndo=layoutMap(getMap(e,initial.id)!);
  assert.notEqual(fromUndo,original);
  assert.deepEqual(fromUndo,original);
  assert.equal(layoutMap(initial),fromUndo);
  e.redo();
  assert.equal(layoutMap(getMap(e,initial.id)!),recent);
});

test("child and sibling prepare and apply ordered trees; a root never gets a sibling",()=>{
  const {e}=env(),initial=e.doc;
  assert.equal(topicDraft(e,ref("root-a"),"sibling"),undefined);
  const child=add(e,ref("child-a"),"工作日\r\n预约");
  const sibling=add(e,ref(child),"假期预约","sibling");
  const middle=getMap(e,"map-a")!;
  assert.deepEqual(middle.topics["child-a"].childIds,[child,sibling]);
  assert.equal(middle.topics[child].text,"工作日\n预约");
  const planned=topicDraft(e,ref(sibling),"sibling")!;assert(!middle.topics[planned.topicId]);
  assert.equal(e.history.past.length,2); e.undo();
  assert(!getMap(e,"map-a")!.topics[sibling]);
  assert.strictEqual(e.doc.objects["link-main"],initial.objects["link-main"]);
  assert.strictEqual(e.doc.objects["map-b"],initial.objects["map-b"]);
});
test("an outdated topic draft cannot overwrite changed tree or write into reopened board",()=>{
  const {e}=env(),draft=topicDraft(e,ref("root-a"),"child")!;
  add(e,ref("child-a"),"先发生");
  assert(!finishTopicDraft(e,draft,"不能覆盖"));assert.equal(e.history.past.length,1);
  const retry=topicDraft(e,ref("root-a"),"child")!;
  e.open(mixed,false);assert(!finishTopicDraft(e,retry,"同一文件不同会话"));assert.equal(e.history.past.length,0);
});

test("drop guards cycles and roots; reparent and reorder are single commands scoped to one tree",()=>{
  const {e}=env(),node=add(e,ref("child-a"),"权限");
  const deeper=add(e,ref(node),"访客");
  const prior=e.doc,map=getMap(e,"map-a")!;
  assert.equal(dropPlan(map,"child-a",{target:deeper,place:"child"}),undefined);
  assert.equal(dropPlan(map,"root-a",{target:"child-b",place:"child"}),undefined);
  assert(!moveTopic(e,ref(node),{target:"root-b",place:"child"}));
  assert(moveTopic(e,ref(node),{target:"child-b",place:"child"}));
  assert.equal(parentIndex(getMap(e,"map-a")!).get(node),"child-b");
  assert.strictEqual(e.doc.objects["map-b"],prior.objects["map-b"]);assert.strictEqual(e.doc.objects["link-main"],prior.objects["link-main"]);
  e.undo();assert.strictEqual(e.doc,prior);
  const next=add(e,ref(node),"员工","sibling");
  assert(reorderTopic(e,ref(next),-1));assert.deepEqual(getMap(e,"map-a")!.topics["child-a"].childIds,[next,node]);
});
test("fold hides descendants, focus falls back to visible ancestor; subtree deletion is undoable",()=>{
  const {e,mind}=env(),child=add(e,ref("child-a"),"嵌套活动");
  assert(mind.focus("map-a",child));
  assert(foldTopic(e,ref("child-a")));
  assert.equal(visibleTopic(getMap(e,"map-a")!,child),"child-a");assert.equal(mind.selected?.topicId,"child-a");
  assert(!layoutMap(getMap(e,"map-a")!).some(t=>t.topic.id===child));
  e.undo();assert(layoutMap(getMap(e,"map-a")!).some(t=>t.topic.id===child));
  const prior=e.doc;
  assert.equal(deleteTopic(e,ref("root-a")),undefined);
  assert.equal(deleteTopic(e,ref("child-a")),"root-a");
  assert(!getMap(e,"map-a")!.topics[child]);e.undo();assert.strictEqual(e.doc,prior);
});

function navigationEnv(){
  const topics:Record<string,Topic>={};
  function topic(id:string,childIds:readonly string[]=[],side?:Topic["side"]){
    topics[id]={id,text:id,childIds,collapsed:false,...(side?{side}:{})};
  }
  topic("root-a",["left-top","left-middle","right-top","right-middle","right-bottom","left-bottom"]);
  topic("left-top",["lt-only"],"left");
  topic("left-middle",["lm-first","lm-last"],"left");
  topic("left-bottom",["lb-first","lb-last"],"left");
  topic("right-top",["rt-first","rt-last"],"right");
  topic("right-middle",["rm-first","rm-center","rm-last"],"right");
  topic("right-bottom",["rb-first","rb-center","rb-last"],"right");
  for(const id of Object.values(topics).slice(1).flatMap(value=>value.childIds))topic(id);
  const map:MindMap={...mixed.objects["map-a"],topics,scale:1.2};
  const {e,mind}=env({...mixed,objects:{...mixed.objects,[map.id]:map}});
  const current=()=>getMap(e,map.id)!;
  const select=(id:string,fromTree=false)=>assert(mind.focus(map.id,id,fromTree));
  function step(key:"left"|"right"|"up"|"down",id:string){
    const before=e.doc,revision=e.history.revision,moved=mind.selected?.topicId!==id;
    const box=mind.navigate("arrow"+key);
    assert.deepEqual(mind.selected,ref(id),`Arrow ${key}`);
    assert.deepEqual(box,moved?topicBox(mind.displayMap(current()),id)?.box:undefined);
    assert.strictEqual(e.doc,before);
    assert.equal(e.history.revision,revision);
  }
  return {e,mind,current,select,step};
}

test("horizontal arrows cross the root at the starting row and retrace both sides",()=>{
  const {select,step}=navigationEnv();
  select("right-top");
  step("left","root-a");step("left","left-top");step("left","lt-only");step("left","lt-only");
  step("right","left-top");step("right","root-a");step("right","right-top");
  select("lb-last");
  step("right","left-bottom");step("right","root-a");step("right","right-bottom");
  step("left","root-a");step("left","left-bottom");step("left","lb-last");
  select("right-middle");
  step("left","root-a");step("left","left-middle");
  select("right-top");step("left","root-a");
  select("root-a");step("left","left-middle");
});

test("arrows follow the displayed side in one-sided layouts and enter the closest visible child",()=>{
  const {e,select,step}=navigationEnv();
  for(const side of ["left","right"] as const){
    const inward=side==="left"?"right":"left";
    assert(setMindStyle(e,"map-a",side,undefined));
    select("right-middle"); // This topic retains its stored right-side preference in a left-only layout.
    step(side,"rm-center");step(side,"rm-center");
    step("up","rm-first");step("down","rm-center");step("down","rm-last");
    step(inward,"right-middle");step(inward,"root-a");step(inward,"root-a");
    step(side,"right-middle");step(side,"rm-last");
  }
});

test("reversing horizontal arrows returns through a tall branch even when its neighbor is closer to the starting row",()=>{
  const {e,current,select,step}=navigationEnv();
  let child="rt-last";
  for(let i=0;i<10;i++)child=add(e,ref("right-top"),"多行主题\n第二行\n第三行");
  const map=current(),y=center(map,child).y;
  assert(Math.abs(y-center(map,"right-middle").y)<Math.abs(y-center(map,"right-top").y));
  select(child);
  step("left","right-top");step("left","root-a");
  step("right","right-top");step("right",child);
});

test("vertical arrows use visible rows at the same level, including across neighboring branches",()=>{
  const {select,step}=navigationEnv();
  select("right-top");
  step("up","right-top");step("down","right-middle");step("down","right-bottom");step("down","right-bottom");
  step("up","right-middle");
  select("lt-only");
  step("down","lm-first");step("down","lm-last");step("up","lm-first");step("up","lt-only");
  select("root-a");step("up","left-middle");
  select("root-a");step("down","left-bottom");
  select("right-top");step("left","root-a");step("down","left-bottom");
  step("right","root-a");step("left","left-bottom");
});

test("arrows respect folding, temporary tree reveals, and layout changes during navigation",()=>{
  const {e,mind,current,select,step}=navigationEnv();
  assert(foldTopic(e,ref("right-top")));
  select("right-top");step("right","right-top");
  select("rt-first",true);assert(mind.revealed);
  step("left","right-top");assert(!mind.revealed);
  step("right","right-top");assert(current().topics["right-top"].collapsed);
  select("right-bottom");step("left","root-a");
  assert(setMindStyle(e,"map-a","left",undefined));
  step("left","right-middle");
  select("root-a");assert(foldTopic(e,ref("root-a")));
  for(const key of ["left","right","up","down"] as const)step(key,"root-a");
  assert(mind.focus("map-b"));
  for(const key of ["left","right","up","down"])assert.equal(mind.navigate("arrow"+key),undefined);
  assert.deepEqual(mind.selected,ref("root-b","map-b"));
});

test("layout handles wrapped text, directional changes and per-map theme in the mixed scene",()=>{
  const {e}=env();
  const a=add(e,ref("child-a"),"很长的主题反复测试间距\n第二行以及余量".repeat(12));
  const b=add(e,ref(a),"短主题","sibling");
  const other=e.doc.objects["map-b"], before=e.doc.objects["link-main"];
  assert(setMindStyle(e,"map-a","left","mint"));
  const map=getMap(e,"map-a")!,computed=layoutMap(map);
  for(const {depth,box} of computed)if(depth>0)assert(box.at.x+box.width<0);
  const top=computed.find(t=>t.topic.id===a)!,bottom=computed.find(t=>t.topic.id===b)!;
  assert(top.lines.length>1);assert(top.box.at.y+top.box.height<bottom.box.at.y);
  const root=buildScene(e.doc).find(g=>g.id==="map-a")?.items.find(x=>x.kind==="box");
  assert(root?.kind==="box");assert.equal(root.fill,mindPalette("mint").root.fill);
  assert.strictEqual(e.doc.objects["map-b"],other);assert.strictEqual(e.doc.objects["link-main"],before);
  assert(setMindStyle(e,"map-a","right","warm"));
  assert(layoutMap(getMap(e,"map-a")!).every(t=>t.depth===0||t.box.at.x>0));
  assert(setMindStyle(e,"map-a","balanced","indigo"));
  const portable=decodeProject(encodeProject({...e.doc,order:e.doc.order.filter(id=>id!=="picture"),assets:{},objects:Object.fromEntries(Object.entries(e.doc.objects).filter(([id])=>id!=="picture"))},new AssetVault()));
  assert.deepEqual(portable.document.objects["map-a"],getMap(e,"map-a"));
});

test("directional layouts keep siblings compact and separate neighboring subtrees",()=>{
  const topic=(id:string,text=id,childIds:readonly string[]=[]):Topic=>({id,text,childIds,collapsed:false});
  const spacing=22,scale=1.4;
  const map:MindMap={...mixed.objects["map-a"],rootId:"root",spacing,scale,topics:{
    root:topic("root","后端程序",["access","approval"]),
    access:{...topic("access","权限组",["access-first","access-last"]),side:"left"},
    approval:{...topic("approval","预约审批",["approval-first","approval-last"]),side:"left"},
    "access-first":topic("access-first","检查预约资格"),
    "access-last":topic("access-last","校验权限\n确认时段",["detail"]),
    detail:topic("detail","例如\n教师可预约\n学生不可预约\n查看时段说明"),
    "approval-first":topic("approval-first","创建审批记录"),
    "approval-last":topic("approval-last","同步结果"),
  }};
  for(const layout of ["left","balanced","right"] as const){
    const view={...map,layout};
    const box=(id:string)=>topicBox(view,id)!.box;
    const bottom=(id:string)=>box(id).at.y+box(id).height;
    const compactGap=box("approval-last").at.y-bottom("approval-first");
    const beforeSiblingGap=spacing*scale*.8;
    assert(compactGap>0&&compactGap<beforeSiblingGap);
    const gapAboveDetail=Math.min(box("access-last").at.y,box("detail").at.y)-bottom("access-first");
    assert(gapAboveDetail>0&&gapAboveDetail<beforeSiblingGap);
    const branchGap=box("approval-first").at.y-Math.max(bottom("access-last"),bottom("detail"));
    assert(branchGap>spacing*scale);
  }

  const embedded:MindMap={...map,layout:"left",topics:{...map.topics,
    access:{...map.topics.access,branchStructure:{layout:"tree"}},
    approval:{...map.topics.approval,branchStructure:{layout:"tree"}},
  }};
  const outer=layoutGroups(embedded,layoutMap(embedded))[0];
  const accessFrame=outer.attachments!.get("access")!.frame,approvalFrame=outer.attachments!.get("approval")!.frame;
  assert(approvalFrame.at.y-accessFrame.at.y-accessFrame.height>spacing*scale);
});

test("top-level reorder pins legacy implicit sides so unrelated branches do not flip",()=>{
  const {e}=env();
  const draft=newMindDraft(e,p(200,100));
  const map:MindMap={...draft.map,layout:"balanced",topics:{
    [draft.topicId]:{...draft.map.topics[draft.topicId],childIds:["one","two","three"]},
    one:{id:"one",text:"一",collapsed:false,childIds:[]},two:{id:"two",text:"二",collapsed:false,childIds:[]},three:{id:"three",text:"三",collapsed:false,childIds:[]},
  }};
  assert(finishTopicDraft(e,{...draft,map},map.topics[map.rootId].text));
  assert.equal(topSide(map,"two"),"left");
  assert(moveTopic(e,ref("one",map.id),{target:"three",place:"after",side:"right"}));
  const reordered=getMap(e,map.id)!;assert.deepEqual(reordered.topics[map.rootId].childIds,["two","three","one"]);
  assert.equal(topSide(reordered,"two"),"left");assert.equal(topSide(reordered,"three"),"right");
});

test("mouse target preview marks valid reparent, rejects a cycle, and cancels without speculative focus or edits",()=>{
  const {e,mind,screen}=env();
  const child=add(e,ref("child-a"),"下层");
  const map=getMap(e,"map-a")!;
  assert(mind.focus(map.id,map.rootId));
  const source=screen(center(map,"child-a")),invalid=screen(center(map,child)),valid=screen(center(map,"child-b",-6));
  const before=e.doc;
  assert(mind.down(1,"mouse",source));mind.move(1,invalid);
  assert.equal(mind.decor().drop?.valid,false);mind.up(1,invalid);
  assert.strictEqual(e.doc,before);assert.equal(mind.selected?.topicId,map.rootId);
  assert(mind.down(2,"mouse",source));mind.move(2,valid);assert.equal(mind.decor().drop?.valid,true);
  mind.cancelPointer();assert(!mind.up(2,valid));assert.strictEqual(e.doc,before);
  assert(mind.down(3,"mouse",source));mind.move(3,valid);mind.up(3,valid);
  assert.equal(parentIndex(getMap(e,map.id)!).get("child-a"),"child-b");
  assert.equal(topSide(getMap(e,map.id)!,"child-a"),topSide(map,"child-b"));
  assert.equal(mind.selected?.topicId,"child-a");e.undo();assert.strictEqual(e.doc,before);
});

test("Shift selects peers and their branches move together under an expanded target in tree order",()=>{
  const {e,mind,screen}=env(),mapId="map-a";
  const leaf=add(e,ref("child-a"),"保留子分支"),other=add(e,ref("root-a"),"另一个一级主题");
  const target=add(e,ref("root-a"),"放置目标");
  const existing=add(e,ref(target),"已有子节点");assert(foldTopic(e,ref(target)));
  const before=getMap(e,mapId)!;
  const tap=(topic:string,shift=false)=>{const p=screen(center(before,topic));assert(mind.down(1,"mouse",p,shift));mind.up(1,p);};
  tap(other);tap(leaf,true);tap("child-a",true);
  assert.deepEqual(new Set(e.selectedTopics.get(mapId)),new Set([other,leaf,"child-a"]));
  const from=screen(center(before,leaf)),invalid=screen(center(before,other)),destination=screen(center(before,target));
  assert(mind.down(2,"mouse",from));mind.move(2,invalid);assert.equal(mind.decor().drop?.valid,false);mind.up(2,invalid);
  assert.strictEqual(getMap(e,mapId),before);
  const revision=e.history.revision;
  assert(mind.down(3,"mouse",from));mind.move(3,destination);assert(mind.decor().drop?.valid);
  const drag=mind.decor().drag!;
  assert.deepEqual(drag.source.roots,["child-a",other]);
  assert.deepEqual(drag.source.ids,new Set(["child-a",leaf,other]));
  mind.up(3,destination);assert(!mind.decor().drag);
  const after=getMap(e,mapId)!;
  assert.equal(e.history.revision,revision+1);
  assert.equal(after.topics[target].collapsed,false);
  assert.deepEqual(after.topics[target].childIds,[existing,"child-a",other]);
  assert.deepEqual(after.topics["child-a"].childIds,[leaf]);
  assert.deepEqual(after.origin,before.origin);
  e.undo();assert.strictEqual(getMap(e,mapId),before);
});

test("tap selects nested topic; top-edge drop reorders and a different map is not a valid drop target",()=>{
  const {e,mind,screen}=env();
  const node=add(e,ref("child-a"),"一"),second=add(e,ref(node),"二","sibling");
  const map=getMap(e,"map-a")!,other=getMap(e,"map-b")!;
  assert.equal(Boolean(mind.selected),false,"start outside topic editing mode");
  const source=screen(center(map,second));
  assert(mind.down(1,"touch",source));mind.up(1,source);
  assert.equal(mind.selected?.topicId,second);assert.equal(e.selection,map.id);
  const wrong=screen(center(other,other.rootId));
  assert(mind.down(2,"touch",source));mind.move(2,wrong);assert(!mind.decor().drop);mind.up(2,wrong);
  const box=topicBoxes(map).find(t=>t.topic.id===node)!.box;
  const target=screen(p(box.at.x+box.width/2,box.at.y+1));
  assert(mind.down(3,"touch",source));mind.move(3,target);assert.equal(mind.decor().drop?.drop.place,"before");mind.up(3,target);
  assert.deepEqual(getMap(e,map.id)!.topics["child-a"].childIds,[second,node]);
  e.select("shape-start");assert(!mind.selected);
});
test("hovering a new mind map previews exactly the root at the snapped release point",()=>{
  const {e,mind,ready}=env(),history=e.history;
  mind.armCreate(true);
  for(const point of [p(521.75,194.6),p(128.3,347.25)]){
    const bounds=placementBox("mind",point,e.camera);
    assert.equal(ready.length,0);
    assert(mind.down(1,"mouse",point));
    assert(mind.up(1,point));
    const draft=ready.pop()!,map=draft.map;
    const [root]=topicBoxes(map);
    const {at,width,height}=root.box;
    assert.deepEqual(bounds,{at,width,height});
    assert.equal(mindPlacement().label,root.topic.text);
    assert.equal(mindPlacement().theme,map.theme);
    assert.deepEqual(p(at.x+width/2,at.y+height/2),map.origin);
    assert.strictEqual(e.history,history);
    mind.armCreate(true);
  }
});
test("create gesture issues a draft; keyboard actions protect composition and support consecutive structural edits",()=>{
  const {e,mind,ready,screen}=env(), blank=screen(p(800,-200));
  mind.armCreate(true);assert(mind.down(1,"touch",blank));mind.up(1,blank);
  assert.equal(ready.length,1);assert(!e.doc.objects[ready[0].map.id]);
  const key={key:"Enter",ctrlKey:false,metaKey:false,shiftKey:false,isComposing:false};
  assert.equal(topicEditKey(key,true,false),undefined);
  assert.equal(topicEditKey(key,false,true),undefined);
  assert.equal(topicEditKey({...key,isComposing:true},false,false),undefined);
  assert.equal(topicEditKey({...key,keyCode:229},false,false),undefined);
  assert.equal(topicEditKey({...key,shiftKey:true},false,false),undefined,"allow the native textarea line break");
  assert.equal(topicEditKey({...key,ctrlKey:true},false,false),"newline");
  assert.equal(topicEditKey({...key,metaKey:true},false,false),"newline");
  assert.equal(topicEditKey({...key,key:"Tab"},false,false),"child");
  assert.equal(topicEditKey({...key,key:"Tab",shiftKey:true},false,false),undefined);
  assert.equal(topicEditKey(key,false,false),"commit");
  const escape={...key,key:"Escape"};
  assert.equal(topicEditKey(escape,true,false),undefined);
  assert.equal(topicEditKey(escape,false,true),undefined);
  assert.equal(topicEditKey({...escape,isComposing:true},false,false),undefined);
  assert.equal(topicEditKey({...escape,keyCode:229},false,false),undefined);
  assert.equal(topicEditKey(escape,false,false),"commit");
});

test("pasted outlines accept mixed list markers and indentation and commit the full hierarchy once",()=>{
  const {e}=env(),before=e.doc;
  const outline="- 会议室预约与门禁系统升级需求\r\n  服务器\r\n    - 服务器迁移\r\n      将现有系统迁移至校内服务器\r\n    Linux 环境搭建\r\n  - 后端程序\r\n    .NET 10\r\n  - 微信小程序\r\n  - 嵌入式门禁系统开发";
  const root=importTopicOutline(e,outline,p(240,340))!;
  const map=getMap(e,root.mapId)!,labels=(map:MindMap,id:string)=>map.topics[id].childIds.map(child=>map.topics[child].text);
  assert.equal(map.topics[root.topicId].text,"会议室预约与门禁系统升级需求");
  assert.deepEqual(labels(map,root.topicId),["服务器","后端程序","微信小程序","嵌入式门禁系统开发"]);
  const [server,backend]=map.topics[root.topicId].childIds;
  assert.deepEqual(labels(map,server),["服务器迁移","Linux 环境搭建"]);
  assert.deepEqual(labels(map,backend),[".NET 10"]);
  assert.equal(e.history.past.length,1);
  assert(foldTopic(e,ref(backend,map.id)));
  const target={mapId:map.id,topicId:backend};
  assert(importTopicOutline(e,"\\- 功能一\\\n&#x20; \\- 补充说明\\\n功能二\n\t保留 Windows 路径 C:\\",p(0,0),target));
  const inserted=getMap(e,map.id)!;
  assert.equal(inserted.topics[backend].collapsed,false);
  assert.deepEqual(labels(inserted,backend),[".NET 10","功能一","功能二"]);
  const [,first,second]=inserted.topics[backend].childIds;
  assert.deepEqual(labels(inserted,first),["补充说明"]);
  assert.deepEqual(labels(inserted,second),["保留 Windows 路径 C:\\"]);
  assert.throws(()=>importTopicOutline(e,"- \n ",p(0,0),target),/至少一行/);
  assert.strictEqual(getMap(e,map.id),inserted);
  e.undo();assert.deepEqual(labels(getMap(e,map.id)!,backend),[".NET 10"]);
  e.undo();e.undo();assert.strictEqual(e.doc,before);
});

test("pasted outlines keep explicit line breaks inside their topics",()=>{
  const {e}=env();
  const outline=[String.raw`- 预约计划\n审核规则`,String.raw`  - 提交\n\n确认`,String.raw`  - C:\\notes`].join("\r\n");
  const root=importTopicOutline(e,outline,p(240,340))!,map=getMap(e,root.mapId)!;
  const topic=map.topics[root.topicId];
  assert.equal(topic.text,"预约计划\n审核规则");
  assert.deepEqual(topic.childIds.map(id=>map.topics[id].text),["提交\n\n确认",String.raw`C:\notes`]);
  assert.deepEqual(layoutMap(map).find(row=>row.topic.id===topic.childIds[0])?.lines,["提交","","确认"]);
});
