import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {assertDocument,contentVersion} from "../core/document.ts";
import type {BoardDocument} from "../core/document.ts";
import {MAX_CELL_TEXT} from "../core/table.ts";
import type {TableObject} from "../core/table.ts";
import {cellAppearance,cellAt,cellRange,changeCells,copyCells,createTable,editTableAxis,formatCells,pasteCells,rangeAppearance,rangeBox} from "../features/table.ts";
import {hitTableDivider,resizeTableBand,sizeTableBands,tableGrid} from "../features/table-geometry.ts";
import {clearTableFormatting,fillTableRange,fitTableBands,moveTableBands,sortTableRows} from "../features/table-arrange.ts";
import {localToWorld} from "../core/geometry.ts";
import {CanvasView} from "../renderers/canvas2d/canvas.ts";
import {captureClipboard,decodeClipboard,encodeClipboard,pasteClipboard} from "../features/clipboard.ts";
import {AssetVault} from "../features/image-assets.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {contrastRatio,standaloneInk,canvasThemes} from "../platform/theme.ts";
import {buildScene,hitTest} from "../scene/board.ts";
import {tablePrimitives} from "../scene/table-layout.ts";
import {EditorSession} from "../session/editor.ts";

const empty:BoardDocument={id:"table-test",schemaVersion:1,objects:{},order:[],assets:{},theme:"light"};
const camera={zoom:1,offset:{x:0,y:0}},a={row:0,col:0},b={row:1,col:1};
const fresh=()=>createTable({x:10.2,y:20.8});
const native=(table:TableObject):BoardDocument=>({...empty,schemaVersion:6,objects:{[table.id]:table},order:[table.id]});
const asTable=(e:EditorSession,id:string)=>e.doc.objects[id] as TableObject;
const put=(e:EditorSession,t:TableObject)=>e.commitEdit({label:"表格",patches:[{op:"putObject",value:t}]},e.generation,[t.id]);

test("sorting uses numeric values and natural text order, preserving records, weights, ties and optional headers",()=>{
  const original=pasteCells(fresh(),a,"任务\t数量\n项目10\t2\n待定\t \n项目3\t-3.5\n项目2\t02\n项目9\t10")!;
  const table={...formatCells(original,cellRange(b),{background:"#ffeedd"}),rowWeights:[1,2,3,4,5,6]};
  const sorted=sortTableRows(table,1,"asc",true);
  assert.deepEqual(sorted.rowWeights,[1,4,2,5,6,3]);
  assert.deepEqual(sorted.cells,[0,3,1,4,5,2].map(i=>table.cells[i]));
  assert.equal(sorted.cells[2],table.cells[1]);
  assert.equal(sortTableRows(sorted,1,"asc",true),sorted);
  assert.deepEqual(sortTableRows(sorted,1,"desc",true).rowWeights,[1,6,2,5,4,3]);
  assert.deepEqual(sortTableRows(table,1,"asc",false).rowWeights,[4,2,5,6,1,3]);
  assert.deepEqual(sortTableRows(table,0,"asc",true).cells.map(r=>r[0].text).filter(v=>v.startsWith("项目")),
    ["项目2","项目3","项目9","项目10"]);
  assert.equal(sortTableRows(table,2,"asc",true),table);
  const e=new EditorSession(native(table),camera);
  assert.ok(put(e,sorted));assert.equal(e.history.past.length,1);
  assert.ok(!put(e,sorted));assert.equal(e.history.past.length,1);
  assert.deepEqual(decodeProject(encodeProject(e.doc,new AssetVault())).document,native(sorted));
  e.undo();assert.deepEqual(asTable(e,table.id),table);
  e.redo();assert.deepEqual(asTable(e,table.id),sorted);
});

