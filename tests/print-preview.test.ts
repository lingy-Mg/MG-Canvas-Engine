import assert from "node:assert/strict";
import {test} from "node:test";
import {printLineRuns,printPlan,printRows} from "../features/print-layout.ts";
import {printDot,printLightness,paperStroke,readablePercent,typeGrowth,typeRoom} from "../features/print-detail.ts";
import {highlightDashes} from "../features/print-highlight.ts";
import {hitInk,type InkPoint} from "../features/ink.ts";
import {paperPath,paperPrimitive,printExtents} from "../app/print-artwork.ts";
import {connectorArrows} from "../scene/connector-arrows.ts";
import {adjustCrop,cropPoint,cropWindow,span} from "../features/print-crop.ts";
import {boxIntersectsRect} from "../core/geometry.ts";
import {familyMarks} from "../app/print-paper.ts";
import {marqueeHit,pathBounds} from "../scene/board.ts";

const sheet={width:297,height:210,margin:10,overlap:0,scale:1};
const bounds=(x:number,y:number,w:number,h:number)=>({min:{x,y},max:{x:x+w,y:y+h}});
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-7,`${a} ≠ ${b}`);

test("small type grows toward eight points only within its original aligned bounds",()=>{
  const mm=25.4/192;
  near(typeGrowth(6,2,2),8/6);
  near(typeGrowth(2,10,10),1.35);
  near(typeGrowth(6,1,3),1);
  near(typeGrowth(11,2,2),1);
  near(typeGrowth(6,2,1.15),1.15);
  for(const align of [0,.5,1]){
    const start=20+40*align;
    const {anchor,limit}=typeRoom(start,80,20,140,align);
    near(anchor,20+120*align);near(limit,1.5);
    near(anchor+(start-anchor)*limit,20);
    near(anchor+(start+80-anchor)*limit,140);
  }
  assert.equal(typeRoom(-1,100,0,100,.5).limit,1);
  // The recommended ratio uses the unboosted six points, not eight.
  assert.equal(readablePercent(6,mm),67);
  assert.equal(readablePercent(3,mm/2),67);
});

test("paper strokes retain weight, dash semantics and arrow ports without mutating the scene",()=>{
  const mm=25.4/192;
  near(paperStroke(2,mm),Math.sqrt(8));
  near(paperStroke(2,mm*3),2);
  near(paperStroke(0,mm),0);
  near(paperStroke(1,.01)*.01,.2);
  near(paperStroke(2,.01)*.01,.36);
  const points=[{x:5,y:2},{x:80,y:2},{x:80,y:120}];
  for(const arrowhead of ["open","stealth","diamond"] as const){
    const arrows=connectorArrows(points,2,"both",arrowhead)!;
    const line={kind:"path",points,width:2,color:"#456",linePattern:"dashed",arrow:"both",arrowhead,arrows} as const;
    const revised=paperPath(line,mm);
    near(revised.width,Math.sqrt(8));
    assert.deepEqual(revised.arrows!.heads.map(h=>h[0]),[points[0],points[2]]);
    assert.notDeepEqual(revised.arrows!.shaft,arrows.shaft);
    assert.equal(revised.linePattern,line.linePattern);
    assert.equal(line.width,2);assert.equal(line.points,revised.points);
  }
  const ink={kind:"ink",points:[{x:1,y:0,radius:.3},{x:3,y:2,radius:2}],color:"#147",highlighter:true} as const;
  const printed=paperPrimitive(ink,mm);
  assert.ok(printed.kind==="ink"&&printed.highlighter);
  near(printed.points[0].radius*2*mm,.2);
  assert.ok(printed.points[1].radius>printed.points[0].radius);
  assert.equal(ink.points[0].radius,.3);
});

function hatches(points:readonly InkPoint[],area:ReturnType<typeof bounds>,mm:number){
  const out:{x:number;y:number;step:number}[]=[];
  highlightDashes(points,area,mm,(x,y,step)=>out.push({x,y,step}));
  return out.sort((a,b)=>a.x-b.x||a.y-b.y);
}

test("highlighter PDF geometry follows the pressure envelope and only emits visible dashes",()=>{
  const points=[{x:-64,y:7,radius:3},{x:52,y:-13,radius:6},{x:26,y:14,radius:4}];
  const page=bounds(-100,-60,200,120);
  for(const mm of [.13,.25,1]){
    const all=hatches(points,page,mm);
    assert.ok(all.length>4);
    assert.deepEqual(hatches(points,bounds(-500,-300,1000,600),mm),all);
    for(const {x,y,step} of all){
      assert.ok(step>0&&step*mm*Math.SQRT2<=.350001);
      for(const t of [0,.5,1])assert.ok(hitInk(points,{x:x-step*t,y:y+step*t},1e-6));
    }
    // Preserve the phase across sheets at negative and positive coordinates.
    const middle=({x,y,step}:typeof all[number])=>x-step>-10&&x<10&&y>-20&&y+step<20;
    const left=hatches(points,bounds(-80,-20,90,40),mm);
    const right=hatches(points,bounds(-10,-20,90,40),mm);
    assert.ok(all.some(middle));
    assert.deepEqual(left.filter(middle),all.filter(middle));
    assert.deepEqual(right.filter(middle),all.filter(middle));
  }
  assert.equal(hatches(points,bounds(80,80,50,50),1).length,0);
});

