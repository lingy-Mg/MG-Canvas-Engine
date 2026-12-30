import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {assertDocument,MAX_GROUP_DEPTH,resolveEndpoint} from "../core/document.ts";
import type {BoardDocument,Id} from "../core/document.ts";
import {flowGroupOf,groupUnit,selectionGroupOf} from "../core/flow-groups.ts";
import {dispatch,validatedGeometry} from "../core/history.ts";
import {captureClipboard,decodeClipboard,duplicateClipboardSelection,encodeClipboard,prepareClipboardCut} from "../features/clipboard.ts";
import {applyRevision,revisionBetween} from "../core/revision.ts";
import {readBoardContext} from "../features/board-context.ts";
import {canArrange} from "../features/arrange.ts";
import {localToWorld,gridPoint,worldToScreen} from "../core/geometry.ts";
import {center,similarity} from "../core/similarity.ts";
import {cornerPoint,rotationHandle} from "../session/resize.ts";
import {hitDetail} from "../scene/board.ts";
import {topicBox} from "../features/mindmap-layout.ts";
import {cellAt,createTable} from "../features/table.ts";
import {deleteBoardSelection} from "../features/flow.ts";
import {AssetVault} from "../features/image-assets.ts";
import {createSection} from "../features/sections.ts";
import {convertMarkdownToMindMap,convertMindMapToMarkdown} from "../features/mindmap-conversion.ts";
import {MindMapInput} from "../features/mindmap-input.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {encodeProjectArchive,readProjectInput} from "../platform/project-archive.ts";
import {SceneProjection} from "../scene/projector.ts";
import {EditorSession} from "../session/editor.ts";
import {largeBoard} from "./fixtures/large-board.ts";
import {mixed} from "./fixtures/mixed.ts";

const p=(x:number,y:number)=>({x,y}),camera={offset:p(0,0),zoom:1};
const session=(doc:BoardDocument=mixed)=>new EditorSession(doc,camera);
const group=(e:EditorSession,...ids:Id[])=>{
  e.selectObjects(ids);assert(e.canGroup);assert(e.groupSelection());assert(e.selectedGroup);return e.selectedGroup;
};
const map="map-a",a="shape-start",b="shape-choice",note="note",line="free-line",edge="link-main";
const fixture=decodeProject(readFileSync(new URL("../docs/fixtures/M5S-Cubic-Paths.mgcanvas",import.meta.url),"utf8"));

test("nested group selection follows the active level, including a link between subgroups",()=>{
  const e=session(),first=group(e,a,note),second=group(e,b,map),top=group(e,a,b);
  assert.deepEqual(e.doc.flowGroups!.members[top],[first,second]);
  assert.equal(flowGroupOf(e.doc,edge),top);
  assert.equal(selectionGroupOf(e.doc,a),top);
  assert.equal(selectionGroupOf(e.doc,a,top),first);
  assert.deepEqual(e.selectedIds,[a,b,edge,map,note]);
  assert(!canArrange(e,"left"));assert(!e.groupSelection());
  e.select(note,true);assert.equal(e.selectedIds.length,0);
  e.select(edge);assert.equal(e.selectedGroup,top);
  assert(e.enterGroup(note));assert.equal(e.selectedGroup,first);assert.equal(e.editingGroup,top);
  assert(e.enterGroup(note));assert.deepEqual(e.selectedIds,[note]);assert.equal(e.editingGroup,first);
  e.select(map);assert.equal(e.editingGroup,first);assert.deepEqual(e.selectedIds,[note]);
  assert(!e.enterGroup(map));assert(!e.selectDirect(map));assert.deepEqual(e.groupPath,[top,first]);
  assert(e.leaveGroup());assert.equal(e.selectedGroup,first);
  e.select(map);assert.equal(e.editingGroup,top);assert.equal(e.selectedGroup,second);
  assert(e.leaveGroup());assert.equal(e.selectedGroup,top);assert.equal(e.editingGroup,undefined);
  assert(e.ungroupSelection());assert(!flowGroupOf(e.doc,edge));
  assert.deepEqual(e.doc.flowGroups!.members,{[first]:[a,note],[second]:[b,map]});
  e.selectObjects([a,b]);assert(e.ungroupSelection());assert(!e.doc.flowGroups);
  e.undo();assert.equal(e.selectedGroup,undefined);e.undo();assert.equal(e.selectedGroup,top);
});

