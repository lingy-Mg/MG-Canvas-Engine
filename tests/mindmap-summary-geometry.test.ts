import assert from "node:assert/strict";
import {test} from "node:test";
import type {BoardDocument,Id,MindMap,MindSummary,Topic} from "../core/document.ts";
import {boxBounds} from "../core/geometry.ts";
import {segmentDistance,segmentPoint} from "../core/path-geometry.ts";
import {center,similarity} from "../core/similarity.ts";
import {layoutIndex,layoutMap,topicWorldBox} from "../features/mindmap-layout.ts";
import {buildScene,hitDetail,marqueeHit} from "../scene/board.ts";
import {hitMindSummary,layoutMindSummaries,summaryAnchor,summarySide} from "../scene/mindmap-summary.ts";
import {SceneProjection} from "../scene/projector.ts";
import {mindViewportBoard} from "./fixtures/mind-viewport.ts";

const topic=(id:Id,...childIds:Id[]):Topic=>({id,text:id,childIds,collapsed:false});
const source:MindMap={kind:"mindmap",id:"map",rootId:"root",origin:{x:280,y:-36},layout:"right",topics:{
  root:topic("root","bond","reaction"),
  bond:topic("bond","uniform","uneven"),uniform:topic("uniform"),uneven:topic("uneven"),
  reaction:topic("reaction","addition","elimination","substitution"),
  addition:topic("addition"),elimination:topic("elimination"),substitution:topic("substitution"),
}};
const summary=(...topicIds:Id[]):MindSummary=>({id:"note",text:"考前易错点",topicIds});
const mapOf=(...ids:Id[]):MindMap=>({...source,summaries:[summary(...ids)]});

test("the two ends of a brace leave a gap for a shared source's neighboring leader",()=>{
  for(const layout of ["left","right"] as const){
    const map:MindMap={...source,layout,summaries:[
      {...summary("uniform","uneven"),id:"upper"},
      {...summary("uneven","addition"),id:"cross"},
      {...summary("addition","elimination"),id:"lower"},
    ]};
    const rows=layoutMindSummaries(map),byId=(id:string)=>rows.find(r=>r.summary.id===id)!;
    const [start,end]=byId("cross").dots;
    const upper=byId("upper").paths[0],lower=byId("lower").paths[0];
    assert(upper.at(-1)!.to.y<=start.y-5);
    assert(lower[0].from.y>=end.y+5);
  }
});
const board=(map:MindMap):BoardDocument=>({schemaVersion:15,id:"summary",theme:"light",objects:{map},order:["map"],assets:{}});
const geometry=(map:MindMap)=>layoutMindSummaries(map)[0];
const folded=(map:MindMap,id:Id):MindMap=>({...map,topics:{...map.topics,[id]:{...map.topics[id],collapsed:true}}});
const braces=(map:MindMap)=>geometry(map).paths.filter(path=>path.length===6);

test("summaries group visually consecutive siblings only, across parent edges and gaps",()=>{
  const across=mapOf("uneven","addition"),skipped=mapOf("uneven","elimination");
  for(const map of [across,skipped,mapOf("addition","substitution")]){
    assert.equal(braces(map).length,0);
    assert.equal(geometry(map).dots.length,2);
  }
  const regular=mapOf("substitution","addition","elimination");
  assert.equal(braces(regular).length,1);
  assert.equal(geometry(regular).dots.length,0);
  const mixed=mapOf("elimination","uneven","addition");
  assert.equal(braces(mixed).length,1);
  assert.equal(geometry(mixed).dots.length,1);
  assert.deepEqual(geometry(mixed).paths,geometry(mapOf("addition","uneven","elimination")).paths);
  const added={...mixed,topics:{...mixed.topics,reaction:topic("reaction","addition","new","elimination","substitution"),new:topic("new")}};
  assert.equal(braces(added).length,0);
  assert.equal(geometry(added).dots.length,3);
  assert.equal(hitMindSummary(skipped,center(topicWorldBox(skipped,layoutIndex(layoutMap(skipped)).get("addition")!.box)),6),undefined);
});

test("one-sided directional layouts mirror their geometry and suppress unsupported or opposite sources",()=>{
  const map=mapOf("uneven","elimination","addition"),left:MindMap={...map,layout:"left"};
  const rightLayout=geometry(map),leftLayout=geometry(left),ids=rightLayout.summary.topicIds;
  assert.equal(summarySide(map,ids),"right");
  assert.equal(summarySide(left,ids),"left");
  assert.equal(center(rightLayout.box).x,-center(leftLayout.box).x);
  assert.deepEqual(leftLayout.lines,rightLayout.lines);
  rightLayout.paths.forEach((path,i)=>path.forEach((s,j)=>{
    const other=leftLayout.paths[i][j];
    assert.equal(other.from.x,-s.from.x);assert.equal(other.to.x,-s.to.x);assert.equal(other.from.y,s.from.y);
    if(s.controls)assert.equal(other.controls?.c1.x,-s.controls.c1.x);
  }));
  const balanced:MindMap={...map,layout:"balanced"};
  assert.equal(summarySide(balanced,ids),undefined);
  assert.equal(summarySide(balanced,["addition","elimination"]),"left");
  assert.equal(summarySide(map,["root","bond"]),undefined);
  for(const unsupported of [balanced,folded(balanced,"root"),{...map,layout:"matrix" as const}])
    assert.deepEqual(layoutMindSummaries(unsupported),[]);
  assert.deepEqual(layoutMindSummaries({...balanced,layout:"right"}),[rightLayout]);
});

