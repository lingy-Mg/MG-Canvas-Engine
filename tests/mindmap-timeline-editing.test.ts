import assert from "node:assert/strict";
import {test} from "node:test";
import {calendarDay} from "../core/calendar-date.ts";
import type {BoardDocument,MindMap,Topic} from "../core/document.ts";
import {center,similarity} from "../core/similarity.ts";
import {AssetVault} from "../features/image-assets.ts";
import {MindMapInput} from "../features/mindmap-input.ts";
import {layoutGroups,layoutMap,layoutIndex} from "../features/mindmap-layout.ts";
import {reschedule,scheduleEnd,scheduleOverview,scheduleRows,visibleScheduleRows} from "../features/mindmap-schedule.ts";
import {timelineCoordinate,timelineDateAt} from "../features/mindmap-timeline.ts";
import {finishSchedule,finishTimelineDraft,getMap,timelineDraft} from "../features/mindmap.ts";
import {beginTimelineDrag,previewTimelineDrag} from "../features/timeline-drag.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {buildScene,hitDetail} from "../scene/board.ts";
import {mindBranches} from "../scene/mindmap-branches.ts";
import {pickTimeline} from "../scene/timeline-picks.ts";
import {EditorSession} from "../session/editor.ts";

const topic=(id:string,childIds:string[]=[],extra:Partial<Topic>={}):Topic=>({id,text:id,collapsed:false,childIds,...extra});
const timeline=(topics:Record<string,Topic>):MindMap=>({kind:"mindmap",id:"map",rootId:"root",layout:"timeline",
  theme:"mint",origin:{x:-80,y:150},topics});
const board=(map:MindMap):BoardDocument=>({schemaVersion:1,id:"schedule",theme:"paper",order:["map"],objects:{map},assets:{}});
const ref=(topicId:string)=>({mapId:"map",topicId});
const flows=["off-axis","horizontal","vertical"] as const;

test("undated groups share one rail slot per branch and keep scheduled children on the calendar",()=>{
  const map=timeline({
    root:topic("root",["phase","waiting","next"]),phase:topic("phase",[],{date:"2028-02-20"}),
    waiting:topic("waiting",["draft","review","launch"]),draft:topic("draft",["notes"]),
    notes:topic("notes",[],{text:"需要准备的材料和备忘"}),review:topic("review"),
    launch:topic("launch",[],{date:"2028-03-01"}),next:topic("next",["more"]),more:topic("more"),
  });
  for(const timelineFlow of flows)for(const timelineScale of ["calendar","equal"] as const){
    const view={...map,structureOptions:{timelineFlow,timelineScale}},rows=layoutMap(view),index=layoutIndex(rows);
    const along=timelineFlow==="vertical"?"y":"x",axis=rows[0].timelineAxis!,rail=axis.undated!;
    const position=(id:string)=>center(index.get(id)!.box)[along];
    assert(position("launch")<rail.start);
    assert.equal(timelineDateAt(axis,index.get("launch")!.timelineMark!),"2028-03-01");
    assert(rail.start<position("draft")&&position("draft")<position("waiting"));
    assert(position("waiting")<position("review")&&position("review")<position("next"));
    assert.equal(position("draft"),position("notes"));
    assert.equal(position("next"),position("more"));
    const scene=buildScene(board(view));
    for(const id of ["waiting","next"]){
      const at=position(id),p={...view.origin,[along]:view.origin[along]+at};
      const pick=pickTimeline(scene,p,4,hitDetail(scene,p,4));
      assert.equal(pick?.target.topicId,id);
      assert.equal(pick?.grip?.mode,"assign");
    }
  }
});