test("isolated selection, marquee and history stay inside the current group",()=>{
  const e=session(),child=group(e,a,note),outer=group(e,a,line,map);
  assert(e.setBoardLocks([b],true));assert(e.setLayerVisibility([b],false));
  const base=e.doc,history=e.history;
  assert(e.enterGroup(a));assert.equal(e.selectedGroup,child);assert.equal(e.camera,camera);
  e.select();assert.deepEqual(e.selectedIds,[]);assert.equal(e.editingGroup,outer);
  assert(!e.canUndo);assert(!e.unlockAll());assert(!e.showAllLayers());assert(e.isHidden(b));assert(e.isLocked(b));
  assert(!e.setBoardLocks([line,b],true));assert(!e.setLayerVisibility([line,b],false));
  assert(!e.isLocked(line));assert(!e.isHidden(line));
  e.selectAll();assert.deepEqual(new Set(e.selectedIds),new Set(groupUnit(base,outer)));
  assert(e.enterGroup(note));assert.equal(e.editingGroup,child);
  e.selectObjects([b,line,note]);assert.deepEqual(e.selectedIds,[note]);
  e.toggleTopic(map,"child-a");assert(!e.selectedTopics.size);
  const hit=(_rect:unknown,topics:Map<string,Set<string>>)=>{topics.set(map,new Set(["child-a"]));return [a,note,map,line,b];};
  e.down(1,"mouse",p(0,0),undefined,false);e.move(1,p(80,80));
  assert.equal(e.marqueeSelection(hit)?.topics.size,0);
  e.up(1,p(80,80),hit);assert.deepEqual(e.selectedIds,[a,note]);
  e.select(note,true);assert.deepEqual(e.selectedIds,[a]);
  const outsider=base.objects[line],inside=base.objects[a];
  assert(inside.kind==="shape"&&outsider.kind==="connector");
  const mixedEdit={label:"mixed",patches:[{op:"putObject",value:{...inside,label:"changed"}},
    {op:"putObject",value:{...outsider,label:"changed"}}]} as const;
  assert(!e.permitsEdit(mixedEdit));assert(!e.commitEdit(mixedEdit,e.generation));
  assert.equal(e.commitBatchEdit(mixedEdit,e.generation,()=>assert.fail()),"conflict");
  assert.equal(e.history,history);
  assert(e.moveSelection(p(12,8)));const moved=e.doc;
  assert.equal(moved.objects[line],outsider);assert.equal(moved.flowGroups,base.flowGroups);
  e.undo();assert.equal(e.doc,base);assert.equal(e.editingGroup,child);
  e.redo();assert.deepEqual(e.doc,moved);assert.deepEqual(e.selectedIds,[a]);
  assert(!e.leaveGroup("bad"));assert(e.leaveGroup(null));assert.equal(e.selectedGroup,outer);
  assert.equal(e.camera,camera);assert.equal(e.history.past.length,history.past.length+1);
  assert(e.enterGroup(note));e.open(base,true);assert.equal(e.editingGroup,undefined);
});

test("direct member dragging survives replay without changing future group selection",()=>{
  const e=session(),child=group(e,a,note),outer=group(e,a,line);
  const base=e.doc;assert(e.selectDirect(a));assert.equal(e.editingGroup,undefined);
  assert(!e.selectedGroup);assert(!e.groupAt(a));assert(!e.canUngroup);
  e.down(3,"mouse",p(0,0),a,false);e.move(3,p(13,8));e.up(3,p(13,8));
  assert.notEqual(e.doc.objects[a],base.objects[a]);assert.equal(e.doc.objects[note],base.objects[note]);
  assert.deepEqual(e.selectedIds,[a]);assert.equal(flowGroupOf(e.doc,a),child);
  e.undo();assert.deepEqual(e.selectedIds,[a]);e.redo();assert.deepEqual(e.selectedIds,[a]);
  e.select(b);assert.deepEqual(e.selectedIds,[b]);e.select(a);assert.equal(e.selectedGroup,outer);
  assert(e.enterGroup(a));assert(e.selectDirect(note));assert.equal(e.editingGroup,outer);
  assert(e.leaveGroup());assert.equal(e.selectedGroup,outer);
});

