import assert from "node:assert/strict";
import {test} from "node:test";
import {DIRECTIONAL_MIND_LAYOUTS,MIND_LAYOUTS,readDocument,STRUCTURED_MIND_LAYOUTS} from "../core/document.ts";
import type {BoardDocument,Connector,Id,MindMap,Topic} from "../core/document.ts";
import type {Box,Point} from "../core/geometry.ts";
import {executeBatch} from "../features/board-commands.ts";
import {resolveFlowEndpoint} from "../features/flow-ports.ts";
import {AssetVault} from "../features/image-assets.ts";
import {MindMapInput} from "../features/mindmap-input.ts";
import {layoutGroups,layoutIndex,layoutMap,topicAt,topicBox} from "../features/mindmap-layout.ts";
import {addMatrixColumn,commitMindTableChange,finishTimelineDraft,finishTopicDraft,foldTopic,getMap,planTopicMove,setMindStyle,topicDraft,topSide,
  withBranchLayout,withBranchOption,withFishboneDirection,withMindLayout,withMindStructureOption,withTopicDate,withTopicInput,withTopicSide} from "../features/mindmap.ts";
import {finishSchedule,matrixCellDraft} from "../features/mindmap.ts";
import {durationDays,parseSchedule,reschedule,scheduleOverview,scheduleRows,scheduleStatus,withSchedule} from "../features/mindmap-schedule.ts";
import {timelineCaption,timelineDateAt,timelineDayAt,timelineCoordinate} from "../features/mindmap-timeline.ts";
import {beginTimelineDrag,previewTimelineDrag} from "../features/timeline-drag.ts";
import {calendarDay} from "../core/calendar-date.ts";
import {changeMatrixRow,changeTreeTableColumn,materializeMatrixRows,renameMatrixRowAt,withTreeTableValue} from "../features/mindmap-table-data.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {buildScene,hitDetail,hitTest} from "../scene/board.ts";
import type {DrawGroup} from "../scene/board.ts";
import {SceneProjection} from "../scene/projector.ts";
import {hitMatrix} from "../scene/matrix-picks.ts";
import {hitTimeline,pickTimeline} from "../scene/timeline-picks.ts";
import {EditorSession} from "../session/editor.ts";
import {mindViewportBoard} from "./fixtures/mind-viewport.ts";
import {mixed} from "./fixtures/mixed.ts";

const topic=(id:Id,childIds:Id[]=[],extra?:Partial<Topic>):Topic=>({id,text:id,childIds,collapsed:false,...extra});
const source:MindMap={id:"map",kind:"mindmap",rootId:"root",origin:{x:120,y:-80},layout:"balanced",
  theme:"mint",branchColors:[3,1,2],spacing:22,skin:"capsule",scale:1.25,topics:{
    root:topic("root",["a","b","c"]),
    a:topic("a",["a1","a2"],{side:"left",appearance:{width:156}}),
    a1:topic("a1",["detail"]),detail:topic("detail",[],{text:"补充\n细节",completed:true,appearance:{width:78}}),
    a2:topic("a2"),b:topic("b",["hidden"],{side:"right",collapsed:true}),hidden:topic("hidden",[],{completed:true}),
    c:topic("c",["c1","c2"]),c1:topic("c1",[],{text:"比其他同级主题宽的标签"}),c2:topic("c2"),
  }};
const shape=mixed.objects["shape-start"];
const wire:Connector={id:"wire",kind:"connector",from:{kind:"anchor",objectId:source.id,topicId:"detail",portId:"east"},
  to:{kind:"anchor",objectId:shape.id,portId:"west"},routing:"orthogonal",waypoints:[{x:600,y:140}],
  label:"",arrow:"end",stroke:"#357fb3"};
const foldedWire:Connector={...wire,id:"folded-wire",from:{kind:"anchor",objectId:source.id,topicId:"hidden",portId:"east"}};
const board:BoardDocument={id:"structured-mind",schemaVersion:1,theme:"paper",assets:{},
  order:[wire.id,foldedWire.id,shape.id,source.id],objects:{[wire.id]:wire,[foldedWire.id]:foldedWire,[shape.id]:shape,[source.id]:source}};
const camera={zoom:1,offset:{x:0,y:0}};
const visible=["root","a","a1","detail","a2","b","c","c1","c2"];
const center=(box:Box):Point=>({x:box.at.x+box.width/2,y:box.at.y+box.height/2});
const incoming=(group:DrawGroup)=>group.items.slice(0,group.items.findIndex(item=>item.kind==="box")).filter(item=>item.kind==="path");
const ref=(topicId:Id)=>({mapId:source.id,topicId});

function setup(doc=board){
  const editor=new EditorSession(doc,camera),projection=new SceneProjection(editor.doc);
  const mind=new MindMapInput(editor,p=>hitTest(projection.all(),p),()=>{});
  editor.listen(change=>{projection.update(editor.doc,change);mind.sync();});
  return {editor,mind,projection};
}

test("direction options mirror the whole structured diagram and respect its arrow keys",()=>{
  for(const [layout,setting,value,axis,direction] of [["tree","treeDirection","left","x","ArrowLeft"],
    ["logic","logicDirection","left","x","ArrowLeft"],["bracket","bracketDirection","left","x","ArrowLeft"],
    ["org","orgDirection","up","y","ArrowUp"]] as const){
    const before={...source,layout},after=withMindStructureOption(before,setting,value)!;
    const baseline=layoutIndex(layoutMap(before)),mirrored=layoutIndex(layoutMap(after));
    for(const id of visible)assert(Math.abs(center(baseline.get(id)!.box)[axis]+center(mirrored.get(id)!.box)[axis])<1e-8);
    const branches=(map:MindMap)=>incoming(buildScene({...board,order:[map.id],objects:{map}})[0]);
    const old=branches(before),next=branches(after);
    assert.equal(old.length,next.length);
    for(const [i,line] of next.entries()){
      for(const [k,p] of line.points.entries())assert(Math.abs(old[i].points[k][axis]+p[axis]-2*source.origin[axis])<1e-8);
      for(const [k,segment] of (line.segments??[]).entries()){
        const before=old[i].segments![k];
        assert.deepEqual(segment.from,line.points[k]);
        assert.deepEqual(segment.to,line.points[k+1]);
        if(segment.controls&&before.controls)for(const control of ["c1","c2"] as const)
          assert(Math.abs(before.controls[control][axis]+segment.controls[control][axis]-2*source.origin[axis])<1e-8);
      }
    }
    const {mind}=setup({...board,objects:{...board.objects,map:after}});
    assert(mind.focus(after.id,after.rootId));
    assert(mind.navigate(direction.toLowerCase()));
    assert(mind.selected?.topicId!==after.rootId);
    assert.strictEqual(after.topics,before.topics);
  }
  const switched=withTopicSide(source,"a","right")!;
  assert.equal(layoutIndex(layoutMap(switched)).get("a")?.side,"right");
  assert.equal(withTopicSide(source,"a1","right"),undefined);
});

test("grid configuration changes the placement and round-trips even after changing layouts",()=>{
  const grid={...source,layout:"grid" as const};
  const single=withMindStructureOption(grid,"gridColumns",1)!;
  const index=layoutIndex(layoutMap(single));
  assert.deepEqual(source.topics.root.childIds.map(id=>index.get(id)?.gridRow),[0,1,2]);
  assert.equal(withMindStructureOption(grid,"gridColumns",13),undefined);
  const tree=withMindLayout(single,"tree")!;
  const file=encodeProject({...board,objects:{...board.objects,map:tree}},new AssetVault());
  const legacy=JSON.parse(file);
  assert.deepEqual(legacy.mindStructureOptions,{map:{gridColumns:1}});
  assert.deepEqual(decodeProject(file).document.objects.map,tree);
  assert.throws(()=>decodeProject(JSON.stringify({...legacy,mindStructureOptions:{map:{gridColumns:0}}})),/结构设置无效/);
});

test("tree table data columns render multiline editing values, retain the row hit, and survive a project round trip",()=>{
  let map:MindMap={...source,layout:"tree-table"};
  map=changeTreeTableColumn(changeTreeTableColumn(map,"root","add"),"root","add");
  const [first,second]=map.topics.root.structureData!.columns!;
  map=changeTreeTableColumn(map,"root","rename",first.id,"负责人");
  map=withTreeTableValue(map,"root","a",first.id,"王明\n协助人：李珊");
  map=changeTreeTableColumn(map,"root","left",second.id);
  const rows=layoutMap(map),table=rows[0].treeTableLayout!;
  assert.deepEqual(table.columnIds,[second.id,first.id]);
  assert(table.labels.some(label=>label.lines.join("\n")==="王明\n协助人：李珊"));
  const row=topicBox(map,"a")!,p={x:map.origin.x+(table.edges[1]+table.edges[2])/2,y:center(row.box).y};
  assert.deepEqual(topicAt(map,p),{topicId:"a",box:row.box,columnId:first.id});
  const doc={...board,objects:{...board.objects,map}};
  const group=buildScene(doc).find(group=>group.id===map.id)!;
  assert.equal(group.topicCount,visible.length);
  assert.equal(hitDetail([group],p)?.topicId,"a");
  assert(group.items.some(item=>item.kind==="nodeLabel"&&item.text==="负责人"));
  for(const encoding of ["legacy","editable"] as const)assert.deepEqual(decodeProject(encodeProject(doc,new AssetVault(),undefined,encoding)).document.objects.map,map);
  const {editor}=setup(doc);
  assert(commitMindTableChange(editor,changeTreeTableColumn(map,"root","remove",first.id),"删除列"));
  assert.equal(getMap(editor,map.id)?.topics.a.structureData,undefined);
  editor.undo();assert.equal(getMap(editor,map.id)?.topics.a.structureData?.cells?.[first.id],"王明\n协助人：李珊");
});