test("batch axis operations respect reversed selections, dimensions and table limits",()=>{
  const t={...exampleGrid(),rowWeights:[34,46,48,56],columnWeights:[95,100,129]};
  const selected=cellRange(a,b);
  const rows=moveTableBands(t,"row",selected,1);
  assert.deepEqual(rows.rowWeights,[48,34,46,56]);
  assert.deepEqual(rows.cells,[t.cells[2],t.cells[0],t.cells[1],t.cells[3]]);
  const cols=moveTableBands(t,"col",selected,1);
  assert.deepEqual(cols.columnWeights,[129,95,100]);assert.equal(cols.cells[1][2],t.cells[1][1]);
  assert.deepEqual(moveTableBands(cols,"col",cellRange({row:1,col:2},b),-1),t);
  assert.equal(moveTableBands(t,"row",selected,-1),t);
  for(const axis of ["row","col"] as const){
    const added=editTableAxis(t,axis,1,false,2)!;
    assert.deepEqual(editTableAxis(added,axis,1,true,2),t);
    for(const count of [0,-1,1.5,256])assert.equal(editTableAxis(t,axis,0,false,count),undefined);
    assert.equal(editTableAxis(t,axis,0,true,axis==="row"?4:3),undefined);
  }
  const equal=sizeTableBands(t,"row",1,2);
  assert.deepEqual(equal.rowWeights,[34,47,47,56]);assert.equal(equal.height,t.height);
  assert.equal(sizeTableBands(equal,"row",1,2),equal);
  assert.equal(sizeTableBands(t,"col",0,8),t);
  assert.equal(sizeTableBands(t,"row",0,1,()=>NaN),t);
});

test("fill and formatting reset keep independent destination styles and table defaults",()=>{
  const source=pasteCells(fresh(),a,"甲\t乙\n丙\t丁")!;
  const table=formatCells({...source,style:{italic:true}},cellRange(b),{fontSize:32});
  const down=fillTableRange(table,cellRange(a,b),"row");
  assert.deepEqual(down.cells[1],[{text:"甲"},{text:"乙",style:{fontSize:32}}]);
  assert.equal(down.cells[0],table.cells[0]);assert.equal(fillTableRange(down,cellRange(b,a),"row"),down);
  const right=fillTableRange(table,cellRange(b,a),"col");
  assert.equal(right.cells[1][1].text,"丙");assert.equal(right.cells[1][1].style,table.cells[1][1].style);
  assert.equal(fillTableRange(table,cellRange(b),"row"),table);
  assert.deepEqual(clearTableFormatting(table,cellRange(b)),{...source,style:table.style});
  assert.deepEqual(clearTableFormatting(table),source);
  assert.equal(clearTableFormatting(source),source);
});

test("auto-fit follows wrapped text, explicit lines and inherited fonts, holding the rotated grid origin",()=>{
  const source=pasteCells(fresh(),a,'列名\t备注\n"第一行\n第二行"\t'+"长".repeat(48))!;
  const table={...formatCells(source,cellRange(b),{fontSize:30}),rotation:Math.PI/3};
  const wider=fitTableBands(table,"col",cellRange(b));
  assert.deepEqual(wider.columnWeights,[154,640]);
  assert.equal(wider.cells,table.cells);assert.equal(fitTableBands(wider,"col",cellRange(b)),wider);
  const fitted=fitTableBands(wider,"row");
  assert.equal(fitted.rowWeights![0],32);
  assert.ok(fitted.rowWeights![1]>=3*30*1.4+8);
  assert.equal(fitTableBands(fitted,"row"),fitted);
  for(const next of [wider,editTableAxis(table,"row",1,false,2)!,pasteCells(table,b,"1\t2\n3\t4")!]){
    const before=localToWorld({x:0,y:0},table),after=localToWorld({x:0,y:0},next);
    assert.ok(Math.abs(before.x-after.x)<=.51&&Math.abs(before.y-after.y)<=.51);
    assertDocument(native(next));
  }
  const inherited=fitTableBands({...source,style:{fontSize:20}},"row",cellRange(a));
  assert.deepEqual(inherited.rowWeights,[36,44]);
  const fractional=fitTableBands({...source,width:289},"col",cellRange(a));
  assert.equal(fractional.columnWeights![1],144.5);
  assert.equal(fitTableBands(fractional,"col",cellRange(a)),fractional);
});

