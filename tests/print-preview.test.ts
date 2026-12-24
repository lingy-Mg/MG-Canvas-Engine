import assert from "node:assert/strict";
import {test} from "node:test";
import {printPlan} from "../scripts/print-preview/layout.ts";

const sheet={width:297,height:210,margin:10,overlap:0,scale:1};
const bounds=(x:number,y:number,w:number,h:number)=>({min:{x,y},max:{x:x+w,y:y+h}});
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-7,`${a} ≠ ${b}`);

test("fit centres the exact crop on one sheet independently of its world origin",()=>{
  const region=bounds(-500,-800,1000,400);
  const plan=printPlan(region,{...sheet,scale:"fit"});
  assert.equal(plan.count,1);
  const page=plan.page(0);
  assert.deepEqual(page.clip,region);
  near(page.left,10);near(page.width,277);
  near(page.top,(210-400*.277)/2);near(page.height,400*.277);
});

test("one inch equals 96 world units and an exact fit has no phantom last sheet",()=>{
  const plan=printPlan(bounds(0,0,96,96),sheet);
  near(plan.page(0).width,25.4);
  const exact=printPlan(bounds(-50,75,549*96/25.4,375*96/25.4),{...sheet,overlap:5});
  assert.deepEqual([exact.columns,exact.rows],[2,2]);
});

test("tiles overlap by a physical distance, clip edge sheets and never stretch them",()=>{
  const area=bounds(-80,-110,2000,1200);
  const plan=printPlan(area,{...sheet,overlap:5});
  assert.deepEqual([plan.columns,plan.rows],[2,2]);
  const a=plan.page(0),b=plan.page(1),c=plan.page(2),d=plan.page(3);
  near((a.clip.max.x-b.clip.min.x)*plan.mmPerUnit,5);
  near((a.clip.max.y-c.clip.min.y)*plan.mmPerUnit,5);
  assert.deepEqual(a.clip.min,area.min);assert.deepEqual(d.clip.max,area.max);
  near(a.left+a.width,287);near(a.top+a.height,200);
  near(d.left,10);near(d.top,10);
  near(d.width/(d.clip.max.x-d.clip.min.x),plan.mmPerUnit);
  near(d.height/(d.clip.max.y-d.clip.min.y),plan.mmPerUnit);
});

test("large sparse spans provide counts and random access without enumerating pages",()=>{
  const area=bounds(-1e9,-1e8,2e9,2e8),plan=printPlan(area,sheet);
  assert.ok(plan.count>1e11);
  assert.deepEqual(plan.page(plan.count-1).clip.max,area.max);
  assert.throws(()=>plan.page(plan.count),RangeError);
  assert.throws(()=>plan.page(-1),RangeError);
  assert.equal(printPlan(area,{...sheet,scale:"fit"}).count,1);
});

test("a sheet budget accounts for overlap and avoids extra rows for a wide diagram",()=>{
  const settings={...sheet,scale:{columns:2,rows:2},overlap:5};
  const plan=printPlan(bounds(-12,7,3000,1800),settings);
  assert.deepEqual([plan.columns,plan.rows],[2,2]);
  near(3000*plan.mmPerUnit,2*277-5);
  const wide=printPlan(bounds(0,0,10000,200),settings);
  assert.deepEqual([wide.columns,wide.rows],[2,1]);
  assert.throws(()=>printPlan(bounds(0,0,1,1),{...sheet,scale:{rows:0,columns:2}}),RangeError);
});

test("invalid regions, scales and paper geometry are rejected before pagination",()=>{
  for(const settings of [{margin:105},{overlap:190},{overlap:-1},{scale:0},{scale:Infinity},{width:NaN}])
    assert.throws(()=>printPlan(bounds(0,0,24,38),{...sheet,...settings}),RangeError);
  assert.throws(()=>printPlan(bounds(10,20,0,45),sheet),RangeError);
  assert.throws(()=>printPlan(bounds(0,0,1e16,1e16),sheet),RangeError);
});