test("matrix row headers and cell values are independent, with real editable cells and atomic removal",()=>{
  let map=materializeMatrixRows({...source,layout:"matrix"},"root");
  const id=map.topics.a1.structureData!.rowId!;
  map=changeMatrixRow(map,"root","rename",id,"预估工期");
  map=withTopicInput(map,"a1","4 人日",false);
  const layout=layoutMap(map),address=layoutIndex(layout).get("a1")?.matrixAddress;
  assert.equal(layout[0].matrixLayout!.labels[address!.row-1].lines.join(""),"预估工期");
  assert.equal(map.topics.a1.text,"4 人日");
  map=addMatrixColumn(changeMatrixRow(map,"root","add"),"root");
  const column=map.topics[map.topics.root.childIds.at(-1)!];
  assert(column.childIds.some(cell=>map.topics[cell].structureData?.rowId===id&&map.topics[cell].text===""));
  const doc={...board,objects:{...board.objects,map}};
  assert.deepEqual(decodeProject(encodeProject(doc,new AssetVault())).document.objects.map,map);
  const {editor}=setup(doc),before=editor.doc;
  assert(commitMindTableChange(editor,changeMatrixRow(map,"root","remove",id),"删除矩阵行",true));
  assert.equal(getMap(editor,map.id)?.topics.detail,undefined);
  assert(!editor.doc.objects[wire.id]);assert(!editor.doc.objects[foldedWire.id]);
  editor.undo();assert.strictEqual(editor.doc,before);
  editor.deleteConnectedLines=false;
  assert(commitMindTableChange(editor,changeMatrixRow(map,"root","remove",id),"删除矩阵行",true));
  assert.equal((editor.doc.objects[wire.id] as Connector).from.kind,"free");
  editor.undo();assert.strictEqual(editor.doc,before);
});

test("every structure can own a nested branch without covering adjacent native topics",()=>{
  for(const outer of MIND_LAYOUTS)for(const inner of MIND_LAYOUTS){
    const map=withBranchLayout({...source,layout:outer},"a",inner)!;
    const rows=layoutMap(map),groups=layoutGroups(map,rows);
    assert.deepEqual(groups.map(group=>[group.view.rootId,group.view.layout]),[["root",outer],["a",inner]]);
    assert.equal(new Set(rows.map(row=>row.topic.id)).size,visible.length);
    const group=buildScene({...board,order:[map.id],objects:{map}})[0];
    assert.equal(group.topicCount,visible.length);
    for(const row of rows){
      const world=topicBox(map,row.topic.id)!.box;
      assert.equal(hitDetail([group],center(world),0)?.topicId,row.topic.id,`${outer}/${inner}/${row.topic.id}`);
    }
    for(const [i,row] of rows.entries())for(const peer of rows.slice(i+1)){
      const a=row.box,b=peer.box;
      assert(a.at.x+a.width<=b.at.x||b.at.x+b.width<=a.at.x||a.at.y+a.height<=b.at.y||b.at.y+b.height<=a.at.y,
        `${outer}/${inner}:${row.topic.id}/${peer.topic.id}`);
    }
  }
});

test("nested calendar and tree-table scopes keep settings, dates and clickable cells across undo and both project formats",()=>{
  let map=withBranchLayout({...source,layout:"logic"},"a","timeline")!;
  map=withBranchOption(map,"a","timelineFlow","vertical")!;
  map=withTopicDate(withTopicDate(map,"a1","2026-06-20")!,"a2","2026-06-01")!;
  map=withBranchLayout(map,"a1","fishbone")!;
  map=withBranchOption(map,"a1","fishboneDirection","right")!;
  map=withBranchLayout(map,"c","tree-table")!;
  map=changeTreeTableColumn(map,"c","add");
  const column=map.topics.c.structureData!.columns![0].id;
  map=withTreeTableValue(map,"c","c1",column,"审批组");
  const rows=layoutMap(map),index=layoutIndex(rows),c=index.get("c")!,table=c.treeTableLayout!;
  assert(center(index.get("a2")!.box).y<center(index.get("a1")!.box).y);
  assert(center(index.get("detail")!.box).x>center(index.get("a1")!.box).x);
  const dataPoint={x:map.origin.x+c.scopeOffset!.x+(table.edges[0]+table.edges[1])/2,y:center(topicBox(map,"c1")!.box).y};
  assert.equal(topicAt(map,dataPoint)?.columnId,column);
  const doc={...board,objects:{...board.objects,map}},group=buildScene(doc).find(part=>part.id===map.id)!;
  assert.equal(hitDetail([group],dataPoint,0)?.topicId,"c1");
  assert(group.items.some(item=>item.kind==="nodeLabel"&&item.text==="审批组"));
  assert(group.items.some(item=>item.kind==="nodeLabel"&&item.text==="2026-06-08"));
  const {editor,mind}=setup(doc),before=editor.doc;
  assert(mind.focus(map.id,"root"));assert(mind.navigate("arrowright"));
  assert(mind.focus(map.id,"a"));assert(mind.navigate("arrowdown"));assert.equal(mind.selected?.topicId,"a2");
  assert(foldTopic(editor,ref("a")));assert.equal(topicBox(getMap(editor,map.id)!,"a2"),undefined);
  editor.undo();assert.strictEqual(editor.doc,before);
  const legacy=encodeProject(editor.doc,new AssetVault());
  const packed=JSON.parse(legacy);
  assert.equal(packed.topicBranchStructures.map.a.options.timelineFlow,"vertical");
  assert.equal(packed.document.objects.map.topics.a.branchStructure,undefined);
  assert.throws(()=>decodeProject(JSON.stringify({...packed,topicBranchStructures:{map:{a:{layout:"missing"}}}})),/子分支结构无效/);
  for(const encoding of [legacy,encodeProject(editor.doc,new AssetVault(),undefined,"editable")]){
    assert.deepEqual(decodeProject(encoding).document.objects.map,map);
  }
});

test("changing layout preserves one tree, focus, completion and bound connectors through both project formats",()=>{
  const {editor,mind,projection}=setup(),vault=new AssetVault();
  const original=editor.doc;
  assert(mind.focus(source.id,"detail"));
  for(const layout of [...STRUCTURED_MIND_LAYOUTS,...DIRECTIONAL_MIND_LAYOUTS]){
    const before=editor.doc,past=editor.history.past.length;
    const command={op:"setMapLayout",id:source.id,layout};
    assert.equal(executeBatch(editor,vault,[command]).results[0].changed,true);
    const map=getMap(editor,source.id)!;
    assert.equal(map.layout,layout);
    assert.equal(editor.history.past.length,past+1);
    assert.strictEqual(map.topics,(original.objects[source.id] as MindMap).topics);
    assert.deepEqual({...map,layout:source.layout},source);
    assert.strictEqual(editor.doc.objects[wire.id],original.objects[wire.id]);
    assert.deepEqual(wire.waypoints,[{x:600,y:140}]);
    assert.deepEqual(mind.selected,ref("detail"));
    const group=projection.all().find(g=>g.id===source.id)!;
    const placed=(id:Id)=>topicBox(map,id)!.box;
    assert.equal(hitDetail([group],center(placed("detail")))?.topicId,"detail");
    assert.equal(group.topicCount,visible.length);
    assert.equal(topicBox(map,"hidden"),undefined);
    assert.notEqual(layoutIndex(layoutMap(map)).get("detail")?.checkLabelWidth,undefined);
    assert.equal(layoutIndex(layoutMap(map)).get("b")?.topic.collapsed,true);
    for(const [record,id] of [[wire,"detail"],[foldedWire,"b"]] as const){
      const end=resolveFlowEndpoint(editor.doc,record.from)!;
      const box=placed(id),path=projection.all().find(g=>g.id===record.id)!.items[0];
      assert.equal(end.x,box.at.x+box.width);
      assert.equal(end.y,box.at.y+box.height*(id==="detail"&&DIRECTIONAL_MIND_LAYOUTS.some(v=>v===layout)?1:.5));
      assert(path.kind==="path"&&path.points[0].x===end.x&&path.points[0].y===end.y);
    }
    const legacy=encodeProject(editor.doc,vault),packed=JSON.parse(legacy);
    if(STRUCTURED_MIND_LAYOUTS.some(v=>v===layout)){
      assert.equal(packed.mindLayouts[source.id],layout);
      assert.equal(readDocument(packed.document).objects[source.id].layout,"right");
    }else{
      assert.equal(packed.mindLayouts,undefined);
      assert.equal(packed.document.objects[source.id].layout,layout);
    }
    for(const encoded of [legacy,encodeProject(editor.doc,vault,undefined,"editable")])
      assert.deepEqual(structuredClone(decodeProject(encoded).document),structuredClone(editor.doc));
    const changed=editor.doc;
    assert.equal(executeBatch(editor,vault,[command]).results[0].changed,false);
    assert.equal(editor.history.past.length,past+1);
    editor.undo();assert.strictEqual(editor.doc,before);
    editor.redo();assert.strictEqual(editor.doc,changed);
  }
});

test("tree uses pre-order indentation and a continuous run to each direct child",()=>{
  const map={...source,layout:"tree"} as const,rows=layoutMap(map);
  assert.deepEqual(rows.map(row=>row.topic.id),visible);
  const root=rows[0].box,indent=rows[1].box.at.x-root.at.x;
  assert(indent>0);
  for(let i=1;i<rows.length;i++){
    const {box,depth}=rows[i],prior=rows[i-1].box;
    assert(Math.abs(box.at.x-(root.at.x+indent*depth))<1e-8);
    assert(box.at.y>prior.at.y+prior.height);
  }
  const [group]=buildScene({...board,objects:{map},order:[map.id]}),paths=incoming(group);
  assert(paths.every(path=>!path.curved&&path.points[0].x===path.points[1].x&&path.points[1].y===path.points[2].y));
  assert.equal(paths.length,rows.length-1);
  assert.deepEqual(paths[4].points[0],paths[0].points[1]);
  assert.deepEqual(paths[5].points[0],paths[4].points[1]);
});