test("a near miss at fit zoom reaches the rail, with existing milestones taking priority",()=>{
  const map=timeline({root:topic("root",["a","b"]),a:topic("a",[],{date:"2026-06-01"}),b:topic("b",[],{date:"2026-06-20"})});
  for(const timelineFlow of flows){
    const view={...map,structureOptions:{timelineFlow}},axis=layoutMap(view)[0].timelineAxis!,scene=buildScene(board(view));
    const zoom=.77,vertical=timelineFlow==="vertical";
    function pick(date:string,offset:number){
      const at=timelineCoordinate(axis,calendarDay(date)!),{x,y}=view.origin;
      const p=vertical?{x:x-offset/zoom,y:y+at}:{x:x+at,y:y-offset/zoom};
      return pickTimeline(scene,p,5/zoom,hitDetail(scene,p,5/zoom,zoom));
    }
    assert.deepEqual(pick("2026-06-11",6.3)?.target,{kind:"add",...ref("root"),date:"2026-06-11"});
    assert.deepEqual(pick("2026-06-01",6.3)?.target,{kind:"edit",...ref("a")});
    assert.equal(pick("2026-06-11",11),undefined);
  }
});

test("vertical calendar shows every day in a short sprint with separate, clickable labels",()=>{
  const map=timeline({root:topic("root",["a","b"]),a:topic("a",[],{date:"2028-02-20"}),b:topic("b",[],{date:"2028-03-01"})});
  for(const scale of [.5,1,2]){
    const view={...map,scale,structureOptions:{timelineFlow:"vertical" as const}},axis=layoutMap(view)[0].timelineAxis!;
    const scene=buildScene(board(view));
    assert(axis.ticks.some(t=>t.label==="2028-02-29"));
    for(const [i,tick] of axis.ticks.entries()){
      if(i)assert(tick.x-axis.ticks[i-1].x>=30*scale);
      assert.equal(timelineDateAt(axis,tick.x),tick.label);
      const p={x:view.origin.x+35*scale,y:view.origin.y+tick.x};
      const pick=pickTimeline(scene,p,3,hitDetail(scene,p,3));
      assert(pick,tick.label);
      if(pick.target.kind==="add")assert.equal(pick.target.date,tick.label);
      else assert.equal(view.topics[pick.target.topicId].date,tick.label);
    }
  }
});

test("alternation follows dated primary branches, while all descendants retain the branch side and palette slot",()=>{
  const map=timeline({
    root:topic("root",["later","leftover","early","waiting"]),
    later:topic("later",["detail"],{date:"2028-03-15"}),detail:topic("detail",[],{date:"2028-02-15"}),
    leftover:topic("leftover",[],{date:"2028-03-20"}),early:topic("early",["note"],{date:"2028-03-01"}),
    note:topic("note"),waiting:topic("waiting"),
  });
  for(const timelineFlow of flows)for(const timelineScale of ["calendar","equal"] as const){
    const view={...map,structureOptions:{timelineFlow,timelineScale}},rows=layoutMap(view),index=layoutIndex(rows);
    assert.deepEqual(rows.map(row=>row.topic.id),["root","detail","early","note","later","leftover","waiting"]);
    const primary=rows.filter(row=>row.depth===1),cross=timelineFlow==="vertical"?"x":"y";
    assert.deepEqual(primary.map(row=>row.branch),[2,0,1,3]);
    assert.deepEqual(primary.map(row=>Math.sign(center(row.box)[cross])),timelineFlow==="horizontal"?[-1,-1,-1,-1]:[-1,1,-1,1]);
    for(const edge of mindBranches(view,rows)){
      if(!edge.target)continue;
      const row=index.get(edge.target)!,side=row.timelineSide!;
      if(row.depth>1)assert.equal(side,index.get(row.parent!)!.timelineSide);
      const {box}=row,extent=cross==="x"?box.width:box.height;
      assert.equal(edge.points.at(-1)![cross],box.at[cross]+(side<0?extent:0));
    }
    assert(rows[0].timelineAxis?.undated);
  }
  assert.deepEqual(map.topics.root.childIds,["later","leftover","early","waiting"]);
});