test("grouping in a group, dissolving one level and deleting members promote children without dangling references",()=>{
  const e=session(),outer=group(e,map,note,line,b);
  assert(e.enterGroup(note));e.select(line,true);assert(e.groupSelection());
  const child=e.selectedGroup!;assert.deepEqual(e.doc.flowGroups!.members[outer],[map,child,b]);
  assert(e.ungroupSelection());assert.equal(e.editingGroup,outer);
  assert.deepEqual(e.doc.flowGroups!.members[outer],[map,note,line,b]);
  e.undo();assert.equal(e.selectedGroup,child);assert(e.enterGroup(note));assert(deleteBoardSelection(e));
  assert.deepEqual({...e.doc.flowGroups!.members},{[outer]:[map,line,b]});
  e.undo();assert.equal(flowGroupOf(e.doc,line),child);
  assert.equal(e.editingGroup,outer);assert(e.leaveGroup());
  e.select(b);assert(deleteBoardSelection(e));assert(!e.doc.flowGroups);
  assert(!e.doc.objects[line]);assert(!e.doc.objects[map]);assertDocument(e.doc);
});

test("a complete nested clipboard remaps all group IDs and both anchors, omits locks and avoids duplicate bends",()=>{
  const e=session(),v=new AssetVault(),small=group(e,a,note),outer=group(e,a,b,line,map);
  const original=e.doc;
  assert(e.setBoardLocks(e.selectedIds,true));
  assert(!prepareClipboardCut(e,v));
  const packet=decodeClipboard(encodeClipboard(captureClipboard(e.doc,e.selectedIds,v)!))!;
  assert(!packet.document.layerLocks);assert.equal(packet.document.schemaVersion,8);
  assert(duplicateClipboardSelection(e,v));assert(!e.selectionLocked);
  const copy=e.selectedGroup!,copyRows=e.doc.flowGroups!.members;
  assert.notEqual(copy,outer);assert.equal(Object.keys(copyRows).length,4);
  assert.notEqual(copyRows[copy][0],small);assert(copyRows[copyRows[copy][0]]);
  assert.equal(groupUnit(e.doc,copy).length,6);
  const wire=e.selectedIds.map(id=>e.doc.objects[id]).find(item=>item.kind==="connector"&&item.from.kind==="anchor");
  assert(wire?.kind==="connector"&&wire.from.kind==="anchor"&&wire.to.kind==="anchor");
  assert.equal(flowGroupOf(e.doc,wire.id),copy);
  assert.deepEqual(wire.waypoints,[p(18,6),p(18,83)]);
  e.undo();e.undo();assert.equal(e.doc,original);
  e.select(map);assert(e.enterGroup(a));
  const partial=captureClipboard(e.doc,e.selectedIds,v)!;
  assert.deepEqual(Object.keys(partial.document.flowGroups!.members),[small]);
});

test("mixed groups with table, image, ink and curves retain assets, saved locks and exact undo across native encodings",async()=>{
  const v=new AssetVault(fixture.assets),e=session(fixture.document),table=createTable(p(50,70));
  assert(e.commitEdit({label:"table",patches:[{op:"putObject",value:table}]},e.generation));
  const initial=e.doc;
  const groupId=group(e,"qa-picture","sample-ink","closed-path","mind-booking",table.id);
  const before=e.doc,ids=e.selectedIds;
  e.down(1,"mouse",p(0,0),table.id,false);e.move(1,p(31,23));assert(e.preview);
  e.pointerCancelled(1);assert.equal(e.doc,before);assert(!e.preview);
  assert(e.moveSelection(p(5,3)));
  assert(e.setBoardLocks(ids,true));const locked=e.doc;
  assert(!e.setBoardLocks(ids,true));assert.equal(e.doc,locked);
  for(const saved of [decodeProject(encodeProject(locked,v)),decodeProject(encodeProject(locked,v,{},"editable")),
    await readProjectInput(await encodeProjectArchive(locked,v))]){
    assert.deepEqual(saved.document,structuredClone(locked));assert.deepEqual(saved.assets,fixture.assets);
    const next=session(saved.document);next.select(table.id);
    assert.equal(next.selectedGroup,groupId);assert.equal(next.lockedSelectionCount,ids.length);
    assert(!next.moveSelection(p(1,0)));assert(!next.ungroupSelection());assert(!deleteBoardSelection(next));
    assert(next.unlockAll());assert(!next.unlockAll());assert(next.ungroupSelection());
    assert.equal(next.doc.schemaVersion,6);next.undo();next.undo();assert.deepEqual(next.doc,structuredClone(locked));
  }
  e.undo();assert(!e.selectionLocked);e.redo();assert(e.selectionLocked);
  e.undo();e.undo();e.undo();assert.equal(e.doc,initial);
});