test("default topic boxes use whole grid cells and parent-to-child clearances use half cells",()=>{
  const topics={root:topic("root",["a"],{text:"中心主题"}),a:topic("a",["b","c"],{text:"第一分支"}),
    b:topic("b",["d"],{text:"第二层"}),c:topic("c",[],{text:"多行\n主题"}),
    d:topic("d",[],{text:"继续展开并验证长标题".repeat(5)})};
  for(const layout of MIND_LAYOUTS){
    const rows=layoutMap({...source,layout,topics,spacing:undefined,scale:undefined});
    const index=layoutIndex(rows);
    for(const {box,parent,depth,side} of rows){
      assert.equal(box.width%22,0,layout);assert.equal(box.height%22,0,layout);
      if(!parent)continue;
      const prior=index.get(parent)!.box;
      const gap=layout==="org"||layout==="grid"?box.at.y-prior.at.y-prior.height:
        side==="left"?prior.at.x-box.at.x-box.width:box.at.x-prior.at.x-prior.width;
      if(DIRECTIONAL_MIND_LAYOUTS.some(mode=>mode===layout))assert.equal(gap,depth===1?110:44);
      if(["logic","bracket","org","grid"].includes(layout))assert(gap>0&&gap%11===0,layout+" "+gap);
    }
  }
  const fixed=layoutMap({...source,layout:"left",scale:1,spacing:13,topics:{...topics,
    a:{...topics.a,appearance:{width:137}},b:{...topics.b,collapsed:true}}});
  assert.equal(layoutIndex(fixed).get("a")!.box.width,137);
  const [root,branch,first,second]=fixed.map(row=>row.box);
  assert.equal(root.at.x-branch.at.x-branch.width,110);
  assert.equal(branch.at.x-first.at.x-first.width,44);
  assert(Math.abs(second.at.y-first.at.y-first.height-13*.8*.55)<1e-6);
});
test("logic shares a single rail per sibling group in the center of a level gutter",()=>{
  const map={...source,layout:"logic"} as const,rows=layoutMap(map),index=layoutIndex(rows);
  const column=(depth:number)=>rows.filter(row=>row.depth===depth);
  for(let depth=1;depth<=3;depth++){
    const current=column(depth),prior=column(depth-1),left=current[0].box.at.x;
    assert(current.every(row=>row.box.at.x===left));
    assert(prior.every(({box})=>box.at.x+box.width<left));
    assert(current.every(({box},i)=>!i||box.at.y>current[i-1].box.at.y+current[i-1].box.height));
  }
  const [group]=buildScene({...board,objects:{map},order:[map.id]});
  const paths=incoming(group).map(path=>{
    const [a,b]=path.points;
    assert(!path.curved&&path.points.length===2&&(a.x===b.x||a.y===b.y));
    return [a,b];
  });
  const rail=new Map<number,number>();
  for(const row of rows.slice(1)){
    const b=topicBox(map,row.topic.id)!.box,y=center(b).y;
    const [start]=paths.find(([a,end])=>end.x===b.at.x&&end.y===y&&a.y===y)!;
    const shared=rail.get(row.depth);
    if(shared!==undefined)assert.equal(start.x,shared);
    else rail.set(row.depth,start.x);
    const a=topicBox(map,row.parent!)!.box,from={x:a.at.x+a.width,y:center(a).y};
    assert(paths.some(([a,b])=>a.x===from.x&&a.y===from.y&&b.x===start.x&&b.y===from.y));
  }
  assert.equal(paths.filter(([a,b])=>a.x===rail.get(1)&&b.x===rail.get(1)).length,1);
});

test("logic aligns parents to the middle visible child centers with unequal heights and nested branches",()=>{
  const map:MindMap={...source,layout:"logic",topics:{...source.topics,
    a:{...source.topics.a,childIds:["a1","between","a2"]},a1:{...source.topics.a1,text:"多行\n第一行\n第二行\n第三行"},
    between:topic("between"),c2:{...source.topics.c2,text:"说明\n另一行\n第三行"},
  }};
  const rows=layoutMap(map),index=layoutIndex(rows);
  for(const row of rows){
    const children=row.topic.childIds.flatMap(id=>index.get(id)??[]);
    if(!children.length)continue;
    const i=(children.length-1)/2,left=center(children[Math.floor(i)].box).y,right=center(children[Math.ceil(i)].box).y;
    assert(Math.abs(center(row.box).y-(left+right)/2)<1e-8,row.topic.id);
  }
});

test("organization chart aligns each level vertically and allocates disjoint sibling spans",()=>{
  const map={...source,layout:"org"} as const,rows=layoutMap(map),index=layoutIndex(rows);
  for(let depth=1;depth<=3;depth++){
    const current=rows.filter(row=>row.depth===depth),prior=rows.filter(row=>row.depth===depth-1),top=current[0].box.at.y;
    assert(current.every(row=>row.box.at.y===top));
    assert(prior.every(({box})=>box.at.y+box.height<top));
    assert(current.every(({box},i)=>!i||box.at.x>current[i-1].box.at.x+current[i-1].box.width));
  }
  const [group]=buildScene({...board,objects:{map},order:[map.id]}),paths=incoming(group);
  for(const [i,row] of rows.slice(1).entries()){
    const parent=index.get(row.parent!)!.box,path=paths[i],points=path.points;
    assert(!path.curved);
    assert.deepEqual(points[0],{x:map.origin.x+center(parent).x,y:map.origin.y+parent.at.y+parent.height});
    assert.deepEqual(points.at(-1),{x:map.origin.x+center(row.box).x,y:map.origin.y+row.box.at.y});
    assert(points.slice(1).every((p,j)=>p.x===points[j].x||p.y===points[j].y));
  }
});

test("curly braces group the visible direct children without individual wires, including singleton groups",()=>{
  const map={...source,layout:"bracket"} as const,rows=layoutMap(map);
  const [group]=buildScene({...board,objects:{map},order:[map.id]});
  const braces=incoming(group);
  const parents=rows.filter(row=>!row.topic.collapsed&&row.topic.childIds.length);
  assert.equal(braces.length,parents.length);
  const gap=66; // Nearest half-cell to (30 + 22) × 1.25.
  for(const [i,parent] of parents.entries()){
    const brace=braces[i],[top,shoulder,,tip,,,bottom]=brace.points;
    const box=topicBox(map,parent.topic.id)!.box,right=box.at.x+box.width;
    const kids=parent.topic.childIds.map(id=>topicBox(map,id)!.box),first=center(kids[0]).y,last=center(kids.at(-1)!).y;
    assert.deepEqual(brace.segments?.map(segment=>Boolean(segment.controls)),[true,false,true,true,false,true]);
    assert.deepEqual(brace.segments![0].from,top);
    assert.deepEqual(brace.segments![5].to,bottom);
    assert(right<tip.x&&tip.x<shoulder.x&&shoulder.x<top.x&&top.x===bottom.x&&top.x<kids[0].at.x);
    assert(Math.abs(tip.y-center(box).y)<1e-8);
    assert(Math.abs(tip.y-(first+last)/2)<1e-8);
    assert(kids.every(child=>Math.abs(child.at.x-right-gap)<1e-8));
    if(kids.length===1)assert(top.y<first&&bottom.y>first);
    else{assert(Math.abs(top.y-first)<1e-8);assert(Math.abs(bottom.y-last)<1e-8);}
  }
  const frames=group.items.filter(item=>item.kind==="box"),child=topicBox(map,"a1")!.box;
  assert.equal(frames[rows.findIndex(row=>row.topic.id==="a1")].strokeWidth,0);
  assert.equal(frames[rows.findIndex(row=>row.topic.id==="a1")].fill,"transparent");
  assert.equal(hitDetail([group],center(child),0)?.topicId,"a1");
  const {mind}=setup({...board,objects:{...board.objects,map}});
  assert(mind.focus(map.id,"a2"));
  assert.equal(mind.navigate("arrowdown"),undefined);
});

test("a brace in a mixed map points to its actual child topics while reserving space for their subtrees",()=>{
  const map=withBranchLayout({...source,layout:"bracket"},"a","org")!;
  const [group]=buildScene({...board,objects:{map},order:[map.id]}),brace=incoming(group)[0];
  const first=center(topicBox(map,"a")!.box).y,last=center(topicBox(map,"c")!.box).y;
  assert.deepEqual(brace.segments?.map(segment=>Boolean(segment.controls)),[true,false,true,true,false,true]);
  assert(Math.abs(brace.points[0].y-first)<1e-8);
  assert(Math.abs(brace.points.at(-1)!.y-last)<1e-8);
  assert(Math.abs(center(topicBox(map,"root")!.box).y-(first+last)/2)<1e-8);
});

test("tree table uses a hierarchy column and a separate topic column in pre-order rows",()=>{
  const map={...source,layout:"tree-table"} as const,rows=layoutMap(map);
  assert.deepEqual(rows.map(row=>row.topic.id),visible);
  assert(rows.every(row=>row.box.at.x===rows[0].box.at.x));
  const [group]=buildScene({...board,objects:{map},order:[map.id]});
  const [frame,divider,...paths]=incoming(group);
  assert.equal(frame.points.length,5);
  assert.deepEqual(frame.points[0],frame.points[4]);
  const [north,south]=divider.points,x=north.x;
  assert.equal(south.x,x);
  assert(rows.every(({topic})=>x<topicBox(map,topic.id)!.box.at.x));
  for(let i=1;i<rows.length;i++){
    const above=topicBox(map,rows[i-1].topic.id)!.box,below=topicBox(map,rows[i].topic.id)!.box;
    const [a,b]=paths[i-1].points;
    assert(a.y>above.at.y+above.height&&a.y<below.at.y&&a.y===b.y&&a.x<x&&b.x>x);
  }
  assert.equal(group.picks.length,rows.length);
  assert.equal(hitDetail([group],{x:x-1,y:center(topicBox(map,"a1")!.box).y}),undefined);
  assert.equal(hitDetail([group],center(topicBox(map,"a1")!.box))?.topicId,"a1");
});

