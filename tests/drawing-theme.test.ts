import assert from "node:assert/strict";
import {test} from "node:test";
import {demo} from "../app/demo.ts";
import {boardPngFrame} from "../app/png-render.ts";
import {selectionSvg} from "../app/selection-image.ts";
import {DocumentValidationError,type BoardObject} from "../core/document.ts";
import {createHistory,dispatch,redo,undo} from "../core/history.ts";
import {applyRevision,revisionBetween} from "../core/revision.ts";
import {createCalendar} from "../features/calendar.ts";
import {newCard} from "../features/card-content.ts";
import {newComponent,presets,type InsertKind} from "../features/components.ts";
import {AssetVault} from "../features/image-assets.ts";
import {createSection} from "../features/sections.ts";
import {createTable} from "../features/table.ts";
import {createBoardGantt} from "../features/gantt-chart.ts";
import {encodeProjectArchive,readProjectArchive} from "../platform/project-archive.ts";
import {setDefaultFont} from "../platform/text-metrics.ts";
import {writingFiles} from "../platform/windows-writing.ts";
import {CanvasView} from "../renderers/canvas2d/canvas.ts";
import {paintedItem} from "../renderers/drawing-palette.ts";
import {drawingTheme,drawingThemes,letteredFont,lettering,penVariant,type Frame,type PenPath} from "../renderers/drawing-theme.ts";
import {buildScene,groupBounds} from "../scene/board.ts";
import {calendarLayout} from "../scene/calendar-layout.ts";
import {connectorArrows} from "../scene/connector-arrows.ts";
import {topicPlacement} from "../scene/topic-placement.ts";

const at={x:20,y:25};
const pen=drawingTheme("sketch").pen!;
function record(trace:(path:PenPath)=>void){
  const commands:(string|number)[][]=[];
  trace({moveTo:(...v)=>commands.push(["M",...v]),lineTo:(...v)=>commands.push(["L",...v]),
    bezierCurveTo:(...v)=>commands.push(["C",...v]),closePath:()=>commands.push(["Z"])});
  return commands;
}

test("each handwritten theme requests only the subsets used by its lettering",()=>{
  const files=drawingThemes.flatMap(({id,pen})=>pen?.handwriting?[[id,writingFiles[pen.handwriting]]]:[]);
  assert.deepEqual(Object.fromEntries(files),{
    sketch:["Draft","Notes"],marker:["Journal","Notes"],
    fineline:["Draft","Fineline"],manuscript:["Draft","Brush","Script"],
  });
});

test("drawing style is a single reversible and shareable metadata edit and survives an archive round trip",async()=>{
  const original=createHistory({...demo,theme:"legacy-unknown"});
  assert.equal(drawingTheme(original.doc.theme).id,"paper");
  assert.deepEqual(drawingThemes.map(t=>t.id),["paper","fineline","manuscript","sketch","press","block","mist","blueprint","ink","marker"]);
  const edit={label:"手绘",patches:[{op:"setTheme",theme:"sketch"}]} as const;
  const {state,changeSet}=dispatch(original,edit);
  assert.equal(state.past.length,1);
  assert.strictEqual(state.doc.objects,original.doc.objects);
  assert.strictEqual(dispatch(state,edit).state,state);
  const delta=revisionBetween(original.doc,state.doc,changeSet);
  assert.deepEqual(delta,{put:[],remove:[],assets:[],drop:[],theme:"sketch"});
  const shared=applyRevision(original.doc,delta);
  assert.strictEqual(shared.objects,original.doc.objects);
  assert.equal(shared.theme,"sketch");
  assert.throws(()=>dispatch(state,{label:"bad",patches:[{op:"setTheme",theme:42 as never}]}),DocumentValidationError);
  const back=undo(state).state;
  assert.equal(back.doc.theme,"legacy-unknown");
  assert.equal(redo(back).state.doc.theme,"sketch");
  for(const {id} of drawingThemes){
    const {doc}=dispatch(state,{label:id,patches:[{op:"setTheme",theme:id}]}).state;
    assert.strictEqual(doc.objects,original.doc.objects);
    assert.equal(doc.theme,id);
    const archive=await encodeProjectArchive(doc,new AssetVault());
    assert.deepEqual((await readProjectArchive(archive)).document,doc);
  }
});