test("a distant event cannot hide adjacent dates, merge draggable dots or move the calendar scale",()=>{
  const base=timeline({
    root:topic("root",["first","second","same","third","distant"]),
    first:topic("first",[],{text:"长标题\n".repeat(9),appearance:{width:380},date:"2026-01-01",endDate:"2026-01-05"}),
    second:topic("second",[],{date:"2026-01-02"}),same:topic("same",[],{date:"2026-01-02"}),
    third:topic("third",[],{date:"2026-01-03",endDate:"2026-01-04"}),distant:topic("distant",[],{date:"2035-12-31"}),
  });
  for(const timelineFlow of flows)for(const scale of [.5,1.25,2]){
    const map={...base,structureOptions:{timelineFlow},scale,boardTransform:{scale:1.6,rotation:.73}};
    const pose=similarity(map.origin,map.boardTransform.rotation,map.boardTransform.scale);
    const rows=layoutMap(map),axis=rows[0].timelineAxis!,index=layoutIndex(rows),scene=buildScene(board(map));
    assert(axis.markerOffsets&&axis.markerHeight!>0);
    const along=timelineFlow==="vertical"?"y":"x";
    for(const [i,row] of rows.entries()){
      if(i&&row.topic.date!==rows[i-1].topic.date)assert(center(row.box)[along]>center(rows[i-1].box)[along]);
      const a=row.box;
      for(const {box:b} of rows.slice(i+1))
        assert(a.at.x+a.width<b.at.x||b.at.x+b.width<a.at.x||a.at.y+a.height<b.at.y||b.at.y+b.height<a.at.y);
    }
    const decorations=scene[0].items.flatMap(item=>item.kind==="box"&&item.decoration?[item.box]:[]);
    assert.equal(decorations.length,6); // Two bars, three nearby dates, one distant date.
    for(const [i,box] of decorations.entries())for(const other of decorations.slice(i+1)){
      const a=pose.local(center(box)),b=pose.local(center(other)),k=2*map.boardTransform.scale;
      assert(Math.abs(a.x-b.x)>(box.width+other.width)/k||Math.abs(a.y-b.y)>(box.height+other.height)/k);
    }
    for(const id of map.topics.root.childIds){
      const at=index.get(id)!.timelineMark!,cross=-(axis.markerOffsets.get(at)??0);
      const local=timelineFlow==="vertical"?{x:cross,y:at}:{x:at,y:cross},p=pose.point(local);
      assert.equal(timelineDateAt(axis,at),map.topics[id].date);
      assert(decorations.some(box=>Math.hypot(center(box).x-p.x,center(box).y-p.y)<1e-7));
      const pick=pickTimeline(scene,p,4,hitDetail(scene,p,0),ref(id));
      assert.equal(pick?.target.topicId,id);
      assert.equal(pick.grip?.mode,"move");
      assert(Math.abs(pick.grip.cross-cross)<1e-7);
      if(id==="same")assert.equal(pickTimeline(scene,p,4,undefined)?.grip,undefined);
    }
  }
});

test("calendar drags snap the distance once instead of rounding an arbitrary grab point twice",()=>{
  const map=timeline({root:topic("root",["phase"]),phase:topic("phase",[],{date:"2028-02-27",endDate:"2028-03-07"})});
  const axis=layoutMap(map)[0].timelineAxis!,unit=(axis.end-axis.start)/(axis.lastDay-axis.firstDay);
  const grip={axis,mode:"move",along:"x",offset:125,cross:31,bar:true} as const;
  for(const fraction of [.49,.51]){
    const x=timelineCoordinate(axis,calendarDay("2028-03-01")!+fraction)+grip.offset;
    const drag=beginTimelineDrag(grip,map.topics.phase,{x,y:31})!;
    for(const delta of [-1.6,-.6,-.1,.1,.6,1.6])assert.equal(previewTimelineDrag(drag,unit*delta).delta,Math.round(delta)||0);
  }
  assert.equal(scheduleEnd("2028-02-28",11),"2028-03-09");
  assert.equal(scheduleEnd("9999-12-31",1),"9999-12-31");
  for(const invalid of [0,-2,.5,Infinity,NaN,2])assert.equal(scheduleEnd("9999-12-31",invalid),undefined);
});