test("lock edits avoid geometry projection, survive ordinary changes and protect ancestors and hidden siblings",()=>{
  const e=session(),scene=new SceneProjection(e.doc);
  const groupId=group(e,a,note),outer=group(e,a,map);
  const old=e.doc,unit=groupUnit(old,outer);
  scene.update(old);e.listen(change=>{if(change?.locksChanged||change?.groupsChanged)
    assert.equal(scene.update(e.doc,change).projected,0);});
  assert(e.setBoardLocks([note],true));assert.equal(groupUnit(e.doc,outer),unit);
  assert.equal(e.doc.order,old.order);assert.equal(e.doc.objects,old.objects);
  const h=e.history;
  assert(!e.canUngroup);assert(!e.ungroupSelection());
  assert(!e.commitEdit({label:"remove parent",patches:[{op:"setFlowGroups",members:{[groupId]:[a,note]}}]},e.generation));
  assert.equal(e.history,h);
  e.select(line);assert(e.moveSelection(p(6,0)));assert(e.isLocked(note));
  e.select(a);assert(e.enterGroup(a));assert(e.enterGroup(a));assert(!e.selectionLocked);
  assert(e.moveSelection(p(6,0)));assert(!deleteBoardSelection(e));
  e.setLayerVisibility([note],false);assert(e.unlockAll());assert(e.isHidden(note));assert(!e.canUngroup);
  e.setLayerVisibility([note],true);assert(e.canUngroup);
});

test("marquee and topic hits outside a group select the complete map, inside respect topic editing",()=>{
  const e=session(),id=group(e,map,note),mind=new MindMapInput(e,()=>map,()=>{});
  assert(!mind.at(p(400,0)));assert(!mind.focus(map));e.select();
  const hit=(_rect:unknown,topics:Map<string,Set<string>>)=>{topics.set(map,new Set(["child-a"]));return [map];};
  e.down(3,"mouse",p(0,0),undefined,false);e.move(3,p(40,40));
  assert.equal(e.marqueeSelection(hit)?.topics.size,0);e.up(3,p(40,40),hit);
  assert.equal(e.selectedGroup,id);assert.equal(e.selectedTopics.size,0);
  assert(e.enterGroup(map));assert(mind.at(p(400,0)));assert(mind.focus(map));
  e.toggleTopic(map,"child-a");e.select(note,true);assert(!e.canGroup);
  assert(e.leaveGroup());assert.equal(e.selectedTopics.size,0);
});

test("a mixed root selection remains a topic until explicitly grouped as a whole tree",()=>{
  const e=session(),tree=e.doc.objects[map];assert(tree.kind==="mindmap");
  e.select(a);e.toggleTopic(map,tree.rootId);
  assert(e.canGroup);assert.deepEqual([...e.selectedTopics.get(map)!],[tree.rootId]);
  assert(e.groupSelection());assert.equal(e.selectedTopics.size,0);
  assert.deepEqual(e.doc.flowGroups!.members[e.selectedGroup!],[a,map]);
  assert.equal(e.doc.objects[map],tree);
});

test("a saved background permits box selection across it and a partially locked group stays together",()=>{
  const e=session();group(e,a,note);assert(e.setBoardLocks([line,a],true));e.select();
  e.down(7,"mouse",p(10,10),line,false);e.move(7,p(80,60));
  e.up(7,p(80,60),()=>[note,a,line,b]);assert.deepEqual(e.selectedIds,[b]);
  assert(e.moveSelection(p(1,0)));
  e.down(7,"mouse",p(10,10),line,false);e.up(7,p(10,10));
  assert.equal(e.selection,line);assert(e.selectionLocked);
});