test("grid wraps siblings into rows, reserves space for descendants and routes wrapped links around the cells",()=>{
  const map={...source,layout:"grid"} as const,rows=layoutMap(map),index=layoutIndex(rows);
  const a=index.get("a")!,b=index.get("b")!,c=index.get("c")!,deep=index.get("detail")!;
  assert.equal(a.box.at.y,b.box.at.y);
  assert.equal(center(a.box).x,center(c.box).x);
  assert(c.box.at.y>deep.box.at.y+deep.box.height);
  assert.equal(index.get("a1")!.box.at.y,index.get("a2")!.box.at.y);
  for(const [i,{box}] of rows.entries())for(const other of rows.slice(i+1).map(row=>row.box))
    assert(box.at.x+box.width<=other.at.x||other.at.x+other.width<=box.at.x||
      box.at.y+box.height<=other.at.y||other.at.y+other.height<=box.at.y);
  const [group]=buildScene({...board,objects:{map},order:[map.id]});
  const paths=incoming(group),wrapped=paths[rows.indexOf(c)-1],points=wrapped.points;
  assert.equal(paths.length,rows.length-1);
  assert.equal(points.length,6);
  assert(points[2].x<Math.min(...rows.slice(1).map(row=>row.box.at.x+map.origin.x)));
  assert(points[3].y>deep.box.at.y+deep.box.height+map.origin.y);
  assert.deepEqual(points.at(-1),{x:center(c.box).x+map.origin.x,y:c.box.at.y+map.origin.y});
  const {editor,mind}=setup();
  assert(setMindStyle(editor,source.id,"grid",source.theme));
  assert(mind.focus(source.id,"b"));
  assert(mind.navigate("arrowright"));
  assert.deepEqual(mind.selected,ref("c"));
});

test("dropping on a grid card's center moves the sibling into that row in either direction",()=>{
  for(const embedded of [false,true]){
    const ids=["a","b","c"],group=embedded?"group":"root";
    const grid={layout:"grid",options:{gridColumns:2}} as const;
    const topics={...source.topics,root:topic("root",embedded?[group]:ids),
      ...(embedded?{[group]:topic(group,ids,{branchStructure:grid}),
        a:{...source.topics.a,side:undefined},b:{...source.topics.b,side:undefined},
        c:{...source.topics.c,branchStructure:{layout:"logic" as const}}}:{})};
    const map:MindMap={...source,layout:embedded?"right":"grid",structureOptions:embedded?undefined:grid.options,
      branchColors:embedded?undefined:source.branchColors,topics};
    const {editor,mind}=setup({...board,objects:{map},order:[map.id]});
    const initial=editor.doc,current=()=>getMap(editor,map.id)!;
    const drag=(place:"before"|"after")=>{
      const before=current(),from=center(topicBox(before,"b")!.box),to=center(topicBox(before,"c")!.box);
      assert(mind.down(1,embedded?"touch":"mouse",from));
      assert(mind.move(1,to));
      assert.deepEqual(mind.decor().drop?.drop,{target:"c",place});
      assert.equal(mind.decor().drop?.valid,true);
      assert.strictEqual(current(),before);
      assert(mind.up(1,to));
      assert.deepEqual(current().topics.b.childIds,before.topics.b.childIds);
      assert.deepEqual(current().topics.c.childIds,before.topics.c.childIds);
    };
    drag("after");
    const after=editor.doc;
    assert.equal(editor.history.past.length,1);
    assert.deepEqual(current().topics[group].childIds,["a","c","b"]);
    assert.equal(topicBox(current(),"b")?.gridRow,1);
    drag("before");
    assert.deepEqual(current().topics[group].childIds,ids);
    assert.equal(topicBox(current(),"b")?.gridRow,0);
    editor.undo();assert.strictEqual(editor.doc,after);
    editor.undo();assert.strictEqual(editor.doc,initial);
  }
});

test("table, grid, axis and matrix layouts keep a deep tree editable without truncating its layout",()=>{
  const deep=mindViewportBoard(220);
  for(const layout of ["tree-table","grid","fishbone","timeline","matrix"] as const){
    const map={...deep.objects.map as MindMap,layout};
    const editor=new EditorSession({...deep,objects:{map}},camera);
    const id="t219",last=topicBox(map,id)!;
    assert.equal(last.depth,219);
    assert(Number.isFinite(last.box.at.x)&&Number.isFinite(last.box.at.y));
    const [group]=buildScene(editor.doc);
    assert.equal(group.picks.length,220);
    assert.equal(hitDetail([group],center(last.box))?.topicId,id);
    const draft=topicDraft(editor,{mapId:map.id,topicId:id},"child","deeper")!;
    assert(finishTopicDraft(editor,draft,"更深的主题"));
    assert.equal(topicBox(getMap(editor,map.id)!,"deeper")!.depth,220);
    editor.undo();
    assert.equal(getMap(editor,map.id)?.topics.deeper,undefined);
  }
});

test("fishbone places diagonal ribs on alternating sides of a shared shaft and preserves nested branches",()=>{
  const map={...source,layout:"fishbone"} as const,rows=layoutMap(map);
  const [group]=buildScene({...board,objects:{map},order:[map.id]});
  const [shaft,...branches]=incoming(group),root=topicBox(map,"root")!.box,y=center(root).y;
  const [tail,head]=shaft.points;
  assert.deepEqual(head,{x:root.at.x,y});
  assert.equal(tail.y,y);
  const ribs=rows.slice(1).flatMap((row,i)=>row.depth===1?[branches[i]]:[]);
  assert.equal(ribs.length,3);
  let previous=head.x;
  for(const [i,rib] of ribs.entries()){
    const [join,tip]=rib.points,box=topicBox(map,source.topics.root.childIds[i])!.box;
    assert.equal(join.y,y);
    assert(tail.x<join.x&&join.x<previous&&tip.x<join.x);
    assert.deepEqual(tip,{x:box.at.x+box.width,y:center(box).y});
    assert.equal(Math.sign(tip.y-y),i%2?1:-1);
    previous=join.x;
  }
  const child=topicBox(map,"a1")!.box,parent=topicBox(map,"a")!.box;
  assert(child.at.y+child.height<parent.at.y&&child.at.x+child.width<parent.at.x+parent.width);
  const [start,bend,end]=branches[1].points;
  assert.equal(start.y,parent.at.y);
  assert(start.x===bend.x&&bend.y===end.y&&end.x===child.at.x+child.width);
  const {editor,mind}=setup();
  assert(setMindStyle(editor,source.id,"fishbone",source.theme));
  assert(mind.focus(source.id,"a"));
  assert(mind.navigate("arrowdown"));
  assert.deepEqual(mind.selected,ref("b"));
  assert(mind.navigate("arrowdown"));
  assert.deepEqual(mind.selected,ref("c"));
});

test("fishbone mirrors all ribs, updates arrow navigation and saves direction without changing the tree",()=>{
  const {editor,mind}=setup();
  assert(setMindStyle(editor,source.id,"fishbone",source.theme));
  const left=getMap(editor,source.id)!,right=withFishboneDirection(left,"right")!;
  assert.strictEqual(left.topics,right.topics);
  assert.strictEqual(withFishboneDirection(right,"right"),right);
  assert.equal(withFishboneDirection(left,"down"),undefined);
  const old=editor.doc,oldLayout=layoutMap(left),rightLayout=layoutMap(right);
  assert.notStrictEqual(oldLayout,rightLayout);
  for(const [i,{box,topic}] of rightLayout.entries()){
    const previous=oldLayout[i];
    assert.equal(previous.topic.id,topic.id);
    assert.equal(box.at.x,-previous.box.at.x-previous.box.width);
    assert.equal(box.at.y,previous.box.at.y);
  }
  assert(editor.commitEdit({label:"修改鱼骨图方向",patches:[{op:"putObject",value:right}]},editor.generation));
  const mirror=(p:Point)=>({x:2*right.origin.x-p.x,y:p.y});
  const route=(doc:BoardDocument)=>incoming(buildScene(doc).find(g=>g.id===right.id)!).map(p=>p.points);
  const previous=route(old),next=route(editor.doc);
  for(const [i,path] of next.entries())for(const [j,point] of path.entries()){
    const expected=mirror(previous[i][j]);
    assert(Math.abs(point.x-expected.x)<1e-8&&point.y===expected.y);
  }
  assert(mind.focus(right.id,"a"));assert(mind.navigate("arrowright"));
  assert.deepEqual(mind.selected,ref("a1"));
  assert(mind.navigate("arrowleft"));assert.deepEqual(mind.selected,ref("a"));
  for(const encoding of ["legacy","editable"] as const){
    const file=encodeProject(editor.doc,new AssetVault(),undefined,encoding),stored=JSON.parse(file);
    if(encoding==="legacy"){
      assert.deepEqual(stored.fishboneDirections,{[right.id]:"right"});
      assert.equal(stored.document.objects[right.id].fishboneDirection,undefined);
      assert.throws(()=>decodeProject(JSON.stringify({...stored,fishboneDirections:{[right.id]:"up"}})),/鱼骨图方向/);
    }
    assert.deepEqual(decodeProject(file).document.objects[right.id],right);
  }
  assert.equal(withMindLayout(right,"grid")?.fishboneDirection,"right");
  editor.undo();assert.strictEqual(editor.doc,old);
  editor.redo();assert.equal(getMap(editor,right.id)?.fishboneDirection,"right");
});

