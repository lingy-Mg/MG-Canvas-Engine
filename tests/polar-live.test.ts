import assert from "node:assert/strict";
import {test} from "node:test";
import {readFile} from "node:fs/promises";
import {readProjectInput} from "../platform/project-archive.ts";
import {compileComponentScript} from "../features/interaction-modules.ts";
import {contextFor} from "../features/interaction-programs.ts";
import {lookup} from "../features/interaction-edits.ts";
import {prepareTimeline} from "../features/interaction-animation.ts";
import {appMembers,instantiateApp} from "../features/app-package.ts";
import {inspectAttachments} from "../features/app-attachments.ts";
import {groupUnit} from "../core/flow-groups.ts";
import {sampleAppSheet} from "../features/interaction-snapshot.ts";

const {document:doc,assets}=await readProjectInput(await readFile(new URL("../docs/fixtures/Polaris-08.mgcanvas",import.meta.url)));
const get=lookup(doc),available=(id:string)=>!!get(id),owner="launch",c=doc.objects[owner].interaction!;

test("the reviewed WebMCP export reopens with all parts, measured links and room for a linked copy",()=>{
  assert.equal(doc.id,"polaris-08");
  assert.equal(assets.length,0);
  assert.deepEqual(new Set(appMembers(doc,owner,available)),new Set(doc.order));
  const controls=doc.objects.scrub;
  assert.ok(controls.kind==="shape"&&controls.at.y+controls.height<86);
  const links=inspectAttachments(doc,owner,available).attachments;
  assert.deepEqual(links.map(a=>a.child),["plume","jet","feet","chute"]);
  assert.ok(links.every(a=>a.editable));
  assert.ok(Math.abs(links[2].y!-33.5)<.6);
  const copy=instantiateApp(doc,{id:owner,newId:"second",x:2000,y:572},available);
  assert.equal(copy.objects.length,doc.order.length);
  assert.equal(copy.objects.find(o=>o.id==="second")?.interaction?.script,doc.objects[owner].interaction!.script);
});

test("every 0.1s the cabin and canopy clear the header, the feet meet the deck and opening has a fallback",()=>{
  const canopy=groupUnit(doc,"group-chute");
  assert.ok(canopy.length>=8);
  for(const [mode,open] of [["标准任务",40],["遥测中断",40],["低燃料",40],["手动回收",38],["手动回收",46]] as const){
    const player=prepareTimeline(doc,c,compileComponentScript(c,contextFor(c,get),get,available),available);
    player.dispatch("scenario",mode);player.dispatch("press");
    for(let i=0;i<=600;i++){
      const time=i/10;
      if(open===38&&i===380)player.dispatch("release","",38);
      const frame=player.sample(time,true);
      const path=(id:string)=>{
        const p=frame.objects.get(id);
        assert.ok(p?.kind==="path");return p;
      };
      const nose=path("pod-2");
      for(const v of nose.vertices)assert.ok(nose.at.y+v.y>=100,"nose at "+time);
      assert.equal(frame.hidden.has("chute"),time<=open||time>=58);
      if(!frame.hidden.has("chute"))for(const id of canopy){
        const p=path(id);
        for(const v of p.vertices)assert.ok(p.at.y+v.y>=100,"canopy at "+time);
      }
      if(time>=49){
        const foot=path("feet-1");
        assert.ok(Math.abs(foot.at.y+foot.vertices[0].y+foot.strokeWidth/2-649)<.6);
      }
      if(time>=58)assert.equal(path("pod").at.y,590);
    }
  }
});

test("sheet events open the chute only after deployment and leave the stored log untouched",()=>{
  const before=structuredClone(doc);
  const {samples,plannedWrites}=sampleAppSheet(doc,{owner,times:[41,37,39,60],
    events:[{event:"scenario",value:"手动回收"},{event:"release",time:38},{event:"savePoint",time:40}]});
  assert.equal(plannedWrites,1);
  assert.deepEqual(samples.map(frame=>frame.hidden.has("chute")),[false,true,false,true]);
  assert.deepEqual(doc,before);
});