test("a section cannot pull a grouped free line away from an outside sibling",()=>{
  const e=session();group(e,a,line);
  const frame=createSection({at:p(-90,190),width:320,height:200});
  assert(e.commitEdit({label:"frame",patches:[{op:"putObject",value:frame}]},e.generation,[frame.id]));
  const old=e.doc;
  assert(e.moveSelection(p(20,10)));assert.equal(e.doc.objects[line],old.objects[line]);assert.equal(e.doc.objects[a],old.objects[a]);
  assertDocument(e.doc);
});

test("group member conversion preserves the enclosing group and member identity",()=>{
  const e=session(),g=group(e,map,note);
  assert(!convertMindMapToMarkdown(e,map));assert(e.enterGroup(map));
  assert(convertMindMapToMarkdown(e,map));assert.equal(flowGroupOf(e.doc,map),g);
  assert.equal(convertMarkdownToMindMap(e,map)?.mapId,map);assert.equal(flowGroupOf(e.doc,map),g);
});

function handles(e:EditorSession){
  const id=e.transformableGroup;assert(id);
  const frame=e.groupFrame(id,()=>new SceneProjection(e.doc).selectedBounds(e.selectedIds));
  assert(frame);return {id,frame};
}
function gesture(e:EditorSession,mode:"scale"|"rotate",value:number,type="mouse"){
  const {id,frame}=handles(e),scale=mode==="scale";
  const pivot=scale?cornerPoint(frame,"nw"):center(frame);
  const start=scale?worldToScreen(cornerPoint(frame,"se"),e.camera):rotationHandle(frame,e.camera).knob;
  const axis=worldToScreen(pivot,e.camera);
  const end=similarity(axis,scale?0:value,scale?value:1,axis).point(start);
  e.down(1,type,start,id,false,false,scale?{id,groupBox:frame,corner:"se",lockRatio:true}:{id,groupBox:frame,rotate:true});
  assert(e.groupTransform);
  return {start,end,pivot};
}
function near(actual:number,expected:number){assert(Math.abs(actual-expected)<1e-7,actual+" ≠ "+expected);}

test("group scaling fixes the opposite corner, scales styles and pins once, and rotation survives moves, locks and redo",()=>{
  const e=new EditorSession(mixed,{offset:p(55,-18),zoom:1.75});
  const child=group(e,a,note),top=group(e,b,a,line);
  const before=e.doc,n=e.history.past.length;
  const {pivot,start,end}=gesture(e,"scale",1.5);
  e.move(1,start);assert(!e.preview);
  e.move(1,end);const preview=e.preview;assert(preview);assert.equal(e.doc,before);
  e.move(1,start);assert(!e.preview);
  e.move(1,end);assert.deepEqual(e.preview,preview);
  e.up(1,end);
  assert.equal(e.history.past.length,n+1);assert.equal(e.history.past.at(-1)?.kind,"geometry");
  assert.equal(e.selectedGroup,top);assert.equal(flowGroupOf(e.doc,a),child);
  const fixed=cornerPoint(handles(e).frame,"nw");near(fixed.x,pivot.x);near(fixed.y,pivot.y);
  const shape=e.doc.objects[a],text=e.doc.objects[note],link=e.doc.objects[edge],free=e.doc.objects[line];
  assert(shape.kind==="shape"&&text.kind==="text"&&link.kind==="connector"&&free.kind==="connector"&&free.from.kind==="free");
  assert.equal(shape.width,180);assert.equal(shape.cornerRadius,12);assert.equal(text.fontSize,24);
  const m=similarity(pivot,0,1.5,pivot);
  assert.deepEqual(link.waypoints,mixed.objects[edge].waypoints.map(q=>gridPoint(m.point(q))));
  assert.deepEqual(free.from.point,gridPoint(m.point(mixed.objects[line].from.point)));
  const scaled=e.doc,turn=gesture(e,"rotate",.48);
  e.move(1,turn.end,false);near(e.groupTransform!.angle,.48);
  e.move(1,turn.end,true);near(e.groupTransform!.angle,Math.PI/6);
  e.up(1,turn.end,undefined,true);assertDocument(e.doc);
  const rotated=e.doc,box=handles(e).frame;near(box.rotation,Math.PI/6);
  const node=rotated.objects[a];assert(node.kind==="shape");near(node.rotation,Math.PI/6);
  e.undo();assert.deepEqual(e.doc,scaled);near(handles(e).frame.rotation,0);
  e.redo();assert.deepEqual(e.doc,rotated);near(handles(e).frame.rotation,Math.PI/6);
  assert(e.setBoardLocks([note],true));assert(!e.transformableGroup);
  assert(e.unlockAll());near(handles(e).frame.rotation,Math.PI/6);
  const held={};
  assert(e.moveSelection(p(7,9),held));assert(e.moveSelection(p(7,9),held));
  const moved=handles(e).frame;
  near(moved.at.x,box.at.x+14);near(moved.at.y,box.at.y+18);near(moved.rotation,box.rotation);
  e.undo();assert.deepEqual(handles(e).frame,box);
  e.redo();assert.deepEqual(handles(e).frame,moved);
  e.setLayerVisibility([note],false);assert(!e.transformableGroup);
});