test("timeline shows the visible pre-order on one axis with milestones and attached subtopics",()=>{
  const map={...source,layout:"timeline"} as const,rows=layoutMap(map);
  assert.deepEqual(rows.map(row=>row.topic.id),visible);
  assert(rows.every(({box},i)=>!i||box.at.x>rows[i-1].box.at.x+rows[i-1].box.width));
  const [group]=buildScene({...board,objects:{map},order:[map.id]});
  const [axis,...branches]=incoming(group),root=topicBox(map,"root")!.box,y=center(root).y;
  assert.deepEqual(axis.points[0],{x:root.at.x+root.width,y});
  assert.equal(axis.points[1].y,y);
  assert(axis.points[1].x>center(topicBox(map,"c2")!.box).x);
  let i=0;
  for(const row of rows.slice(1)){
    const box=topicBox(map,row.topic.id)!.box,parent=topicBox(map,row.parent!)!.box,above=row.branch%2===0;
    const line=branches[i++],end={x:center(box).x,y:box.at.y+(above?box.height:0)};
    assert.deepEqual(line.points.at(-1),end);
    if(row.depth===1){
      assert.deepEqual(line.points[0],{x:end.x,y});
      const [a,b]=branches[i++].points;
      assert(a.x===end.x&&b.x===end.x&&a.y<y&&b.y>y);
    }else{
      assert.deepEqual(line.points[0],{x:center(parent).x,y:parent.at.y+(above?0:parent.height)});
      assert(line.points.slice(1).every((point,j)=>point.x===line.points[j].x||point.y===line.points[j].y));
    }
  }
  assert.equal(i,branches.length);
});

test("calendar timeline orders dated topics without changing the outline and uses elapsed days on the ruler",()=>{
  let map:MindMap={...source,layout:"timeline"};
  for(const [id,date] of [["a","2026-06-20"],["b","2026-06-01"],["c","2026-06-10"],["detail","2026-06-04"],
    ["a2","2026-06-20"],["hidden","1800-01-01"]])map=withTopicDate(map,id,date)!;
  const rows=layoutMap(map),index=layoutIndex(rows),mark=(id:Id)=>index.get(id)!.timelineMark!;
  assert.deepEqual(rows.map(row=>row.topic.id),["root","b","detail","c","c1","c2","a","a1","a2"]);
  assert.equal(mark("a"),mark("a2"));
  assert(Math.abs((mark("a")-mark("b"))/(mark("c")-mark("b"))-19/9)<1e-10);
  assert.equal(index.get("a1")!.timelineMark,undefined);
  assert.strictEqual(map.topics.root.childIds,source.topics.root.childIds);
  assert.strictEqual(map.topics.a.childIds,source.topics.a.childIds);
  assert(rows[0].timelineAxis!.ticks.every(tick=>tick.label.startsWith("2026")));

  const {editor,mind,projection}=setup({...board,objects:{...board.objects,map}});
  const before=editor.doc;
  assert.equal(withTopicDate(map,"a","2026-02-29"),undefined);
  assert.equal(withTopicDate(map,"a","2024-02-29")?.topics.a.date,"2024-02-29");
  assert.strictEqual(withTopicDate(map,"a","2026-06-20"),map);
  const edited=withTopicDate(map,"a","2026-05-30")!;
  assert(mind.focus(map.id,"a"));
  assert(editor.commitEdit({label:"设置主题日期",patches:[{op:"putObject",value:edited}]},editor.generation));
  assert.deepEqual(mind.selected,ref("a"));
  assert.equal(layoutMap(edited)[1].topic.id,"a");
  assert(mind.navigate("arrowright"));
  assert.deepEqual(mind.selected,ref("a1"));
  assert.strictEqual(editor.doc.objects[wire.id],before.objects[wire.id]);
  const group=projection.all().find(group=>group.id===map.id)!;
  assert(group.items.some(item=>item.kind==="nodeLabel"&&item.text==="2026-05-30"));
  assert.equal(hitDetail([group],center(topicBox(edited,"detail")!.box))?.topicId,"detail");
  const cleared=withTopicDate(edited,"a",undefined)!;
  assert.equal(Object.hasOwn(cleared.topics.a,"date"),false);
  const legacy=encodeProject(editor.doc,new AssetVault()),packed=JSON.parse(legacy);
  assert.equal(packed.topicDates[map.id].a,"2026-05-30");
  assert.equal(packed.document.objects[map.id].topics.a.date,undefined);
  assert.throws(()=>decodeProject(JSON.stringify({...packed,topicDates:{[map.id]:{a:"1900-02-29"}}})),/日期无效/);
  for(const file of [legacy,encodeProject(editor.doc,new AssetVault(),undefined,"editable")]){
    assert.deepEqual(decodeProject(file).document.objects[map.id],edited);
  }
  editor.undo();assert.strictEqual(editor.doc,before);
  editor.redo();assert.equal(getMap(editor,map.id)?.topics.a.date,"2026-05-30");
});

test("timeline connectors use the gap between complete lanes when neighboring topics have different heights",()=>{
  const map:MindMap={...source,layout:"timeline",topics:{...source.topics,
    a1:{...source.topics.a1,text:"长主题\n".repeat(10)+"结束"},
  }};
  const [group]=buildScene({...board,objects:{map},order:[map.id]});
  const parent=topicBox(map,"a")!.box,tall=topicBox(map,"a1")!.box,brief=topicBox(map,"a2")!.box;
  const entry=incoming(group).find(path=>path.points.length===4&&path.points.at(-1)?.x===center(brief).x)!;
  assert(entry);
  const [{y:first},{y:turn},{y:across}]=entry.points;
  assert.equal(first,parent.at.y);
  assert.equal(turn,across);
  assert(across<parent.at.y&&across>tall.at.y+tall.height);
});

test("timeline picks map ruler positions and topic dates in horizontal, vertical and embedded scopes",()=>{
  const pick=(scene:readonly DrawGroup[],point:Point,preferred?:Id)=>hitTimeline(scene,point,2,hitDetail(scene,point,2),preferred?ref(preferred):undefined);
  for(const embedded of [false,true])for(const vertical of [false,true]){
    const rootId=embedded?"a":"root",first=embedded?"a1":"a",last=embedded?"a2":"b",flow=vertical?"vertical":"horizontal";
    let map=embedded?withBranchOption(withBranchLayout(source,rootId,"timeline")!,rootId,"timelineFlow",flow)!:
      withMindStructureOption({...source,layout:"timeline"},"timelineFlow",flow)!;
    map=withTopicDate(withTopicDate(map,first,"2026-06-01")!,last,"2026-06-20")!;
    const rows=layoutMap(map),index=layoutIndex(rows),root=index.get(rootId)!,along=vertical?"y":"x";
    const shift=map.origin[along]+(root.scopeOffset?.[along]??0),base=center(topicBox(map,rootId)!.box);
    const firstMark=index.get(first)!.timelineMark!,lastMark=index.get(last)!.timelineMark!;
    const scene=buildScene({...board,objects:{map},order:[map.id]});
    const mark={...base,[along]:shift+firstMark},empty={...base,[along]:shift+firstMark+5*(lastMark-firstMark)/19};
    assert.deepEqual(pick(scene,mark),{kind:"edit",...ref(first)});
    assert.deepEqual(pick(scene,empty),{kind:"add",...ref(rootId),date:"2026-06-06"});
    assert.equal(hitTest(scene,empty,2),undefined);
    const tick=scene[0].items.find(item=>item.kind==="nodeLabel"&&item.text==="2026-06-22");
    assert(tick?.kind==="nodeLabel");
    const tickCenter=center(tick.box);
    assert.deepEqual(hitTimeline(scene,tickCenter,Math.abs(lastMark-firstMark)/8,hitDetail(scene,tickCenter,0)),
      {kind:"add",...ref(rootId),date:"2026-06-22"});
    const date=scene[0].items.findLast(item=>item.kind==="nodeLabel"&&item.text==="2026-06-20");
    assert(date?.kind==="nodeLabel");
    assert.deepEqual(pick(scene,center(date.box)),{kind:"edit",...ref(last)});
    const covering={...shape,at:{x:empty.x-20,y:empty.y-20},width:40,height:40,rotation:0};
    const covered=buildScene({...board,objects:{map,[shape.id]:covering},order:[map.id,shape.id]});
    assert.equal(pick(covered,empty),undefined);
  }

  const map:MindMap={...source,layout:"timeline",branchColors:undefined,topics:{root:topic("root")}};
  const blank=buildScene({...board,objects:{map},order:[map.id]});
  const [start,end]=incoming(blank[0])[0].points;
  assert.deepEqual(pick(blank,{x:(start.x+end.x)/2,y:start.y}),{kind:"add",...ref("root"),date:undefined});

  const sameDay=withTopicDate(withTopicDate({...source,layout:"timeline"},"a","2026-06-01")!,"b","2026-06-01")!;
  const shared=buildScene({...board,objects:{map:sameDay},order:[sameDay.id]});
  const position={x:sameDay.origin.x+layoutIndex(layoutMap(sameDay)).get("a")!.timelineMark!,y:sameDay.origin.y};
  assert.deepEqual(pick(shared,position,"a"),{kind:"edit",...ref("a")});
  assert.deepEqual(pick(shared,position,"b"),{kind:"edit",...ref("b")});
});