test("small pastes and history share owned rows only, including during a column resize",()=>{
  const original=pasteCells(fresh(),a,"甲\t乙\n丙\t丁\n戊\t己")!,e=new EditorSession(native(original),camera);
  const t=asTable(e,original.id),next=pasteCells(t,b,"新值")!;
  assert.equal(next.cells[0],t.cells[0]);assert.equal(next.cells[2],t.cells[2]);
  assert.equal(pasteCells(next,b,"新值"),next);
  assert.ok(put(e,next));
  const saved=asTable(e,t.id);
  assert.equal(saved.cells[0],t.cells[0]);assert.equal(saved.cells[2],t.cells[2]);
  assert.notEqual(saved.cells[1],next.cells[1]);assert.ok(Object.isFrozen(saved.cells[1][1]));
  const injected={text:"外部输入",style:{fontSize:18}};
  const cells=[Object.freeze([injected,t.cells[0][1]]),...saved.cells.slice(1)];
  assert.ok(put(e,{...saved,cells}));injected.style.fontSize=100;
  const safe=asTable(e,t.id);
  assert.equal(safe.cells[0][0].style!.fontSize,18);
  assert.ok(!put(e,{...safe,cells:[...safe.cells,[{text:""}]]}));
  assert.equal(asTable(e,t.id),safe);
  const resized=resizeTableBand(safe,{axis:"col",index:1},24);
  assert.ok(put(e,resized));assert.equal(asTable(e,t.id).cells,safe.cells);
  e.undo();e.undo();assert.equal(asTable(e,t.id),saved);
});

test("a clipped, rotated table lays out only visible cells and still exports all cells",()=>{
  let reads=0;
  const cells=Array.from({length:100},(_,r)=>Array.from({length:100},(_,c)=>({
    get text(){reads++;return r+"-"+c;},style:{background:"#fedcba"}
  })));
  const table={...fresh(),width:10000,height:5000,rotation:Math.PI/2,cells};
  const scene=buildScene(native(table));
  const at=localToWorld({x:7050,y:1125},table);
  assert.equal(hitTest(scene,at,0),table.id);assert.equal(reads,0);
  const labels:string[]=[],fills:string[]=[];
  const methods={fillStyle:"",fillText(text:string){labels.push(text);},fillRect(){fills.push(this.fillStyle);},
    measureText(){return {width:24};}};
  const ctx=new Proxy(methods,{get:(target,key)=>Reflect.get(target,key)??(()=>{})});
  const view=new CanvasView({getContext:()=>ctx} as unknown as HTMLCanvasElement,{transparentBackground:true,overviewDetail:true});
  view.size(120,150,2);
  const pose={offset:{x:60-at.x,y:75-at.y},zoom:1};
  view.draw(scene,pose);
  assert.ok(labels.includes("22-70"));assert.ok(labels.length<=12&&reads<50);
  assert.equal(fills.filter(fill=>fill==="#fedcba").length,3);
  labels.length=0;
  view.draw(scene,pose,[],undefined,undefined,{objectId:table.id,cell:{row:22,col:70}});
  assert.ok(!labels.includes("22-70")&&labels.includes("22-71"));
  const full=scene[0].items;
  assert.equal(full.length,10001);assert.equal(scene[0].items,full);
  assert.ok(full[0].kind==="tableGrid"&&full[0].backgrounds.length===100);
});

test("merged background runs honor transparent overrides and wrapping follows font and width changes",()=>{
  const table=formatCells(exampleGrid(),undefined,{background:"#334455"});
  const gap=formatCells(table,cellRange(b),{background:"transparent"});
  const [grid]=tablePrimitives(gap);
  assert.ok(grid.kind==="tableGrid");
  assert.deepEqual(grid.backgrounds.map(fill=>fill.box.width),[324,108,108,324,324]);
  const [printGrid]=tablePrimitives(gap,undefined,0,"cells");
  assert.ok(printGrid.kind==="tableGrid");
  assert.deepEqual(printGrid.backgrounds.map(fill=>fill.box.width),Array(11).fill(108));
  const first=(t:TableObject)=>{
    const item=tablePrimitives(t)[1];assert.ok(item.kind==="textBlock");return item.lines;
  };
  const lines=first(table);
  assert.equal(first({...table,at:{x:234,y:52}}),lines);
  assert.notEqual(first({...table,width:42}),lines);
  assert.ok(first(formatCells(table,undefined,{fontSize:128})).length>lines.length);
});

function exampleGrid(){
  const texts=[["123","123","123"],["123","123",""],["","","651321"],["","","123123123"]];
  const table={...fresh(),width:324,height:184,cells:texts.map(row=>row.map(text=>({text})))};
  return formatCells(table,cellRange(b),{background:"#cbe2f7"});
}