test("a rotated mixed group reopens with editable cell and topic hits, bezier handles and ink pressure",async()=>{
  const e=session(fixture.document),v=new AssetVault(fixture.assets),base=createTable(p(2300,100));
  const table={...base,cells:[[{text:"甲",style:{fontSize:24}},{text:"乙"}],base.cells[1]]};
  assert(e.commitEdit({label:"table",patches:[{op:"putObject",value:table}]},e.generation));
  const tree="mind-booking",ink="sample-ink",path="closed-path";
  const id=group(e,"qa-picture",ink,path,tree,table.id);
  const before=e.doc,scale=gesture(e,"scale",.75);e.up(1,scale.end);
  const turn=gesture(e,"rotate",Math.PI/2);e.up(1,turn.end);
  assertDocument(e.doc);assert.equal(e.history.past.at(-1)?.kind,"geometry");
  const after=e.doc,curve=after.objects[path],stroke=after.objects[ink],prior=before.objects[ink];
  assert(curve.kind==="path"&&stroke.kind==="ink"&&prior.kind==="ink");
  assert.notDeepEqual(curve.vertices,(before.objects[path] as typeof curve).vertices);
  assert.notDeepEqual(curve.curves,(before.objects[path] as typeof curve).curves);
  assert.deepEqual(stroke.samples.map(s=>s[2]),prior.samples.map(s=>s[2]));
  near(stroke.baseWidth,prior.baseWidth*.75);
  for(const saved of [decodeProject(encodeProject(after,v,{},"editable")),await readProjectInput(await encodeProjectArchive(after,v))]){
    assert.deepEqual(saved.document,structuredClone(after));
    const reopened=session(saved.document);reopened.select(table.id);assert.equal(reopened.selectedGroup,id);
    assert(reopened.ungroupSelection());
    const grid=reopened.doc.objects[table.id],mind=reopened.doc.objects[tree];
    assert(grid.kind==="table"&&mind.kind==="mindmap");
    near(grid.rotation,Math.PI/2);assert.equal(grid.cells[0][0].style?.fontSize,18);
    const hit=localToWorld(p(grid.width*.75,grid.height*.25),grid);
    assert.deepEqual(cellAt(grid,hit),{row:0,col:1});
    const scene=new SceneProjection(reopened.doc).all();
    assert.equal(hitDetail(scene,hit,0)?.group.id,table.id);
    near(mind.boardTransform!.scale,.75);near(mind.boardTransform!.rotation,Math.PI/2);
    const row=topicBox(mind,mind.rootId)!;near(row.box.rotation,Math.PI/2);
    assert.equal(hitDetail(scene,center(row.box),0)?.topicId,mind.rootId);
  }
});

test("group gestures discard cancelled previews and a second touch takes over without writing history",()=>{
  const e=session();group(e,a,b);const old=e.history;
  const turn=gesture(e,"rotate",1);e.move(1,turn.end);assert(e.preview);e.pointerCancelled(1);
  assert(!e.preview);assert.equal(e.history,old);near(handles(e).frame.rotation,0);
  const touch=gesture(e,"scale",.5,"touch");e.move(1,touch.end);assert(e.preview);
  e.down(2,"touch",p(0,80),undefined,false);assert(!e.preview);assert(!e.groupTransform);
  e.up(2,p(0,80));e.up(1,touch.end);assert.equal(e.history,old);
});