test("timeline drafts save a topic and any valid date in one edit and reject stale or invalid drafts",()=>{
  const map:MindMap={...source,layout:"timeline"},{editor}=setup({...board,objects:{...board.objects,map}}),before=editor.doc;
  const draft=topicDraft(editor,ref("root"),"child","inspection")!;
  assert(!finishTimelineDraft(editor,draft,undefined,"竣工"));
  assert(!finishTimelineDraft(editor,draft,"1900-02-29","竣工"));
  assert.strictEqual(editor.doc,before);
  assert(finishTimelineDraft(editor,draft,"0001-01-01","竣工"));
  const created=getMap(editor,map.id)!;
  assert.equal(created.topics.inspection.date,"0001-01-01");
  assert.equal(created.topics.inspection.text,"竣工");
  assert.equal(created.topics.root.childIds.at(-1),"inspection");
  assert.strictEqual(editor.doc.objects.wire,before.objects.wire);
  assert(!finishTimelineDraft(editor,draft,"9999-12-31","旧草稿"));
  const edit=topicDraft(editor,ref("inspection"))!;
  assert(finishTimelineDraft(editor,edit,"0001-01-01","忽略"));
  assert.equal(editor.history.past.length,1);
  editor.undo();assert.strictEqual(editor.doc,before);
  editor.redo();assert.strictEqual(getMap(editor,map.id),created);
  assert(finishTimelineDraft(editor,topicDraft(editor,ref("inspection"))!,"9999-12-31",""));
  for(const encoding of ["legacy","editable"] as const){
    const reopened=decodeProject(encodeProject(editor.doc,new AssetVault(),undefined,encoding));
    assert.equal((reopened.document.objects[map.id] as MindMap).topics.inspection.date,"9999-12-31");
  }
  assert(finishTimelineDraft(editor,topicDraft(editor,ref("inspection"))!,undefined,""));
  assert.equal(getMap(editor,map.id)?.topics.inspection.date,undefined);
});

test("dated vertical and single-sided timelines keep chronological navigation and calendar labels",()=>{
  const map=withTopicDate(withTopicDate({...source,layout:"timeline"},"c","2026-06-22")!,"b","2026-06-01")!;
  const vertical=withMindStructureOption(map,"timelineFlow","vertical")!;
  assert(center(topicBox(vertical,"b")!.box).y<center(topicBox(vertical,"c")!.box).y);
  const horizontal=withMindStructureOption(map,"timelineFlow","horizontal")!;
  const main=layoutMap(horizontal).filter(topic=>topic.depth===1);
  assert(main.every(topic=>topic.box.at.y+topic.box.height<0));
  const {mind}=setup({...board,objects:{...board.objects,map:vertical}});
  assert(mind.focus(map.id,"root"));assert(mind.navigate("arrowdown"));assert.equal(mind.selected?.topicId,"b");
  const group=buildScene({...board,order:[map.id],objects:{map:vertical}})[0];
  const [axis]=incoming(group);
  assert(axis.points[0].x===axis.points[1].x&&axis.points[0].y<axis.points[1].y);
  assert(group.items.some(item=>item.kind==="nodeLabel"&&item.text==="未排期"));
});

test("timeline ranges are inclusive, typed, independently clearable and validated on both save paths",()=>{
  const initial:MindMap={...source,layout:"timeline"};
  const {editor}=setup({...board,objects:{...board.objects,map:initial}});
  const draft=topicDraft(editor,ref("root"),"child","phase")!;
  assert(!finishTimelineDraft(editor,draft,"2028-03-01","搭建","2028-02-29"));
  assert(!finishTimelineDraft(editor,draft,"2028-02-28","搭建","2028-02-30"));
  assert.equal(editor.history.past.length,0);
  assert(finishTimelineDraft(editor,draft,"2028-02-28","搭建","2028-03-01"));
  const after=getMap(editor,"map")!,phase=after.topics.phase;
  assert.equal(durationDays(phase),3);
  assert.equal(durationDays({date:"2028-02-29",endDate:"2028-02-29"}),1);
  assert.equal(editor.history.past.length,1);
  for(const encoding of ["legacy","editable"] as const){
    const file=encodeProject(editor.doc,new AssetVault(),undefined,encoding);
    assert.deepEqual(decodeProject(file).document.objects.map,after);
    assert.throws(()=>decodeProject(file.replace("2028-03-01","2028-02-27")));
    if(encoding==="legacy"){
      const data=JSON.parse(file);
      assert.equal(data.topicEndDates.map.phase,phase.endDate);
      assert(!("endDate" in data.document.objects.map.topics.phase));
      delete data.topicDates;
      assert.throws(()=>decodeProject(JSON.stringify(data)),/结束日期无效/);
    }
  }
  assert.strictEqual(withTopicDate(after,"phase",phase.date,phase.endDate),after);
  assert(!withTopicDate(after,"phase",undefined,phase.endDate));
  const point=withTopicDate(after,"phase",phase.date)!;
  assert.equal(point.topics.phase.endDate,undefined);
  const cleared=withTopicDate(after,"phase",undefined)!;
  assert(!("date" in cleared.topics.phase||"endDate" in cleared.topics.phase));
  editor.undo();assert(!getMap(editor,"map")!.topics.phase);
  editor.redo();assert.strictEqual(getMap(editor,"map"),after);
});

test("different timeline directions pack simultaneous cards and route overlapping task bars to separate clickable tracks",()=>{
  for(const timelineFlow of ["off-axis","vertical","horizontal"] as const){
    const map=withSchedule({...source,layout:"timeline",structureOptions:{timelineFlow}},new Map([
      ["root",{date:"2026-12-29",endDate:"2027-02-08"}],["a",{date:"2027-01-04",endDate:"2027-01-14"}],
      ["b",{date:"2027-01-04",endDate:"2027-01-09"}],["c",{date:"2027-01-24",endDate:"2027-01-29"}],
      ["a1",{date:"2027-01-04",endDate:"2027-01-04"}],["a2",{date:"2027-01-04"}],
      ["hidden",{date:"2000-01-01",endDate:"9999-12-31"}],
    ]))!;
    const rows=layoutMap(map),axis=rows[0].timelineAxis!,index=layoutIndex(rows),along=timelineFlow==="vertical"?"y":"x";
    assert.equal(axis.ranges.length,5);
    assert.equal(new Set(axis.ranges.map(bar=>bar.lane)).size,4);
    const scene=buildScene({...board,objects:{map},order:["map"]});
    assert.equal(scene[0].picks.length,rows.length);
    assert(scene[0].items.some(i=>i.kind==="nodeLabel"&&i.text===timelineCaption(map.topics.root)&&i.text.includes("2027-02-08")));
    const bars=scene[0].items.filter(i=>i.kind==="box"&&i.decoration&&i.strokeWidth===0);
    for(const [i,range] of axis.ranges.entries()){
      const bar=bars[i];assert(bar.kind==="box");
      assert.equal(range.start,index.get(range.topicId)!.timelineMark);
      const p=center(bar.box);
      assert(Math.abs(p[along]-map.origin[along]-(range.start+range.end)/2)<1e-6);
      assert.deepEqual(hitTimeline(scene,p,2,hitDetail(scene,p)),{kind:"edit",...ref(range.topicId)});
      assert.equal(hitTest(scene,p,1),undefined);
      for(const other of axis.ranges.slice(i+1))if(range.lane===other.lane)assert(range.end<other.start);
    }
    for(const [i,{box:a}] of rows.entries())for(const {box:b} of rows.slice(i+1))
      assert(a.at.x+a.width<=b.at.x||b.at.x+b.width<=a.at.x||a.at.y+a.height<=b.at.y||b.at.y+b.height<=a.at.y);
  }
});

test("timeline bar drags use the painted horizontal or vertical ruler and commit only once",()=>{
  for(const embedded of [false,true])for(const vertical of [false,true]){
    const rootId=embedded?"a":"root",id=embedded?"a1":"a",last=embedded?"a2":"b",flow=vertical?"vertical":"off-axis";
    const base=embedded?withBranchOption(withBranchLayout(source,rootId,"timeline")!,rootId,"timelineFlow",flow)!:
      withMindStructureOption({...source,layout:"timeline"},"timelineFlow",flow)!;
    const map=withSchedule(base,new Map([[id,{date:"2028-02-26",endDate:"2028-03-03"}],[last,{date:"2028-03-14"}]]))!;
    const {editor,mind,projection}=setup({...board,objects:{map},order:["map"]}),before=editor.doc;
    const scene=projection.all(),bar=scene[0].items.find(i=>i.kind==="box"&&i.decoration&&i.strokeWidth===0);
    assert(bar?.kind==="box");
    const along=vertical?"y":"x",mid=center(bar.box),pick=pickTimeline(scene,mid,5,hitDetail(scene,mid));
    assert(pick?.grip?.bar);assert.equal(pick.grip.mode,"move");assert.equal(pick.target.topicId,id);
    const grip=pick.grip,{axis}=grip,day=(axis.end-axis.start)/(axis.lastDay-axis.firstDay);
    const at=(days:number)=>({...mid,[along]:mid[along]+days*day});
    for(const [offset,mode] of [[-3,"start"],[3,"end"]] as const){
      const p=at(offset),edge=pickTimeline(scene,p,5,hitDetail(scene,p));
      assert.equal(edge?.grip?.mode,mode);
    }
    const press=()=>mind.downTimeline(10,"mouse",mid,ref(id),grip,undefined,()=>assert.fail("unexpected click"));
    assert(press());assert(mind.move(10,at(3)));
    assert.equal(mind.pointer!.timeline!.preview.date,"2028-02-29");
    assert.equal(mind.pointer!.timeline!.preview.endDate,"2028-03-06");
    assert.strictEqual(editor.doc,before);mind.cancelPointer();assert(!mind.up(10,at(3)));
    assert(press());mind.move(10,at(-3));mind.up(10,mid);
    assert.strictEqual(editor.doc,before);assert.equal(editor.history.past.length,0);
    assert(press());mind.move(10,at(2));mind.up(10,at(3));
    assert.equal(getMap(editor,"map")!.topics[id].date,"2028-02-29");
    assert.equal(mind.selected?.topicId,id);assert.equal(editor.history.past.length,1);
    editor.undo();assert.strictEqual(editor.doc,before);
    assert(press());assert(foldTopic(editor,ref("a")));const latest=editor.doc;
    mind.up(10,at(1));assert.strictEqual(editor.doc,latest);
  }
});