test("partial and total folds produce counted, clickable ancestor proxies without changing the references",()=>{
  const map=mapOf("uneven","addition","elimination"),partial=folded(map,"reaction");
  const layout=geometry(partial);
  assert.equal(layout.dots.length,1);
  assert.deepEqual(layout.proxies.map(p=>[p.topicId,p.count]),[["reaction",2]]);
  const p=center(topicWorldBox(partial,layout.proxies[0].box));
  assert.equal(hitMindSummary(partial,p,6)?.topicId,"reaction");
  assert.equal(hitDetail(buildScene(board(partial)),p,6)?.summary?.part,"proxy");
  const all=geometry(folded(map,"root"));
  assert.deepEqual(all.proxies.map(p=>[p.topicId,p.count]),[["root",3]]);
  assert.equal(all.dots.length,0);
  assert.equal(all.summary,map.summaries![0]);
  assert.deepEqual(geometry(map).proxies,[]);
  const explicit=geometry(folded(mapOf("reaction","addition"),"reaction"));
  assert.equal(explicit.proxies[0].count,1);
  assert.equal(explicit.dots.length,1);
  assert.ok(Math.abs(center(explicit.proxies[0].box).y-explicit.dots[0].y)>explicit.proxies[0].box.height/2);
});

test("parent leads clear descendants and multiple summaries sharing a topic retain separate labels",()=>{
  const a=summary("bond","uneven"),b={...a,id:"another",text:"另一条概要"};
  const map:MindMap={...source,summaries:[a,b]};
  const [first,second]=layoutMindSummaries(map);
  assert.notEqual(first.dots[0].y,second.dots[0].y);
  assert.ok(center(second.box).y-center(first.box).y>first.box.height);
  for(const {paths} of [first,second])for(const path of paths)for(const part of path)for(const row of layoutMap(map))
    assert.ok(segmentDistance(part,boxBounds(row.box),1)>1,"leader must avoid "+row.topic.id);
  const after={...map,summaries:[{...a,text:"字".repeat(27)+"\n末行",offsetY:43}]};
  const multi=geometry(after);
  assert.equal(multi.lines.at(-1),"末行");
  assert.ok(multi.lines.length>=4);
  assert.ok(multi.box.width<=220&&multi.box.height>first.box.height);
  assert.equal(center(multi.box).y,center(first.box).y+43);
});

test("shared bracket ranges have independent rails and ignore distant, unrelated columns",()=>{
  const a=summary("addition","elimination"),b={...a,id:"second"};
  const map:MindMap={...source,summaries:[a,b]};
  const [left,right]=layoutMindSummaries(map);
  assert.equal(left.paths[0].length,6);
  assert.equal(right.paths[0].length,6);
  assert.notEqual(left.paths[0][0].from.x,right.paths[0][0].from.x);
  const deep:MindMap={...map,topics:{...map.topics,uniform:topic("uniform","extra"),
    extra:{...topic("extra"),text:"不相关的子主题".repeat(3)}}};
  assert.equal(geometry(deep).box.at.x,left.box.at.x);
});

test("a distant folded summary uses its own columns without displacing a short local summary",()=>{
  const upper=summary("uniform","uneven"),lower={...summary("addition","elimination"),id:"lower"};
  const map=folded({...source,summaries:[upper,lower]},"reaction");
  const [a,b]=layoutMindSummaries(map);
  assert.equal(b.proxies.length,1);
  assert.deepEqual(a.box,geometry({...map,summaries:[upper]}).box);
  assert.deepEqual(b.box,geometry({...map,summaries:[lower]}).box);
});

test("shared leads follow the final title order and clicks choose the nearest stroke even when tolerance overlaps",()=>{
  const summaries=Array.from({length:6},(_,i)=>({...summary("uneven","elimination"),id:"s"+i}));
  const map={...source,summaries};
  const layouts=[...layoutMindSummaries(map)].sort((a,b)=>center(a.box).y-center(b.box).y);
  for(const [i,item] of layouts.entries()){
    const point=item.dots[0];
    if(i)assert.ok(point.y>layouts[i-1].dots[0].y);
    const world={x:point.x+map.origin.x,y:point.y+map.origin.y};
    assert.equal(hitMindSummary(map,world,14)?.layout.summary.id,item.summary.id);
  }
  const collapsed=layoutMindSummaries(folded(map,"root"));
  for(const a of collapsed)for(const b of collapsed)if(a!==b){
    const badge=boxBounds(b.proxies[0].box);
    for(const path of a.paths)for(const segment of path)assert.ok(segmentDistance(segment,badge,1)>1);
  }
});