test("middle and outside dividers share geometry with text, grid strokes, selection, clipboard and saved v6 boards",()=>{
  const old=exampleGrid(),table=([
    {axis:"row",index:1,delta:23},{axis:"col",index:1,delta:42},
    {axis:"row",index:3,delta:17},{axis:"col",index:2,delta:-19},
  ] as const).reduce((t,step)=>resizeTableBand(t,step,step.delta),old);
  assert.deepEqual(tableGrid(old),{rowEdges:[0,46,92,138,184],columnEdges:[0,108,216,324]});
  const edges={rowEdges:[0,46,115,161,224],columnEdges:[0,108,258,347]};
  assert.deepEqual(tableGrid(table),edges);assert.equal(table.cells,old.cells);
  assert.equal(table.at,old.at);
  const {rowEdges,columnEdges}=edges;
  for(let r=0;r<4;r++)for(let c=0;c<3;c++){
    const x=table.at.x+columnEdges[c],y=table.at.y+rowEdges[r],at={row:r,col:c};
    const width=columnEdges[c+1]-columnEdges[c],height=rowEdges[r+1]-rowEdges[r];
    assert.deepEqual(rangeBox(table,cellRange(at)),{at:{x,y},width,height,rotation:0});
    assert.deepEqual(cellAt(table,{x,y}),at);
    assert.deepEqual(hitTableDivider(table,{x:x+width/2,y:y+height},5),{axis:"row",index:r});
    assert.deepEqual(hitTableDivider(table,{x:x+width,y:y+height/2},5),{axis:"col",index:c});
    assert.equal(hitTableDivider(table,{x:x+width/2,y:y+height/2},9),undefined);
  }
  const [grid,...labels]=tablePrimitives(table);
  assert.ok(grid.kind==="tableGrid");assert.deepEqual(grid.rowEdges,rowEdges);assert.deepEqual(grid.columnEdges,columnEdges);
  assert.deepEqual(grid.backgrounds,[{box:rangeBox(table,cellRange(b)),color:"#cbe2f7"}]);
  for(const label of labels){
    assert.ok(label.kind==="textBlock"&&label.cell);
    const box=rangeBox(table,cellRange(label.cell));
    assert.equal(label.lines.join(""),table.cells[label.cell.row][label.cell.col].text);
    assert.ok(label.box.at.x>=box.at.x&&label.box.at.x+label.box.width<=box.at.x+box.width);
    assert.ok(label.box.at.y>=box.at.y&&label.box.at.y+label.box.height<=box.at.y+box.height);
  }
  const plus=editTableAxis(editTableAxis(table,"col",1)!,"row",4)!;
  assert.deepEqual(plus.columnWeights,[108,150,150,89]);assert.deepEqual(plus.rowWeights,[46,69,46,63,63]);
  assert.deepEqual(editTableAxis(editTableAxis(plus,"row",4,true)!,"col",1,true),table);
  const pasted=pasteCells(table,{row:3,col:2},"甲\t乙\n丙\t丁")!;
  assert.deepEqual(pasted.rowWeights,[46,69,46,63,63]);assert.deepEqual(pasted.columnWeights,[108,150,89,89]);
  assert.equal(pasted.cells[2][2],table.cells[2][2]);
  const vault=new AssetVault(),project=decodeProject(encodeProject(native(table),vault));
  assert.deepEqual(project.document,native(table));
  const fragment=captureClipboard(project.document,[table.id],vault)!,target=new EditorSession(empty,camera);
  assert.ok(pasteClipboard(target,vault,decodeClipboard(encodeClipboard(fragment))!));
  assert.deepEqual(tableGrid(asTable(target,target.selection!)),edges);
  for(const bad of [{rowWeights:[1,2]},{columnWeights:[0,1,2]},{columnWeights:[1,Infinity,2]},{rowWeights:[1,2,3,-1]}])
    assert.throws(()=>assertDocument(native({...old,...bad})));
  const clamped=resizeTableBand(table,{axis:"col",index:1},-999);
  assert.deepEqual(clamped.columnWeights,[108,32,89]);
  assert.equal(resizeTableBand(clamped,{axis:"col",index:1},-1),clamped);
});