test("equal date grips snap to calendar days, preserve duration and constrain reversed or out-of-range drags",()=>{
  const map=withSchedule({...source,layout:"timeline",structureOptions:{timelineScale:"equal"}},new Map([
    ["a",{date:"2028-02-28",endDate:"2028-03-01"}],["b",{date:"2029-03-01"}],["c",{date:"2028-02-28"}],
  ]))!;
  const axis=layoutMap(map)[0].timelineAxis!,p={x:axis.start,y:0},step=(axis.end-axis.start)/2;
  for(const date of ["2028-02-27","2028-02-29","2028-06-01","2030-03-01"]){
    const day=calendarDay(date)!;
    assert.equal(timelineDayAt(axis,timelineCoordinate(axis,day)),day);
  }
  const grip={axis,along:"x" as const,offset:0,cross:0};
  const preview=(mode:"start"|"end"|"move"|"create",distance:number)=>
    previewTimelineDrag(beginTimelineDrag({...grip,mode},map.topics.a,p,"2028-03-01")!,distance);
  assert.equal(preview("move",step/2).date,"2028-02-29");assert.equal(preview("move",step/2).days,3);
  assert.equal(preview("end",-step*2).days,1);assert.equal(preview("start",2*step).days,1);
  assert.equal(preview("move",1e12).endDate,"9999-12-31");assert.equal(preview("move",-1e12).date,"0001-01-01");
  assert.equal(preview("create",-step).date,"2028-02-28");assert.equal(preview("create",-step).endDate,"2028-03-01");
  const scene=buildScene({...board,objects:{map},order:["map"]}),at={x:map.origin.x+axis.start,y:map.origin.y};
  assert.equal(pickTimeline(scene,at,5,undefined)?.grip,undefined);
  assert.equal(pickTimeline(scene,at,5,undefined,ref("c"))?.grip?.mode,"move");
});

test("calendar cadence stays bounded across millennia, equal spacing maps each segment back to real days",()=>{
  const map=withSchedule({...source,layout:"timeline"},new Map([
    ["a",{date:"0001-01-01",endDate:"0001-01-11"}],["b",{date:"0001-01-12"}],["c",{date:"9999-12-31"}],
  ]))!;
  for(const timelineTicks of ["auto","day","week","month","quarter","year"] as const){
    const axis=layoutMap({...map,structureOptions:{timelineTicks}})[0].timelineAxis!;
    assert(axis.ticks.length>0&&axis.ticks.length<20);
    assert.equal(timelineDateAt(axis,axis.start),"0001-01-01");
    assert.equal(timelineDateAt(axis,axis.end),"9999-12-31");
    for(const [i,t] of axis.ticks.entries())if(i)assert(t.x-axis.ticks[i-1].x>=86*map.scale!);
  }
  const equal=withMindStructureOption(map,"timelineScale","equal")!,rows=layoutMap(equal),axis=rows[0].timelineAxis!;
  const [a,b,c,d]=axis.ticks;
  assert.deepEqual(axis.ticks.map(t=>t.label),["0001-01-01","0001-01-11","0001-01-12","9999-12-31"]);
  assert(Math.abs(b.x-a.x-(d.x-c.x))<1e-8);
  assert.equal(timelineDateAt(axis,(a.x+b.x)/2),"0001-01-06");
  for(const t of axis.ticks)assert.equal(timelineDateAt(axis,t.x),t.label);
  assert.strictEqual(equal.topics,map.topics);
  assert(!withMindStructureOption(map,"timelineTicks","decade"));
});

test("scheduling respects nested layouts and folds, shifts across leap day, imports a spreadsheet and undoes as one edit",()=>{
  const map=withBranchLayout(withTopicDate({...source,layout:"timeline"},"a","2028-02-28","2028-03-01")!,"c","grid")!;
  const rows=scheduleRows(map,"root"),ids=new Set(["a","b","hidden"]);
  assert.deepEqual(rows.map(row=>row.topic.id),["a","a1","detail","a2","b","hidden","c"]);
  const draft=reschedule(rows,new Map(),ids,{kind:"shift",days:1})!;
  const stats=scheduleOverview(rows,draft,"2028-03-03");
  assert.equal(stats.count,1);assert.equal(stats.overdue,1);assert.equal(stats.inherited.size,3);
  assert.equal(stats.inherited.get("detail"),"2028-02-29");
  assert.deepEqual([...draft],[["a",{date:"2028-02-29",endDate:"2028-03-02"}]]);
  const plan=reschedule(rows,draft,ids,{kind:"sequence",start:"2028-02-28",days:1})!;
  assert.equal(plan.get("b")?.date,"2028-02-29");
  assert.equal(plan.get("hidden")?.date,"2028-03-01");
  assert.equal(plan.get("a")?.endDate,"2028-03-01");
  assert(!reschedule(rows,draft,ids,{kind:"sequence",start:"9999-12-31",days:1}));
  assert(!reschedule(rows,draft,ids,{kind:"shift",days:-10000000}));
  assert.deepEqual(reschedule(rows,plan,ids,{kind:"clear"})?.get("a"),{});
  assert.equal(scheduleStatus(map.topics.a,false,"2028-03-01"),"进行中");
  assert.equal(scheduleStatus(map.topics.a,false,"2028-03-02"),"已逾期");
  assert.equal(scheduleStatus(map.topics.a,true,"2028-03-02"),"已完成");
  const {editor}=setup({...board,objects:{...board.objects,map}}),before=editor.doc,base=topicDraft(editor,ref("root"))!;
  assert(finishSchedule(editor,base,new Map(),[]));assert.equal(editor.history.past.length,0);
  const additions=parseSchedule("2028-03-08 发布 1.0\n2028-03-02\t2028-03-05\t系统 验收\r\n2028-03-09\t\t复盘");
  assert.equal(additions.length,3);
  assert.throws(()=>parseSchedule("2028-03-01 评审\n2028-03-06 2028-03-01 回访"),/第 2 行/);
  assert(!finishSchedule(editor,base,new Map([["c1",{}]]),additions));
  assert(!finishSchedule(editor,base,plan,[{text:"无效",date:"2027-02-29"}]));
  assert.strictEqual(editor.doc,before);
  assert(finishSchedule(editor,base,plan,additions));
  const after=getMap(editor,"map")!,added=after.topics.root.childIds.slice(-3).map(id=>after.topics[id]);
  assert.equal(added[1].text,"系统 验收");assert.equal(added[1].endDate,"2028-03-05");
  assert.equal(after.topics.hidden.date,"2028-03-01");assert(after.topics.b.collapsed);
  assert.strictEqual(editor.doc.objects.wire,before.objects.wire);
  assert(!finishSchedule(editor,base,plan,additions));
  editor.undo();assert.strictEqual(editor.doc,before);editor.redo();assert.strictEqual(getMap(editor,"map"),after);
});

test("chain schedules honor inclusive durations, calendar gaps, weekends, fixed durations and calendar bounds",()=>{
  const map=withTopicDate({...source,layout:"timeline"},"a","2027-03-02","2027-03-05")!;
  const rows=scheduleRows(map,"root"),ids=new Set(["hidden","b","a"]),empty=new Map();
  const chain={kind:"chain",start:"2027-03-02",days:0,weekdayStart:true} as const;
  const plan=reschedule(rows,empty,ids,chain)!;
  assert.equal(plan.get("a")!.endDate,"2027-03-05");
  assert.equal(plan.get("b")!.date,"2027-03-08");
  assert.equal(plan.get("hidden")!.date,"2027-03-09");
  assert.equal(reschedule(rows,empty,ids,{...chain,weekdayStart:false})!.get("b")!.date,"2027-03-06");
  const gap=reschedule(rows,empty,ids,{...chain,start:"2027-03-06",days:2})!;
  assert.equal(gap.get("a")!.date,"2027-03-08");assert.equal(gap.get("a")!.endDate,"2027-03-11");
  assert.equal(gap.get("b")!.date,"2027-03-15");
  const fixed=reschedule(rows,plan,ids,{kind:"duration",days:2})!;
  assert.equal(fixed.get("b")!.endDate,"2027-03-09");
  assert.equal(reschedule(rows,empty,ids,{kind:"duration",days:2})!.size,1);
  assert.deepEqual(reschedule(rows,fixed,ids,{kind:"milestone"})!.get("a"),{date:"2027-03-02"});
  assert(!reschedule(rows,plan,ids,{kind:"duration",days:0}));
  assert(!reschedule(rows,plan,ids,{...chain,days:-1}));
  assert(!reschedule(rows,plan,ids,{...chain,start:"9999-12-28"}));
  assert(!reschedule(rows,plan,ids,{...chain,start:"2027-02-29"}));
  assert.equal(plan.get("a")!.endDate,"2027-03-05");assert.equal(empty.size,0);
});

const matrixMap:MindMap={...source,layout:"matrix",topics:{...source.topics,
  a:{...source.topics.a,childIds:["a1","a2","a3"]},a1:{...source.topics.a1,text:"成本"},
  a2:{...source.topics.a2,text:"交付"},a3:topic("a3",[],{text:"成本"}),
  c:{...source.topics.c,childIds:["c1","c2","c3","c4"]},c1:{...source.topics.c1,text:"交付"},
  c2:{...source.topics.c2,text:" 成本 "},c3:topic("c3",[],{text:"成本"}),c4:topic("c4",[],{text:"维护"}),
}};
const matrixBoard:BoardDocument={...board,objects:{...board.objects,map:matrixMap}};