test("rotating a path keeps a crossing connector attached, respects its lock and leaves its far end and pins in place",()=>{
  const e=session(fixture.document),path="open-path";
  const wire={...mixed.objects[edge],id:"cross",from:{kind:"anchor" as const,objectId:path,relative:p(25,17)},
    to:{kind:"free" as const,point:p(800,90)},waypoints:[p(700,40)]};
  assert(e.commitEdit({label:"wire",patches:[{op:"putObject",value:wire}]},e.generation));
  group(e,path,"qa-label");
  assert(!e.selectedIds.includes(wire.id));
  const at=resolveEndpoint(e.doc,wire.from)!;
  const {id,frame}=handles(e),start=rotationHandle(frame,e.camera).knob;
  assert(e.setBoardLocks([wire.id],true));const old=e.doc;
  e.down(1,"mouse",start,id,false,false,{id,groupBox:frame,rotate:true});
  e.up(1,p(50,130));assert.equal(e.doc,old);
  assert(e.unlockAll());const turn=gesture(e,"rotate",.7);e.up(1,turn.end);
  assert.equal(e.history.past.at(-1)?.kind,"geometry");
  const next=e.doc.objects[wire.id];assert(next.kind==="connector");
  const actual=resolveEndpoint(e.doc,next.from)!,expected=similarity(turn.pivot,.7,1,turn.pivot).point(at);
  near(actual.x,expected.x);near(actual.y,expected.y);
  assert.deepEqual(next.to,wire.to);assert.deepEqual(next.waypoints,wire.waypoints);assertDocument(e.doc);
});

test("incremental group validation rejects corrupt paint, fonts, dimensions and mind map transforms atomically",()=>{
  const e=session();group(e,a,note,map,b);
  const old=e.history,s=mixed.objects[a],tree=mixed.objects[map];
  for(const value of [{...s,strokeWidth:NaN},{...s,labelFontSize:-1},{...s,cornerRadius:Infinity},
    {...s,strokeWidth:1,width:0},{...mixed.objects[note],fontSize:0},{...mixed.objects[edge],strokeWidth:1000},
    ...[{scale:0,rotation:0},{scale:101,rotation:0},{scale:1,rotation:NaN},{scale:1,rotation:0,extra:true}].map(boardTransform=>({...tree,boardTransform}))]){
    const patches=[{op:"putObject" as const,value}];
    assert(!validatedGeometry(e.doc,patches));assert.throws(()=>dispatch(old,{label:"invalid",patches}));
    assert.equal(e.history,old);
  }
});

test("geometry reuse permits moving free ends and pins, never invalid coordinates or a new binding",()=>{
  const e=session();group(e,a,b,line);const old=e.doc;
  assert(e.moveSelection(p(10,12)));assert.equal(e.history.past.at(-1)?.kind,"geometry");
  assertDocument(e.doc);assert.equal(groupUnit(e.doc,e.selectedGroup!),groupUnit(old,e.selectedGroup!));
  const free=old.objects[line],bound=old.objects[edge];
  assert(free.kind==="connector"&&bound.kind==="connector");
  for(const value of [{...free,from:{kind:"free" as const,point:p(NaN,2)}},{...bound,waypoints:[p(Infinity,9),p(1,2)]}]){
    const patch={op:"putObject" as const,value};
    assert(!validatedGeometry(old,[patch]));assert.throws(()=>dispatch(e.history,{label:"invalid",patches:[patch]}));
  }
  assert(!validatedGeometry(old,[{op:"putObject",value:{...free,from:bound.from}}]));
  e.undo();assert.equal(e.doc,old);
});

test("a large moving group resolves connector labels exactly as a fresh projection, including stationary neighbors",()=>{
  const doc=largeBoard(200).document,e=session(doc),scene=new SceneProjection(e.doc);
  e.listen(change=>{if(change)scene.update(e.doc,change);});
  // Move alternate clusters into their neighbors, then cancel, commit and undo.
  const ids=doc.order.filter((_,i)=>i%20<10);
  group(e,...ids);
  const start=e.doc;
  for(const cancel of [true,false]){
    e.down(1,"mouse",p(0,0),ids[0],false);
    e.move(1,p(685,13),false,true);assert(e.preview);
    const overlay=scene.overlay(e.preview);assert(overlay.size>=ids.length);
    const objects={...start.objects,...Object.fromEntries(e.preview.objects)};
    const fresh=new SceneProjection({...start,objects});
    assert.deepEqual(scene.all(overlay),fresh.all());
    for(const view of [{min:p(650,15),max:p(900,110)},{min:p(-50,0),max:p(500,410)}]){
      const windowed=scene.overlay(e.preview,view);
      assert.deepEqual(scene.query(view,windowed),fresh.query(view));
    }
    if(cancel)e.pointerCancelled(1);
    else{
      e.up(1,p(685,13),undefined,false,true);
      assert.deepEqual(scene.all(),new SceneProjection(e.doc).all());e.undo();
    }
    assert.equal(e.doc,start);assert.deepEqual(scene.all(),new SceneProjection(start).all());
  }
});

