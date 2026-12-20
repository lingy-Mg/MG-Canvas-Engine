/** JS work only. Count Canvas calls without measuring browser rasterization. */
import {createHistory,dispatch} from "../core/history.ts";
import type {TableObject} from "../core/table.ts";
import {cellRange,changeCells,pasteCells} from "../features/table.ts";
import {buildScene} from "../scene/board.ts";
import {CanvasView} from "../renderers/canvas2d/canvas.ts";

const table:TableObject={id:"grid",kind:"table",at:{x:0,y:0},rotation:0,width:14400,height:4800,
  cells:Array.from({length:100},(_,r)=>Array.from({length:100},(_,c)=>({text:"项目 "+r+" / "+c})))};
let history=createHistory({schemaVersion:6,id:"table-bench",theme:"light",objects:{grid:table},order:["grid"],assets:{}});
let labels=0;
const noop=()=>{};
const context={beginPath:noop,rect:noop,moveTo:noop,lineTo:noop,stroke:noop,clearRect:noop,fillRect:noop,
  setTransform:noop,save:noop,restore:noop,translate:noop,rotate:noop,clip:noop,fillText(){labels++;},
  measureText:()=>({width:16})};
const view=new CanvasView({getContext:()=>context} as unknown as HTMLCanvasElement,{transparentBackground:true,overviewDetail:true});
view.size(1280,720,1);
const camera={offset:{x:-6070,y:-2040},zoom:1},at={row:45,col:45};
const measure=(run:(i:number)=>void,count=15)=>{
  const times:number[]=[];
  for(let i=0;i<count+3;i++){
    const start=performance.now();run(i);
    if(i>=3)times.push(performance.now()-start);
  }
  return +times.sort((a,b)=>a-b)[Math.floor(count/2)].toFixed(3);
};
let scene=buildScene(history.doc);
const pan=measure(i=>{
  labels=0;
  view.draw(scene,{...camera,offset:{...camera.offset,x:camera.offset.x-i*18}});
});
const labelsPerFrame=labels;
const edit=measure(i=>{
  const original=history.doc.objects.grid as TableObject;
  const value=changeCells(original,cellRange(at),cell=>({...cell,text:"调整 "+i}));
  history=dispatch(history,{label:"修改单元格",patches:[{op:"putObject",value}]}).state;
  scene=buildScene(history.doc);
  view.draw(scene,camera);
});
const paste=measure(i=>{pasteCells(table,at,"批次 "+i+"\t2\n复核\t3");},101);
console.log({node:process.version,cells:10000,viewport:"1280 × 720",labelsPerFrame,
  medianMs:{pan,editAndDraw:edit,paste2x2Plan:paste}});