test("matrix aligns matching dimensions across columns while preserving duplicate and deeply nested topics",()=>{
  const layout=layoutMap(matrixMap),index=layoutIndex(layout);
  const {columns,rows,labels}=index.get("root")!.matrixLayout!;
  assert.deepEqual(labels.map(label=>label.lines.join("\n")),["成本","交付","成本","第 4 行"]);
  const addresses={root:[0,0],a:[1,0],b:[2,0],c:[3,0],a1:[1,1],detail:[1,1],a2:[1,2],a3:[1,3],
    c1:[3,2],c2:[3,1],c3:[3,3],c4:[3,4]};
  for(const [id,[column,row]] of Object.entries(addresses)){
    const pose=index.get(id)!;
    assert.deepEqual(pose.matrixAddress,{column,row});
    const {at,width,height}=pose.box;
    assert(at.x>columns[column]&&at.x+width<columns[column+1]);
    assert(at.y>rows[row]&&at.y+height<rows[row+1]);
  }
  assert.equal(index.get("hidden"),undefined);
  assert.deepEqual(center(index.get("root")!.box),{x:0,y:0});
  assert(index.get("detail")!.box.at.x>index.get("a1")!.box.at.x);
  const group=buildScene(matrixBoard).find(g=>g.id===source.id)!;
  assert.equal(group.topicCount,Object.keys(addresses).length);
  const paths=incoming(group),frame=paths[0];
  assert.deepEqual(frame.points[0],frame.points.at(-1));
  assert.equal(paths.length,1+(columns.length-2)+(rows.length-2)+1);
  const captions=group.items.filter(item=>item.kind==="nodeLabel"&&item.topicId===undefined);
  assert.deepEqual(captions.map(item=>item.text),["成本","交付","成本","第 4 行"]);
  for(const {box} of captions)assert.equal(hitDetail([group],center(box)),undefined);
  assert.equal(hitDetail([group],center(topicBox(matrixMap,"detail")!.box))?.topicId,"detail");
});

test("matrix data compacts by column order and edits any cell without moving other values",()=>{
  const map={...source,layout:"matrix"} as const,rows=layoutMap(map),grid=rows[0].matrixLayout!;
  assert.deepEqual(grid.labels.map(label=>label.title),["第 1 行","第 2 行"]);
  assert.equal(layoutIndex(rows).get("a1")!.matrixAddress!.row,layoutIndex(rows).get("c1")!.matrixAddress!.row);
  const doc:BoardDocument={...board,objects:{map},order:[map.id]},scene=buildScene(doc);
  const point={x:map.origin.x+(grid.columns[2]+grid.columns[3])/2,y:map.origin.y+(grid.rows[2]+grid.rows[3])/2};
  const blank=hitMatrix(scene,point,hitDetail(scene,point,0));
  assert.deepEqual(blank,{kind:"cell",mapId:map.id,rootId:"root",columnId:"b",rowSlot:1});
  assert(blank?.kind==="cell");

  const {editor}=setup(doc),before=editor.doc;
  const typed=topicDraft(editor,ref("a1"))!;
  assert(finishTopicDraft(editor,typed,source.topics.c2.text));
  assert.equal(layoutIndex(layoutMap(getMap(editor,map.id)!)).get("a1")!.matrixAddress!.row,1);
  editor.undo();assert.strictEqual(editor.doc,before);
  const draft=matrixCellDraft(editor,blank,"matrix-edit")!;
  assert.equal(draft.map.topics[draft.topicId].text,"");
  assert(!finishTopicDraft(editor,draft," "));
  assert.strictEqual(editor.doc,before);
  assert(finishTopicDraft(editor,draft,"检查完成"));
  const edited=getMap(editor,map.id)!;
  assert.equal(edited.topics["matrix-edit"].text,"检查完成");
  assert.equal(edited.topics.b.collapsed,false);
  assert.equal(edited.topics.hidden.text,source.topics.hidden.text);
  assert.equal(layoutIndex(layoutMap(edited)).get("matrix-edit")!.matrixAddress!.row,2);

  const renamed=renameMatrixRowAt(edited,"root",blank.rowSlot,"执行记录");
  assert(commitMindTableChange(editor,renamed,"修改矩阵行标题"));
  assert.equal(layoutMap(renamed)[0].matrixLayout!.labels[1].title,"执行记录");
  assert.equal(renamed.topics["matrix-edit"].text,"检查完成");
  for(const encoding of ["legacy","editable"] as const){
    const file=encodeProject(editor.doc,new AssetVault(),undefined,encoding);
    assert.deepEqual(decodeProject(file).document.objects.map,renamed);
  }
  editor.undo();assert.strictEqual(getMap(editor,map.id),edited);
  editor.undo();assert.strictEqual(editor.doc,before);
});

test("matrix gap picks work in embedded scopes and respect objects in front",()=>{
  const map=withBranchLayout({...source,layout:"logic"},"a","matrix")!,rows=layoutMap(map);
  const scope=layoutGroups(map,rows).find(({view})=>view.rootId==="a")!,grid=scope.rows[0].matrixLayout!;
  const here={x:map.origin.x+scope.offset.x+(grid.columns[2]+grid.columns[3])/2,
    y:map.origin.y+scope.offset.y+(grid.rows[1]+grid.rows[2])/2};
  const doc:BoardDocument={...board,objects:{map},order:[map.id]},scene=buildScene(doc);
  assert.deepEqual(hitMatrix(scene,here,hitDetail(scene,here,0)),{kind:"cell",mapId:map.id,rootId:"a",columnId:"a2",rowSlot:0});
  const covering={...shape,at:{x:here.x-20,y:here.y-20},width:40,height:40,rotation:0};
  const covered=buildScene({...doc,objects:{map,[shape.id]:covering},order:[map.id,shape.id]});
  assert.equal(hitMatrix(covered,here,hitDetail(covered,here,0)),undefined);
});

test("matrix arrows cross blank columns and body drag reorders a cell's topic in the native tree",()=>{
  const {editor,mind}=setup(matrixBoard);
  assert(mind.focus(source.id));
  for(const [key,id] of [["arrowright","a"],["arrowdown","a1"],["arrowright","c2"],["arrowdown","c1"],
    ["arrowdown","c3"],["arrowleft","a3"]]){
    assert(mind.navigate(key));assert.deepEqual(mind.selected,ref(id));
  }
  const before=editor.doc,target=topicBox(matrixMap,"a1")!.box;
  const destination={x:center(target).x,y:target.at.y+1};
  assert(mind.down(1,"mouse",center(topicBox(matrixMap,"a3")!.box)));
  assert(mind.move(1,destination));
  assert.equal(mind.decor().drop?.axis,"y");
  assert.deepEqual(mind.decor().drop?.drop,{target:"a1",place:"before"});
  assert(mind.up(1,destination));
  assert.deepEqual(getMap(editor,source.id)?.topics.a.childIds,["a3","a1","a2"]);
  editor.undo();assert.strictEqual(editor.doc,before);
});

test("structured layouts navigate, edit, fold and keep root branch preferences on reorder",()=>{
  for(const layout of STRUCTURED_MIND_LAYOUTS){
    const {editor,mind}=setup();
    const fishbone=layout==="fishbone",vertical=layout==="org"||layout==="grid"||layout==="timeline";
    const matrix=layout==="matrix",reading=layout==="tree"||layout==="tree-table"||layout==="timeline"||matrix;
    assert(setMindStyle(editor,source.id,layout,source.theme));
    assert(mind.focus(source.id,"a"));
    assert(mind.navigate(fishbone?"arrowleft":vertical||matrix?"arrowdown":"arrowright"));
    assert.deepEqual(mind.selected,ref("a1"));
    assert(mind.navigate(vertical?"arrowright":"arrowdown"));
    assert.deepEqual(mind.selected,ref(reading?"detail":"a2"));
    assert(mind.navigate(vertical?"arrowleft":"arrowup"));
    assert.deepEqual(mind.selected,ref("a1"));
    assert(mind.navigate(fishbone?"arrowright":vertical||matrix?"arrowup":"arrowleft"));
    assert.deepEqual(mind.selected,ref("a"));
    const draft=topicDraft(editor,ref("a1"))!;
    assert(finishTopicDraft(editor,draft,"已更新的主题"));
    assert.equal(getMap(editor,source.id)?.topics.a1.text,"已更新的主题");
    assert(mind.focus(source.id,"detail"));
    assert(foldTopic(editor,ref("a")));
    assert.deepEqual(mind.selected,ref("a"));
    assert.equal(topicBox(getMap(editor,source.id)!,"detail"),undefined);
    editor.undo();
    const map=getMap(editor,source.id)!;
    const reordered=planTopicMove(map,"c",{target:"a",place:"before"})!;
    assert.equal(reordered.layout,layout);
    assert.deepEqual(reordered.topics.root.childIds,["c","a","b"]);
    assert.deepEqual(reordered.branchColors,[2,3,1]);
    for(const id of ["a","b","c"])assert.equal(topSide(reordered,id),topSide(source,id));
  }
});

test("dragging at a near edge reorders sibling topics along the displayed layout axis",()=>{
  for(const layout of STRUCTURED_MIND_LAYOUTS){
    const {editor,mind}=setup();
    assert(setMindStyle(editor,source.id,layout,source.theme));
    const map=getMap(editor,source.id)!,before=editor.doc,target=topicBox(map,"a")!.box;
    const axis=layout==="org"||layout==="grid"||layout==="timeline"||layout==="matrix"?"x":"y";
    const point={...center(target),[axis]:target.at[axis]+2};
    assert(mind.down(1,"mouse",center(topicBox(map,"c")!.box)));
    assert(mind.move(1,point));
    assert.equal(mind.decor().drop?.axis,axis);
    assert.deepEqual(mind.decor().drop?.drop,{target:"a",place:"before"});
    assert(mind.up(1,point));
    assert.deepEqual(getMap(editor,source.id)?.topics.root.childIds,["c","a","b"]);
    assert.deepEqual(mind.selected,ref("c"));
    editor.undo();assert.strictEqual(editor.doc,before);
  }
});

test("legacy layout metadata rejects missing maps, invalid names and conflicting geometry",()=>{
  const legacy=JSON.parse(encodeProject(board,new AssetVault()));
  assert.throws(()=>decodeProject(JSON.stringify({...legacy,mindLayouts:{[source.id]:"tree"}})),/脑图布局/);
  for(const mindLayouts of [{missing:"tree"},{[shape.id]:"logic"},{[source.id]:"fake"},["tree"]])
    assert.throws(()=>decodeProject(JSON.stringify({...legacy,mindLayouts})),/脑图布局/);
});