test("remote group and lock revisions share geometry and report saved protection for topic and cell reads",()=>{
  const e=session(),table=createTable(p(20,70));
  assert(e.commitEdit({label:"table",patches:[{op:"putObject",value:table}]},e.generation));
  const start=e.doc;
  group(e,table.id,map);
  const edit=(doc:BoardDocument)=>revisionBetween(doc,e.doc,e.history.past.at(-1)!.forward);
  const grouped=applyRevision(start,edit(start));assert.equal(grouped.objects,start.objects);
  const prev=e.doc;assert(e.setBoardLocks(e.selectedIds,true));
  const delta=edit(prev),locked=applyRevision(grouped,delta);assert.equal(locked.objects,start.objects);
  assert.deepEqual(locked,e.doc);
  for(const kind of ["topic","cell"] as const){
    const rows=readBoardContext(locked,{kind,ids:[map,table.id]}).entries;
    assert(rows.length&&rows.every(r=>r.savedLock));
  }
  assert.throws(()=>applyRevision(locked,{...delta,locks:["missing"]}));
  assert.throws(()=>applyRevision(locked,{...delta,groups:{},locks:undefined}));
  const unlocked=applyRevision(locked,{...delta,locks:null});
  assert.deepEqual(unlocked,grouped);assert.equal(unlocked.objects,start.objects);
});

test("cyclic, duplicate, deep and invalid membership or locks reject without publishing a partial proposal",()=>{
  const e=session(),h=e.history;
  const deep:Record<string,string[]>={g0:[a,note]};
  for(let i=1;i<=MAX_GROUP_DEPTH;i++)deep["g"+i]=["g"+(i-1),"s"+i];
  const objects={...mixed.objects,...Object.fromEntries(Array.from({length:MAX_GROUP_DEPTH},(_,i)=>["s"+(i+1),{...mixed.objects.note,id:"s"+(i+1)}]))};
  assert.throws(()=>assertDocument({...mixed,schemaVersion:8,objects,order:Object.keys(objects),flowGroups:{baseVersion:1,members:deep}}));
  const invalid:Record<string,string[]>[]=[{x:[a,edge]},{x:[a,"y"],y:[note,"x"]},{x:[note,map],y:["x",note]},{x:[a,"missing"]}];
  for(const members of invalid){
    assert.throws(()=>dispatch(h,{label:"bad group",patches:[{op:"setFlowGroups",members}]}));
  }
  for(const ids of [[a,a],[a,"missing"],["constructor"],[null]]){
    assert.throws(()=>dispatch(h,{label:"bad lock",patches:[{op:"setLocks",ids:ids as string[]}]}));
  }
  assert.throws(()=>assertDocument({...mixed,schemaVersion:8}));
  assert.throws(()=>assertDocument({...mixed,layerLocks:{baseVersion:1,ids:[note]}}));
  assert.equal(e.history,h);
});

test("first and subsequent geometry edits preserve storage order independently of stacking on large boards",()=>{
  const original=largeBoard(1510).document,keys=Object.keys(original.objects);
  for(const order of [original.order,[...original.order].reverse()]){
    const e=session({...original,order});
    for(let i=0;i<3;i++){
      const old=e.doc.objects["s-0"];assert(old.kind==="shape");
      const value={...old,at:{x:20+i,y:5}};
      assert(e.commitEdit({label:"移动",patches:[{op:"putObject",value}]},e.generation));
      assert.deepEqual(Object.keys(e.doc.objects),keys);
      assert.deepEqual(e.doc.order,order);
    }
    e.undo();e.redo();assert.deepEqual(Object.keys(e.doc.objects),keys);
  }
});