test("a marker crossing a huge board only draws the current tile, once even on retrace",()=>{
  const a={x:-1_000_000,y:0,radius:4},b={...a,x:1_000_000};
  const tile=bounds(-50,-50,100,100);
  const dashes=hatches([a,b],tile,.25);
  assert.ok(dashes.length>5&&dashes.length<50);
  assert.deepEqual(hatches([a,b,a,b],tile,.25),dashes);
  assert.ok(dashes.every(({x,y,step})=>x<=50&&x-step>=-50&&y>=-4&&y+step<=4));
});

test("clipped paths retain joins and the original dash phase after leaving and re-entering a tile",()=>{
  const path=[{x:-200,y:0},{x:0,y:0},{x:0,y:100},{x:5,y:100},{x:5,y:-80}];
  const groups=printLineRuns(path,bounds(-10,-10,20,20),2);
  assert.equal(groups.length,2);
  assert.deepEqual(groups[0].points,[{x:-12,y:0},{x:0,y:0},{x:0,y:12}]);
  near(groups[0].distance,188);
  near(groups[1].distance,393);
  near(groups[1].points[0].y,12);
  near(groups[1].points[1].y,-12);
  assert.deepEqual(printLineRuns(path,bounds(40,40,60,10),1),[]);
});

test("large rotated documents use all four page corners for their visible row range",()=>{
  const range=printRows({at:{x:0,y:0},width:100,height:100,rotation:Math.PI/4},bounds(40,40,20,20));
  near(range.top,50-10*Math.SQRT2);near(range.bottom,50+10*Math.SQRT2);
});

test("sparse diagonal ink and open vector paths skip empty sheets inside their bounding box",()=>{
  const points=[{x:0,y:0,radius:3},{x:1_000_000,y:1_000_000,radius:6}];
  const plan=printPlan(bounds(-10,-10,1_000_020,1_000_020),sheet);
  const base={id:"sweep",picks:[],bounds:bounds(-6,-6,1_000_012,1_000_012)};
  for(const group of [
    {...base,items:[{kind:"ink",points,color:"#000000"}]},
    {...base,drawing:"path",items:[{kind:"path",points,width:2,color:"#000000",
      segments:[{from:points[0],to:points[1]}]}]}
  ] as const){
    const parts=Array.from(printExtents([group],"paper",plan.mmPerUnit,true));
    assert.equal(plan.nextContent(0,parts),0);
    assert.ok(plan.nextContent(2,parts)!>=plan.columns);
    assert.equal(plan.nextContent(plan.count-1,parts),plan.count-1);
  }
});

test("zoom at the pointer and pan the print map independently of the crop",()=>{
  const base=bounds(-1e6,-1000,2e6,2000),at={x:.23,y:.64},anchor=cropPoint(base,at);
  const window=cropWindow(base,anchor,at,5000);
  near(span(window,"x"),400);near(span(window,"y"),.4);
  const next={x:.72,y:.3},panned=cropWindow(base,cropPoint(window,at),next,5000);
  near(cropPoint(panned,next).x,anchor.x);near(cropPoint(panned,next).y,anchor.y);
  assert.equal(cropWindow(base,anchor,next,.5),base);
  assert.deepEqual(cropWindow(base,base.max,{x:0,y:0},2).max,base.max);
  assert.deepEqual(cropWindow(base,base.min,{x:1,y:1},2).min,base.min);
});

test("moving and resizing a print region respect its bounds and fixed edges",()=>{
  const area=bounds(-100,100,500,300),box=bounds(0,160,200,100),start={x:30,y:50};
  assert.deepEqual(adjustCrop(area,box,"move",start,{x:325,y:-120}),bounds(200,100,200,100));
  assert.deepEqual(adjustCrop(area,box,"move",start,{x:-275,y:455}),bounds(-100,300,200,100));
  assert.deepEqual(adjustCrop(area,box,"se",start,{x:55,y:115}),bounds(0,160,225,165));
  assert.deepEqual(adjustCrop(area,box,"nw",start,{x:260,y:220}),bounds(200,260,30,70));
  assert.deepEqual(adjustCrop(area,box,"w",start,{x:40,y:220}),bounds(10,160,190,100));
  assert.deepEqual(adjustCrop(area,box,"n",start,{x:190,y:30}),bounds(0,140,200,120));
  assert.deepEqual(adjustCrop(area,box,"draw",{x:180,y:260},{x:-125,y:50}),bounds(-100,100,280,160));
});