test("four or more overlapping braces stay on separate rails and clear the folded badge column",()=>{
  const ranges=Array.from({length:5},(_,i)=>({...summary("addition","elimination"),id:"brace"+i}));
  const map=folded({...source,summaries:[...ranges,summary("uniform","substitution")]},"bond");
  const layouts=layoutMindSummaries(map),group=layouts.slice(0,-1);
  assert.equal(new Set(group.map(item=>item.paths[0][0].from.x)).size,ranges.length);
  const badge=boxBounds(layouts.at(-1)!.proxies[0].box);
  for(const item of group)for(const path of item.paths)for(const segment of path)
    assert.ok(segmentDistance(segment,badge,1)>1);
});

test("dense folded summaries retain the nearest free title and badge positions, including exact fits",()=>{
  const count=180,scale=1.25;
  const summaries=Array.from({length:count},(_,i)=>({
    ...summary("uniform","addition"),id:"s"+i,text:i%7===6?"双行\n概要":"概要",
    // Leave exactly one title-sized hole between the first two placements.
    offsetY:i<3?[0,112,56][i]:((i*79)%41-20)*19,
  }));
  const map=folded({...source,scale,summaries},"root"),layouts=layoutMindSummaries(map);
  const root=layoutMap(map)[0].box,mid=center(root).y;
  // Independent reference: enumerate all edges and choose the closest valid center.
  function column(gap:number){
    const occupied:{top:number;bottom:number}[]=[];
    return (desired:number,height:number)=>{
      const half=height/2,blocked=occupied.map(b=>({low:b.top-gap-half,high:b.bottom+gap+half}));
      const options=[desired,...blocked.flatMap(b=>[b.low,b.high])];
      options.sort((a,b)=>Math.abs(a-desired)-Math.abs(b-desired)||b-a);
      const y=options.find(candidate=>blocked.every(b=>candidate<=b.low||candidate>=b.high))!;
      occupied.push({top:y-half,bottom:y-half+height});
      return y;
    };
  }
  const title=column(12*scale),badge=column(6*scale);
  for(const [i,{box}] of layouts.entries()){
    const expected=title(mid+summaries[i].offsetY*scale,box.height);
    assert.equal(box.at.y,expected-box.height/2);
  }
  const ordered=[...layouts].sort((a,b)=>center(a.box).y-center(b.box).y);
  const step=root.height*.66/(count-1);
  const expected=ordered.map((_,i)=>badge(mid+step*(i-(count-1)/2),30*scale)).sort((a,b)=>a-b);
  assert.deepEqual(ordered.map(layout=>layout.proxies[0].box.at.y),expected.map(y=>y-15*scale));
});

test("summary picks and world bounds agree after movement, scale and rotation, without adding marquee topic IDs",()=>{
  const map:MindMap={...mapOf("uneven","elimination"),scale:1.8,boardTransform:{scale:2,rotation:Math.PI/3}};
  const {box,paths}=geometry(map),doc=board(map);
  const world=similarity(map.origin,map.boardTransform!.rotation,map.boardTransform!.scale).point;
  const p=world(center(box)),scene=buildScene(doc),hit=hitDetail(scene,p,6);
  assert.equal(hit?.summary?.part,"title");
  assert.equal(hit?.topicId,undefined);
  assert.equal(hitMindSummary(map,p,6)?.part,"title");
  const curve=paths[0].at(-1)!;
  assert.equal(hitDetail(scene,world(segmentPoint(curve,.47)),6)?.summary?.part,"line");
  assert.equal(new SceneProjection(doc).query({min:p,max:p})[0]?.id,map.id);
  const selection=new Map<Id,Set<Id>>();
  assert.deepEqual(marqueeHit(scene,{min:p,max:p},selection),[]);
  assert.deepEqual(marqueeHit(scene,scene[0].bounds,selection),[map.id]);
  assert.equal(selection.size,0);
  assert.equal(scene[0].topicCount,layoutMap(map).length);
  const anchor=summaryAnchor(map,"note")!;
  const lost={...map,summaries:[{...summary(),anchor}]},orphan=geometry(lost);
  assert.deepEqual(center(orphan.box),center(box));
  assert.equal(orphan.paths.length,0);
  assert.equal(hitDetail(buildScene(board(lost)),p,6)?.summary?.part,"title");
});

test("summary-only edits invalidate scene items and hits even with reused layout rows and an indexed large map",()=>{
  const original=mindViewportBoard(300,"fan").objects.map as MindMap;
  const first={...original,summaries:[summary("t1","t2")]};
  const next={...original,summaries:[{...summary("t297","t299"),text:"后续任务"}]};
  const p=center(geometry(first).box);
  assert.equal(layoutMap(first),layoutMap(next));
  assert.equal(hitDetail(buildScene(board(first)),p,4)?.summary?.part,"title");
  assert.equal(hitDetail(buildScene(board(next)),p,4),undefined);
  assert.ok(buildScene(board(next))[0].items.some(i=>i.kind==="nodeLabel"&&i.summaryId==="note"&&i.text==="后续任务"));
  assert.equal(buildScene(board(original))[0].items.some(item=>item.summaryId),false);
});