test("divider previews use screen travel at the current zoom and commit once on release",()=>{
  for(const zoom of [.5,1,2]){
    const original=exampleGrid(),e=new EditorSession(native(original),{offset:{x:133,y:-92},zoom});
    const t=asTable(e,original.id),start={x:100,y:200};
    const handle={id:t.id,divider:{axis:"row",index:1}} as const;
    const middle={...start,y:start.y+12*zoom},end={...start,y:start.y+31*zoom};
    e.down(1,"mouse",start,t.id,false,false,handle);e.move(1,middle);e.move(1,end);
    assert.equal(e.selection,t.id);assert.equal(e.resizingTableAxis,"row");assert.equal(asTable(e,t.id),t);
    assert.equal(e.history.past.length,0);assert.deepEqual((e.preview!.objects.get(t.id) as TableObject).rowWeights,[46,77,46,46]);
    e.move(1,start);assert.equal(e.preview,undefined);e.up(1,start);assert.equal(e.history.past.length,0);
    e.down(1,"mouse",start,t.id,false,false,handle);e.move(1,end);e.pointerCancelled(1);
    assert.equal(e.history.past.length,0);assert.equal(asTable(e,t.id),t);
    e.down(1,"mouse",start,t.id,false,false,handle);e.move(1,middle);e.up(1,end);
    assert.equal(e.history.past.length,1);const changed=asTable(e,t.id);assert.equal(changed.height,t.height+31);
    e.undo();assert.equal(asTable(e,t.id),t);e.redo();assert.equal(asTable(e,t.id),changed);
    const corner={id:t.id,corner:"se",lockRatio:false} as const;
    const x2={x:start.x+changed.width*zoom,y:start.y+changed.height*zoom};
    e.down(1,"mouse",start,t.id,false,false,corner);e.up(1,x2);
    assert.deepEqual(tableGrid(asTable(e,t.id)).rowEdges,tableGrid(changed).rowEdges.map(n=>2*n));
    e.undo();assert.equal(asTable(e,t.id),changed);
    e.down(1,"touch",start,t.id,false,false,handle);e.move(1,end);e.down(2,"touch",middle,undefined,true);
    assert.equal(e.preview,undefined);e.up(2,middle);e.up(1,end);assert.equal(asTable(e,t.id),changed);
  }
});

test("inserting and deleting grid bands preserves cell contents, styling and physical cell dimensions",()=>{
  const base=pasteCells(fresh(),a,'项目\t日期\n"复核\n意见"\t完成')!;
  const table=formatCells(base,cellRange(b),{italic:true,fontSize:22,align:"right"});
  const rows=editTableAxis(table,"row",0)!,cols=editTableAxis(rows,"col",1)!;
  assert.deepEqual(cols.cells.map(row=>row.map(c=>c.text)),[["","",""],["项目","","日期"],["复核\n意见","","完成"]]);
  assert.equal(cols.cells[2][2],table.cells[1][1]);assert.deepEqual([cols.width,cols.height],[462,132]);
  const restored=editTableAxis(editTableAxis(cols,"row",0,true)!,"col",1,true);
  assert.deepEqual(restored,table);
  const single=editTableAxis(editTableAxis(table,"row",1,true)!,"col",1,true)!;
  assert.equal(editTableAxis(single,"row",0,true),undefined);assert.equal(editTableAxis(single,"col",0,true),undefined);
  assert.deepEqual(table.at,{x:10,y:21});assert.deepEqual(cellAt(table,{x:200,y:90}),b);
  assert.deepEqual(rangeBox(table,cellRange(b)).at,{x:164,y:65});
  const scene=buildScene(native(table));assert.equal(hitTest(scene,{x:319,y:100},0),undefined);
  assert.equal(hitTest(scene,{x:200,y:90},0),table.id);
});

test("whole table and rectangular formatting, automatic theme ink and portable TSV/format clipboard",()=>{
  const table=formatCells(fresh(),undefined,{fontFamily:"simsun",fontWeight:700,align:"center"});
  assert.equal(formatCells(table,cellRange(a),{fontWeight:700}),table);
  assert.equal(formatCells(table,undefined,{fontSize:16}),table);
  const column=cellRange({row:1,col:0},a);
  const styled=formatCells(table,column,{background:"#edf2ff",italic:true,strike:true,fontSize:22});
  const filled=changeCells(styled,cellRange(a),c=>({...c,text:'一\t二\n"三"'}));
  assert.equal(rangeAppearance(filled).italic,false);assert.equal(rangeAppearance(filled,column).italic,true);
  assert.equal(rangeAppearance(filled).fontWeight,700);
  assert.deepEqual(filled.cells[0][1].style,undefined);
  assert.equal(cellAppearance(filled,filled.cells[1][0]).fontFamily,"simsun");
  const whole=formatCells(filled,undefined,{fontSize:14});
  assert.equal(cellAppearance(whole,whole.cells[1][0]).fontSize,14);
  const {plain,formatted}=copyCells(filled,column);
  const dest=pasteCells(fresh(),b,plain,formatted)!;
  assert.equal(dest.cells.length,3);assert.deepEqual(cellAppearance(dest,dest.cells[1][1]),cellAppearance(filled,filled.cells[0][0]));
  assert.equal(dest.cells[1][1].text,filled.cells[0][0].text);
  assert.equal(pasteCells(fresh(),a,plain)!.cells[0][0].text,filled.cells[0][0].text);
  assert.equal(pasteCells(fresh(),a,'"原样粘贴')!.cells[0][0].text,'"原样粘贴');
  for(const theme of ["light","dark"] as const){
    const ink=standaloneInk(cellAppearance(table,table.cells[0][0]),theme);
    assert.ok(contrastRatio(ink,canvasThemes[theme].table)!>=4.5);
  }
  assert.equal(pasteCells(table,a,"x".repeat(MAX_CELL_TEXT+1)),undefined);
  assert.equal(pasteCells(table,a,"x\t".repeat(256)+"x"),undefined);
});