test("fit centres the exact crop on one sheet independently of its world origin",()=>{
  const region=bounds(-500,-800,1000,400);
  const plan=printPlan(region,{...sheet,scale:"fit"});
  assert.equal(plan.count,1);
  const page=plan.page(0);
  assert.deepEqual(page.clip,region);
  near(page.left,10);near(page.width,277);
  near(page.top,(210-400*.277)/2);near(page.height,400*.277);
});

test("auto orientation fits a tall drawing larger and respects a manual override",()=>{
  const area=bounds(-700,120,480,1000),settings={...sheet,scale:"fit" as const};
  const fixed=printPlan(area,settings),auto=printPlan(area,{...settings,autoRotate:true});
  assert.deepEqual([auto.width,auto.height,auto.count],[210,297,1]);
  near(auto.mmPerUnit,.277);near(fixed.mmPerUnit,.19);
  near(auto.page(0).top,10);near(auto.page(0).left,(210-480*.277)/2);
  assert.deepEqual(auto.page(0).clip,area);
  const square=printPlan(bounds(0,0,50,50),{...settings,width:210,height:297,autoRotate:true});
  assert.equal(square.width,297);
});

test("auto tiling minimizes grid size at fixed scale and maximizes detail with a sheet budget",()=>{
  const area=bounds(-50,-200,1300,800),settings={...sheet,overlap:5,autoRotate:true};
  const fixed=printPlan(area,sheet),auto=printPlan(area,settings);
  assert.equal(fixed.count,4);
  assert.deepEqual([auto.width,auto.columns,auto.rows],[210,2,1]);
  near(auto.mmPerUnit,fixed.mmPerUnit);
  near((auto.page(0).clip.max.x-auto.page(1).clip.min.x)*auto.mmPerUnit,5);
  const budget=printPlan(area,{...settings,scale:{columns:2,rows:2}});
  assert.equal(budget.width,297);near(budget.mmPerUnit,549/1300);
});

test("manual placement uses only spare paper, preserves the full crop and never affects tiling",()=>{
  const area=bounds(-580,130,1200,600),settings={...sheet,scale:"fit" as const};
  for(const x of [0,.5,1])for(const y of [0,.5,1]){
    const single={fraction:.75,position:{x,y}};
    const plan=printPlan(area,{...settings,single}),tile=plan.page(0);
    assert.equal(plan.count,1);assert.deepEqual(tile.clip,area);
    near(tile.width,277*.75);near(tile.height,tile.width/2);
    near(tile.left,10+(277-tile.width)*x);near(tile.top,10+(190-tile.height)*y);
    assert.equal(plan.nextContent(0,[{bounds:area}]),0);
    assert.deepEqual(printPlan(area,{...sheet,single}).page(0),printPlan(area,sheet).page(0));
  }
  for(const [fraction,x,y] of [[0,0,0],[1.1,0,0],[1,NaN,0],[1,.5,-.1],[.5,1,2]])
    assert.throws(()=>printPlan(area,{...settings,single:{fraction,position:{x,y}}}),RangeError);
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
  const corners=[{bounds:bounds(-1e9,-1e8,4,4)},{bounds:bounds(1e9-4,1e8-4,4,4)}];
  assert.equal(plan.nextContent(0,corners),0);
  assert.equal(plan.nextContent(1,corners),plan.count-1);
  assert.equal(plan.nextContent(plan.count,corners),undefined);
  assert.deepEqual(plan.page(plan.count-1).clip.max,area.max);
  assert.throws(()=>plan.page(plan.count),RangeError);
  assert.throws(()=>plan.page(-1),RangeError);
  assert.equal(printPlan(area,{...sheet,scale:"fit"}).count,1);
});

test("skip matches clipping with overlap, spanning objects, sparse rows and objects outside the crop",()=>{
  const plan=printPlan(bounds(-1500,0,7500,3300),{...sheet,overlap:10});
  const groups=[bounds(-1500,900,1500,2000),bounds(3800,10,100,1850),bounds(-1600,-100,50,50),
    bounds(plan.page(4).clip.min.x+2,3000,5,50)].map(bounds=>({bounds}));
  let next;
  for(let index=plan.count-1;index>=0;index--){
    const {min,max}=plan.page(index).clip;
    if(groups.some(({bounds:b})=>b.min.x<=max.x&&b.max.x>=min.x&&b.min.y<=max.y&&b.max.y>=min.y))next=index;
    assert.equal(plan.nextContent(index,groups),next);
  }
});