test("ordinary drawings opt in, programmable controls, Gantt and tables retain identical SVG",t=>{
  const context={save(){},restore(){},measureText:(s:string)=>({width:s.length*8})};
  Object.defineProperty(globalThis,"document",{configurable:true,value:{createElement:()=>({getContext:()=>context})}});
  t.after(()=>{Reflect.deleteProperty(globalThis,"document");});
  const controls=Object.keys(presets).map(k=>newComponent(k as InsertKind,"ctl-"+k,at));
  const table=createTable(at),chart=createBoardGantt(at);
  const calendar={...createCalendar(at,"2025-05"),rotation:.2};
  const objects:BoardObject[]=[...Object.values(demo.objects),newCard("sticky",at,"便签"),newCard("markdown",at,"# 文档"),
    createSection({at,width:900,height:350}),calendar,
    {kind:"path",id:"vector",at,vertices:[{x:0,y:0},{x:150,y:50}],stroke:"#123456",strokeWidth:2,closed:false},
    table,chart,...controls];
  const scene=buildScene({...demo,schemaVersion:11,objects:Object.fromEntries(objects.map(o=>[o.id,o])),order:objects.map(o=>o.id)});
  const fixed=new Set([...controls.map(c=>c.id),table.id,chart.id]);
  for(const group of scene){
    const svg=(token:string)=>selectionSvg([group],"drawing",boardPngFrame(group.bounds,1,token),()=>undefined);
    const original=svg("paper");
    assert.equal(original,svg("unknown"),group.id);
    for(const {id} of drawingThemes.slice(1)){
      const output=svg(id);
      assert.equal(output===original,fixed.has(group.id),id+"/"+group.id);
      assert.doesNotMatch(output,/NaN|Infinity|undefined/);
    }
    assert.equal(!!group.drawing,!fixed.has(group.id));
    if(group.drawing==="mindmap"||group.drawing==="calendar"){
      assert.equal(topicPlacement(group)?.local.drawing,group.drawing);
    }
    if(group.drawing==="calendar")assert.ok(group.items.some(i=>i.kind==="box"&&i.rule));
  }
  const svg=selectionSvg(scene,"drawing",boardPngFrame(groupBounds(scene),1,"sketch"),()=>undefined);
  assert.match(svg,/<pattern id="hatch-/);
  assert.match(svg,/KaiTi/);
  assert.doesNotMatch(svg,/NaN|Infinity|undefined/);
});

test("palette styles share visible primitives, preserve source colors and keep their own visual hierarchy",()=>{
  const frame:Frame={kind:"box",shape:"rect",radius:8,box:{at,width:120,height:60,rotation:0},
    fill:"#f0d2c0",stroke:"#c87058",topicId:"topic",topicDepth:1,branch:1};
  const paint=(id:string,source=frame)=>{
    const palette=drawingTheme(id).palette!;
    const item=paintedItem(palette,"mindmap",source);
    assert.strictEqual(paintedItem(palette,"mindmap",source),item);
    assert.equal(item.kind,"box");
    assert.strictEqual(item.box,source.box);
    return item;
  };
  assert.equal(paint("press",{...frame,topicDepth:0}).fill,"#141414");
  assert.equal(paint("press").fill,"#ffffff");
  const block=paint("block");
  assert.equal(block.radius,0);
  assert.notEqual(block.fill,paint("block",{...frame,branch:0}).fill);
  const square=drawingTheme("block").palette!;
  for(const role of ["shape","calendar","sticky","card","section"] as const){
    const item=paintedItem(square,role,{...frame,radius:30});
    assert.ok(item.kind==="box"&&item.radius===0,role);
  }
  const points=[at,{x:50,y:25},{x:60,y:50},{x:120,y:50}];
  const branch={kind:"path",curved:true,points,width:2,color:"#444"} as const;
  const elbow=paintedItem(square,"mindmap",branch);
  assert.ok(elbow.kind==="path"&&!elbow.curved);
  assert.deepEqual(elbow.points,[at,{x:70,y:25},{x:70,y:50},points[3]]);
  const route=paintedItem(square,"connector",branch);
  assert.ok(route.kind==="path"&&route.curved&&route.points===points);
  const mist=paint("mist");
  assert.equal(mist.radius,30);
  assert.equal(mist.strokeWidth,0);
  assert.notEqual(mist.fill,paint("mist",{...frame,branch:0}).fill);
  const blueprint=drawingTheme("blueprint").pen!;
  const corners=record(path=>blueprint.frame(path,paint("blueprint"),5));
  assert.deepEqual(corners[0],["M",10,0]);
  assert.deepEqual(corners,record(path=>blueprint.frame(path,paint("blueprint"),19)));
  const leaf={...frame,topicDepth:2,topicSide:"left" as const};
  assert.ok(paint("ink",leaf).mark);
  assert.ok(paint("marker").mark);
  assert.equal(paint("marker",{...frame,fill:"transparent"}).mark,undefined);
  assert.equal(paint("marker",{...frame,strokeWidth:0}).strokeWidth,0);
  assert.equal(frame.fill,"#f0d2c0");
  assert.equal(frame.radius,8);
  for(const id of ["ink","marker"]){
    const style=drawingTheme(id).pen!;
    assert.equal(record(path=>style.frame(path,frame,1)).filter(([op])=>op==="Z").length,1);
    assert.equal(style.hatch,undefined);
  }
  assert.equal(pen.hatch?.opacity.sticky,undefined);
  assert.equal(pen.hatch?.opacity.card,undefined);
});

test("fine line and manuscript use distinct lettering, branch shapes, hatching and default arrowheads",()=>{
  const a=drawingTheme("fineline"),b=drawingTheme("manuscript");
  const frame:Frame={kind:"box",shape:"rect",radius:12,box:{at,width:152,height:64,rotation:0},
    fill:"#3657a0",stroke:"#3657a0",topicDepth:0,topicId:"root"};
  const root=paintedItem(a.palette!,"mindmap",frame),oval=paintedItem(b.palette!,"mindmap",frame);
  assert.equal(a.pen?.handwriting,"fineline");
  assert.equal(b.pen?.handwriting,"manuscript");
  assert.equal(root.kind,"box");assert.equal(oval.kind,"box");
  assert.ok(root.hatchInk);
  const outline=(f:Frame)=>record(path=>b.pen!.frame(path,f,4));
  assert.equal(outline(oval).filter(([op])=>op==="Z").length,2);
  const child={...frame,topicDepth:1,branch:0};
  const first=paintedItem(a.palette!,"mindmap",child),second=paintedItem(a.palette!,"mindmap",{...child,branch:1});
  assert.equal(first.kind,"box");assert.equal(second.kind,"box");
  assert.notEqual(first.fill,second.fill);
  assert.equal(first.hatchInk,undefined);
  const underlined=paintedItem(b.palette!,"mindmap",child);
  assert.equal(underlined.kind,"box");assert.equal(underlined.strokeWidth,0);assert.ok(underlined.mark);
  const leaf=paintedItem(b.palette!,"mindmap",{...child,topicDepth:2});
  assert.equal(leaf.kind,"box");assert.equal(leaf.strokeWidth,0);assert.equal(leaf.mark,undefined);
  const points=[at,{x:132,y:25}],line={kind:"path",points,color:"#123456",width:2,arrow:"both",
    arrows:connectorArrows(points,2,"both")} as const;
  for(const [theme,n] of [[a,3],[b,6]] as const){
    const route=paintedItem(theme.palette!,"connector",line);
    assert.equal(route.kind,"path");
    assert.deepEqual(route.arrows?.heads.map(head=>head.length),[n,n]);
    assert.deepEqual(route.arrows?.heads.map(head=>head[0]),points);
    const custom=paintedItem(theme.palette!,"connector",{...line,arrowhead:"diamond"});
    assert.equal(custom.kind,"path");assert.equal(custom.arrows?.heads[0].length,4);
    assert.equal(paintedItem(theme.palette!,"connector",line),route);
  }
  assert.equal(frame.fill,"#3657a0");
});

test("both pens circle calendar entries, keep today visible and follow edited dates at both detail levels",()=>{
  const calendar={...createCalendar(at,"2027-04"),width:375,height:278,entries:{"2027-04-24":"换书日"}};
  for(const id of ["fineline","manuscript"]){
    const p=drawingTheme(id).palette!;
    for(const zoom of [1,4,Infinity]){
      const layout=calendarLayout(calendar),cells=layout(zoom,"2027-04-23");
      const circles=(items:ReturnType<typeof layout>)=>items.filter(i=>i.kind==="text"&&i.calendarDate&&
        paintedItem(p,"calendar",i).mark).map(i=>i.kind==="text"&&i.text);
      assert.deepEqual(circles(cells),["24"]);
      if(zoom===Infinity){
        const caption=(s:string)=>cells.find(i=>i.kind==="text"&&i.text===s)!;
        const day=paintedItem(p,"calendar",caption("17")),event=paintedItem(p,"calendar",caption("24"));
        const note=caption("换书日");
        assert.ok(day.kind==="text"&&event.kind==="text"&&note.kind==="text");
        assert.equal(day.at.x,event.at.x);
        assert.ok(day.size>18&&event.at.y+event.size/2<note.at.y-note.size/2);
      }
      assert.deepEqual(circles(layout(zoom,"2027-04-24")),[]);
      assert.deepEqual(circles(calendarLayout({...calendar,entries:{"2027-04-12":"新安排"}})(zoom,"2027-04-23")),["12"]);
    }
  }
});

test("handwritten cards keep custom fonts and dense code runs intact",()=>{
  for(const id of ["fineline","manuscript"]){
    const p=drawingTheme(id).palette!;
    const card=newCard("markdown",at,"# 标题\n- Plan 09:30");
    const scene=buildScene({...demo,objects:{[card.id]:card},order:[card.id]});
    const text=scene[0].items.find(i=>i.kind==="cardText")!;
    assert.equal(text.kind,"cardText");
    const styled=paintedItem(p,"card",text);
    assert.equal(styled.kind,"cardText");
    assert.ok(styled.mark);
    assert.equal(styled.layout.glyphs.length,text.layout.glyphs.length);
    const custom={...text,box:{...text.box,content:{...text.box.content,fontFamily:"arial" as const}}};
    assert.strictEqual(paintedItem(p,"card",custom),custom);
    setDefaultFont("kaiti");
    try{assert.strictEqual(paintedItem(p,"card",text),text);}finally{setDefaultFont("system-sans");}
    assert.ok(paintedItem(p,"card",text).mark);
  }
});

test("stroke commands have bounded complexity, retain joins and never depend on the camera or position",()=>{
  const frame:Frame={kind:"box",shape:"rect",radius:12,box:{at,width:120,height:60,rotation:0},fill:"#ffeedd",stroke:"#d47338"};
  const draw=(item:Frame,id="same")=>record(path=>pen.frame(path,item,penVariant(id)));
  for(const shape of ["rect","diamond","triangle"] as const){
    const item={...frame,shape},commands=draw(item);
    assert.deepEqual(draw({...item,box:{...frame.box,at:{x:-430,y:765},rotation:1.4}}),commands);
    assert.notDeepEqual(draw(item,"other"),commands);
    assert.equal(draw({...item,box:{...item.box,width:100000}}).length,commands.length);
    assert.equal(commands.filter(([op])=>op==="Z").length,2);
  }
  const points=[{x:0,y:0},{x:50,y:0},{x:50,y:130}];
  const line={kind:"path",points,width:2,color:"#222222",arrow:"end"} as const;
  const commands=record(path=>pen.line(path,line,1));
  assert.deepEqual(commands[0],["M",0,0]);
  assert.deepEqual(commands[1].slice(-2),[50,0]);
  assert.deepEqual(commands.at(-1)?.slice(-2),[50,130]);
  const dashed=record(path=>pen.line(path,{...line,linePattern:"dashed"},1));
  assert.equal(dashed.length,commands.length/2);
  const route=Array.from({length:9},(_,i)=>({x:50*Math.floor(i/2),y:30*Math.ceil(i/2)}));
  const turns=record(path=>pen.line(path,{...line,points:route},1));
  assert.deepEqual(turns.slice(0,route.length).map(cmd=>cmd.slice(-2)),route.map(p=>[p.x,p.y]));
  const curve=record(path=>pen.line(path,{...line,points:route,sampled:true},1));
  assert.deepEqual(curve.at(-1)?.slice(-2),[200,120]);
  assert.notDeepEqual(curve[1].slice(-2),[0,30]);
});

test("hand lettering respects fixed faces, code and custom workspace defaults",()=>{
  assert.ok(lettering(pen));
  assert.equal(lettering(pen,"system-sans"),undefined);
  assert.equal(lettering(pen,"arial"),undefined);
  const code="400 16px Consolas, monospace";
  assert.equal(letteredFont(code,lettering(pen)),code);
  setDefaultFont("kaiti");
  try{assert.equal(lettering(pen),undefined);}finally{setDefaultFont("system-sans");}
});

test("both handwritten styles draw restrained arrow sides with fixed tips and distinct lettering",()=>{
  const points=[at,{x:130,y:25}],arrows=connectorArrows(points,2,"both")!;
  const line={kind:"path",points,arrows,width:2,color:"#222222",arrow:"both"} as const;
  for(const [id,hand] of [["sketch","draft"],["marker","journal"]]){
    const style=drawingTheme(id).pen!;
    assert.equal(style.handwriting,hand);
    const trace=()=>record(p=>style.heads!(p,line,12));
    const heads=trace();
    assert.deepEqual(heads,trace());
    assert.deepEqual(heads.filter(([op])=>op==="M"),points.map(({x,y})=>["M",x,y]));
    assert.equal(heads.filter(([op])=>op==="C").length,6);
    assert.equal(heads.filter(([op])=>op==="Z").length,2);
  }
  assert.equal(drawingTheme("ink").pen?.handwriting,undefined);
});

test("camera moves reuse paths across canvas views and the overview bypasses the pen",t=>{
  let created=0;
  class TestPath{
    constructor(){created++;}
    closePath(){} moveTo(){} lineTo(){} bezierCurveTo(){}
  }
  Object.defineProperty(globalThis,"Path2D",{configurable:true,value:TestPath});
  t.after(()=>{Reflect.deleteProperty(globalThis,"Path2D");});
  const ctx=new Proxy({createPattern:null,measureText:()=>({width:16})},{get:(obj,key)=>key in obj?Reflect.get(obj,key):()=>{}});
  function view(){
    const v=new CanvasView({getContext:()=>ctx} as unknown as HTMLCanvasElement,{background:"none",overviewDetail:true});
    v.size(1400,900,1);return v;
  }
  const scene=buildScene(demo),v=view();
  v.draw(scene,{zoom:1,offset:{x:420,y:300}});
  v.setDrawingTheme("sketch");
  v.draw(scene,{zoom:.1,offset:at});
  assert.equal(created,0);
  v.draw(scene,{zoom:1,offset:{x:420,y:300}});
  const first=created;
  assert.ok(first>3);
  const other=view();other.setDrawingTheme("sketch");
  for(let i=0;i<20;i++)other.draw(scene,{zoom:1+i*.01,offset:{x:430+i,y:300-i}});
  assert.equal(created,first);
  for(const {id,palette} of drawingThemes){
    v.setDrawingTheme(id);
    if(palette)assert.equal(v.backgroundColor,palette.paper);
    v.draw(scene,{zoom:1,offset:{x:420,y:300}});
    const count:number=created;
    other.setDrawingTheme(id);
    other.draw(scene,{zoom:1.1,offset:{x:430,y:290}});
    assert.equal(created,count,id);
  }
});