test("legacy and grouped boards round trip with and without tables, including complete-object clipboard and undo",()=>{
  for(const fixture of ["M5V-Drag-Alignment","M5X-Flow-Groups"]){
    const old=decodeProject(readFileSync(new URL("../docs/fixtures/"+fixture+".mgcanvas",import.meta.url),"utf8"));
    const vault=new AssetVault(old.assets),e=new EditorSession(old.document,camera);
    assert.deepEqual(decodeProject(encodeProject(e.doc,vault)).document,old.document);
    const t=pasteCells(fresh(),a,"保留中文")!;
    assert.ok(put(e,t));assert.equal(e.doc.schemaVersion,6);
    assert.deepEqual(e.doc.flowGroups?.members,old.document.flowGroups?.members);
    const copied=captureClipboard(e.doc,e.doc.order,vault)!;
    const target=new EditorSession(empty,camera);
    assert.ok(pasteClipboard(target,new AssetVault(),decodeClipboard(encodeClipboard(copied))!));
    const copy=Object.values(target.doc.objects).find(i=>i.kind==="table")!;
    assert.notEqual(copy.id,t.id);assert.deepEqual(copy.cells,t.cells);
    assert.deepEqual(decodeProject(encodeProject(e.doc,vault)).document,structuredClone(e.doc));
    e.undo();assert.deepEqual(e.doc,old.document);e.redo();assert.deepEqual(asTable(e,t.id).cells,t.cells);
    assert.ok(e.commitEdit({label:"删除",patches:[{op:"removeObject",id:t.id}]},e.generation));
    assert.deepEqual(structuredClone(e.doc),structuredClone(old.document));
  }
});

test("table drags, opposite-corner resize, cancellation, locking and validation use normal editor transactions",()=>{
  const t=fresh(),e=new EditorSession(native(t),camera);
  e.select(t.id);e.down(1,"mouse",{x:80,y:50},t.id,false);e.move(1,{x:100,y:75});e.up(1,{x:100,y:75});
  const moved=asTable(e,t.id);assert.deepEqual(moved.at,{x:30,y:46});assert.deepEqual(moved.cells,t.cells);
  const se={x:moved.at.x+moved.width,y:moved.at.y+moved.height},to={x:se.x+64,y:se.y+24};
  const handle={id:t.id,corner:"se" as const,lockRatio:false};
  e.down(2,"mouse",se,t.id,false,false,handle);e.move(2,to);e.pointerCancelled(2);
  assert.equal(asTable(e,t.id),moved);
  e.down(3,"mouse",se,t.id,false,false,handle);e.move(3,to);e.up(3,to);
  assert.equal(asTable(e,t.id).width,372);e.undo();assert.equal(asTable(e,t.id),moved);e.redo();
  e.setLayerLocks([t.id],true);assert.equal(put(e,formatCells(t,undefined,{fontSize:28})),false);e.setLayerLocks([t.id],false);
  const current=asTable(e,t.id);assert.equal(put(e,{...current,rotation:Infinity}),false);assert.equal(asTable(e,t.id),current);
  for(const cells of [[],[[]],[[{text:"好"}],[]],[[{text:"",style:{bogus:1}}]],[[{text:"",style:{fontSize:Infinity}}]]]){
    assert.throws(()=>assertDocument({...native(t),objects:{[t.id]:{...t,cells}}}));
  }
  assert.throws(()=>assertDocument({...native(t),schemaVersion:1}));assert.equal(contentVersion([t]),6);
});