test("connector jumps agree with individual page intersections, even after cropping or reversing a line",()=>{
  for(const overlap of [0,5,10]){
    const plan=printPlan(bounds(-980,-700,7100,4400),{...sheet,overlap});
    for(const [x,y,u,v] of [[-1200,-1040,7200,4510],[7112,-1300,-3200,3824],[-900,3100,5100,-500],
      [170,-1400,170,5000],[-200,-701,10200,-701],[7200,9000,8200,9500],[200,-901,-2000,10]]){
      const from={x,y},to={x:u,y:v},pad=2,points=[from,to];
      const line={id:"wire",bounds:pathBounds(points),picks:[{points}],items:[]};
      let next;
      for(let index=plan.count-1;index>=0;index--){
        const {min,max}=plan.page(index).clip;
        const clip=bounds(min.x-pad,min.y-pad,max.x-min.x+2*pad,max.y-min.y+2*pad);
        if(marqueeHit([line],clip).length)next=index;
        assert.equal(plan.nextContent(index,[{from,to,pad}]),next);
        assert.equal(plan.nextContent(index,[{from:to,to:from,pad}]),next);
      }
    }
  }
});

test("rotated frames skip exactly the empty sheets, including clipped corners and overhangs",()=>{
  for(const overlap of [0,5,10]){
    const plan=printPlan(bounds(-980,-700,7100,4400),{...sheet,overlap});
    for(const [x,y,width,height,rotation] of [
      [-1800,1330,8300,40,Math.PI/4],[-2700,3100,8500,240,-.35],
      [600,-2800,70,7800,-.05],[-10000,-10000,25000,25000,.9],
      [6500,5400,500,30,1.8],[200,-720,2300,20,0],[plan.page(1).clip.min.x,0,80,30,0]
    ]){
      const box={at:{x,y},width,height,rotation};
      let next;
      for(let index=plan.count-1;index>=0;index--){
        if(boxIntersectsRect(box,plan.page(index).clip))next=index;
        assert.equal(plan.nextContent(index,[{box}]),next);
      }
    }
  }
});

test("a picture flush with the print seam never selects the neighboring blank sheet",()=>{
  const plan=printPlan(bounds(-1e7,-900,6520,2760),{...sheet,scale:.5});
  const {min,max}=plan.page(0).clip;
  const box={at:{x:max.x,y:min.y},width:64,height:64,rotation:0};
  assert.equal(plan.nextContent(0,[{box}]),1);
  box.at.x=plan.page(3).clip.min.x-box.width;
  assert.equal(plan.nextContent(3,[{box}]),undefined);
});

test("a long diagonal reaches the next row without enumerating empty columns",()=>{
  const plan=printPlan(bounds(0,0,1e9,1e9),{...sheet,overlap:5});
  const wire={from:{x:0,y:0},to:{x:1e9,y:1e9},pad:1};
  assert.ok(plan.columns>900000);
  assert.equal(plan.nextContent(2,[wire]),plan.columns);
  assert.equal(plan.nextContent(plan.count-1,[wire]),plan.count-1);
  const box={at:{x:-2.1e8,y:5e8-50},width:1.42e9,height:100,rotation:Math.PI/4};
  assert.equal(plan.nextContent(plan.columns-6,[{box}]),plan.columns);
  assert.equal(plan.nextContent(plan.count-1,[{box}]),plan.count-1);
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

test("monochrome photos retain detail using only black and white dots anchored to the original pixels",()=>{
  const tile=(light:number,offset=0)=>Array.from({length:16},(_,i)=>printDot(light,i%4,offset+Math.floor(i/4)));
  assert.ok(tile(0).every(v=>v===0)&&tile(255).every(v=>v===255));
  for(const light of [30,235,printLightness(255,255,128),printLightness(0,0,180)]){
    assert.deepEqual(new Set(tile(light)),new Set([0,255]));
  }
  assert.ok(printLightness(255,255,0)<220&&printLightness(0,0,255)>30);
  assert.deepEqual(new Set(tile(130)),new Set([0,255]));
  assert.deepEqual(tile(130),tile(130,128));
  assert.ok(tile(100).filter(Boolean).length<tile(180).filter(Boolean).length);
});

test("monochrome family markers treat neutral cards separately and match across pages",()=>{
  assert.equal(familyMarks("#e2e2e6"),0);
  assert.equal(familyMarks("#ffe3cd"),familyMarks("#FFE3CD"));
  assert.deepEqual(["#ffe3cd","#E8F5F4","#E8F0FA","#F2EFF9","#f7eede"].map(familyMarks),[1,2,3,4,5]);
});