test("dragging an unplanned dot to a dated ruler schedules that topic once, only over the active axis",()=>{
  for(const timelineFlow of flows)for(const timelineScale of ["calendar","equal"] as const)for(const nested of [false,true]){
    const options={timelineFlow,timelineScale},items=["start","end","waiting"];
    const base=timeline({
      root:topic("root",nested?["nested"]:items),
      ...(nested?{nested:topic("nested",items,{branchStructure:{layout:"timeline",options}})}:{}),
      start:topic("start",[],{date:"2028-02-28"}),end:topic("end",[],{date:"2028-03-01"}),
      waiting:topic("waiting",["child"]),child:topic("child"),
    });
    const map:MindMap={...base,...(nested?{layout:"logic"}:{structureOptions:options}),boardTransform:{scale:1.2,rotation:.5}};
    const scope=layoutGroups(map,layoutMap(map)).find(group=>group.view.layout==="timeline")!;
    const axis=scope.rows[0].timelineAxis!,along=timelineFlow==="vertical"?"y":"x";
    const pose=similarity(map.origin,map.boardTransform!.rotation,map.boardTransform!.scale);
    const screen=(at:number,cross=0)=>pose.point({
      x:scope.offset.x+(along==="x"?at:cross),y:scope.offset.y+(along==="y"?at:cross),
    });
    const dot=screen(center(layoutIndex(scope.rows).get("waiting")!.box)[along]);
    const destination=timelineCoordinate(axis,calendarDay("2028-02-29")!),target=screen(destination);
    const scene=buildScene(board(map)),pick=pickTimeline(scene,dot,4,hitDetail(scene,dot,0));
    assert.equal(pick?.grip?.mode,"assign");assert.equal(pick.target.topicId,"waiting");
    const editor=new EditorSession(board(map),{offset:{x:0,y:0},zoom:1}),before=editor.doc;
    const mind=new MindMapInput(editor,()=>undefined,()=>assert.fail());
    let clicks=0;
    const down=()=>assert(mind.downTimeline(2,"mouse",dot,pick.target,pick.grip!,undefined,()=>clicks++));
    down();mind.up(2,dot);assert.equal(clicks,1);
    const first=axis.ticks[0].x;
    down();mind.move(2,screen(first-(along==="x"?24:5),along==="x"?19:60));
    assert.equal(mind.pointer?.timeline?.preview.date,timelineDateAt(axis,first));
    mind.cancelPointer();
    down();mind.move(2,target);assert.equal(mind.pointer?.timeline?.preview.date,"2028-02-29");
    mind.cancelPointer();assert(!mind.up(2,target));
    for(const miss of [screen(destination,240),screen(axis.start-20),screen(axis.end+20)]){
      down();mind.move(2,target);mind.up(2,miss);assert.strictEqual(editor.doc,before);
    }
    down();mind.up(2,target);
    const edited=getMap(editor,"map")!;
    assert.equal(edited.topics.waiting.date,"2028-02-29");assert.equal(edited.topics.child.date,undefined);
    assert.deepEqual(edited.topics.waiting.childIds,["child"]);assert.equal(editor.history.past.length,1);
    editor.undo();assert.strictEqual(editor.doc,before);editor.redo();assert.strictEqual(getMap(editor,"map"),edited);
  }
});

test("schedule search and date order include inherited dates and keep unplanned topics last",()=>{
  const map=timeline({
    root:topic("root",["waiting","later","phase"]),waiting:topic("waiting"),later:topic("later",[],{date:"2027-08-01"}),
    phase:topic("phase",["child"],{date:"2027-07-09",collapsed:true}),child:topic("child",["detail"]),detail:topic("detail"),
  });
  const rows=scheduleRows(map,"root"),today="2027-01-01",overview=scheduleOverview(rows,new Map(),today);
  const visible=(query="",filter="全部")=>visibleScheduleRows(rows,overview.inherited,{query,filter,byDate:true,today}).map(r=>r.topic.id);
  assert.deepEqual(visible(),["phase","child","detail","later","waiting"]);
  assert.deepEqual(visible("2027-07-09"),["phase","child","detail"]);
  assert.deepEqual(visible("2027-07-09","随父项"),["child","detail"]);
  assert.deepEqual(visible("","未排期"),["waiting"]);
  assert.equal(overview.unscheduled,1);
  assert.equal(map.topics.child.date,undefined);
});

test("rollup uses staged and folded descendants, excludes sub-layout internals and saves all selected parents as one edit",()=>{
  const map=timeline({
    root:topic("root",["launch","other"]),launch:topic("launch",["phase","review","submap"]),
    phase:topic("phase",["brief","finish"],{date:"2001-01-01",collapsed:true}),brief:topic("brief",[],{date:"2028-02-26"}),
    finish:topic("finish",[],{date:"2028-02-28",endDate:"2028-03-05"}),review:topic("review",[],{date:"2028-03-11"}),
    submap:topic("submap",["detached"],{branchStructure:{layout:"logic"}}),detached:topic("detached",[],{date:"2038-12-31"}),
    other:topic("other"),
  });
  const rows=scheduleRows(map,"root"),draft=new Map([["brief",{date:"2028-02-22"}]]),action={kind:"rollup"} as const;
  assert.equal(reschedule(rows,draft,new Set(["other","submap"]),action),undefined);
  const plan=reschedule(rows,draft,new Set(["launch","phase","other"]),action)!;
  assert.deepEqual(plan.get("launch"),{date:"2028-02-22",endDate:"2028-03-11"});
  assert.deepEqual(plan.get("phase"),{date:"2028-02-22",endDate:"2028-03-05"});
  assert(!plan.has("other"));assert.equal(draft.size,1);
  const editor=new EditorSession(board(map),{zoom:1,offset:{x:0,y:0}}),before=editor.doc;
  assert(finishSchedule(editor,timelineDraft(editor,ref("root"))!,plan,[]));
  assert.equal(editor.history.past.length,1);
  const after=getMap(editor,"map")!;
  assert(after.topics.phase.collapsed);assert.equal(after.topics.launch.endDate,"2028-03-11");
  for(const format of ["legacy","editable"] as const)
    assert.deepEqual(decodeProject(encodeProject(editor.doc,new AssetVault(),undefined,format)).document.objects.map,after);
  editor.undo();assert.strictEqual(editor.doc,before);
  editor.redo();assert.strictEqual(getMap(editor,"map"),after);
});

test("updating a nested timeline preserves its enclosing grid and ignores stale drafts",()=>{
  const map:MindMap={...timeline({
    root:topic("root",["group"]),group:topic("group",["phase"]),
    phase:topic("phase",["detail"],{branchStructure:{layout:"timeline"}}),detail:topic("detail"),
  }),layout:"grid",structureOptions:{gridColumns:3}};
  const editor=new EditorSession(board(map),{zoom:1,offset:{x:0,y:0}}),before=editor.doc;
  const draft=timelineDraft(editor,ref("phase"))!;
  assert(finishSchedule(editor,draft,new Map([["detail",{date:"2027-02-12"}]]),[]));
  assert.deepEqual(getMap(editor,"map")!.topics.root,map.topics.root);
  assert(!finishTimelineDraft(editor,draft,"2027-01-01",""));
  assert(finishTimelineDraft(editor,timelineDraft(editor,ref("phase"))!,"2027-02-10",""));
  const after=getMap(editor,"map")!;
  assert.equal(after.layout,"grid");
  assert.deepEqual(after.structureOptions,map.structureOptions);
  assert.deepEqual(after.topics.group,map.topics.group);
  assert.deepEqual(after.topics.phase.branchStructure,map.topics.phase.branchStructure);
  assert.equal(after.topics.phase.date,"2027-02-10");
  assert.equal(after.topics.detail.date,"2027-02-12");
  editor.undo();editor.undo();assert.strictEqual(editor.doc,before);
});
