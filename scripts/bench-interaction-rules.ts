/** Time planning separately from session history, full validation, geometry and drawing. */
import assert from "node:assert/strict";
import type {BoardDocument,BoardObject,ShapeObject} from "../core/document.ts";
import {controlWrites,lookup,transactionFor} from "../features/interaction-edits.ts";
import {watchRules} from "../features/interaction-rules.ts";
import {activateProgram,contextFor} from "../features/interaction-programs.ts";
import {compileScript} from "../features/interaction-script.ts";
function rect(id:string):ShapeObject{
  return {id,kind:"shape",at:{x:0,y:0},width:120,height:44,shape:"rect",label:id,rotation:0,cornerRadius:5,stroke:"#556677",fill:"#FFFFFF"};
}
const samples=Number(process.argv[2]??1000);
assert(Number.isInteger(samples)&&samples>0);
for(const count of [0,1000,10000]){
  const objects:Record<string,BoardObject>={source:{...rect("source"),interaction:{version:1,kind:"switch",value:"false"}},out:rect("out"),plain:rect("plain")};
  // Ten actions per unrelated rule owner. A large board must not scan them during a targeted change.
  for(let i=0;i<count/10;i++)objects["other"+i]={...rect("other"+i),interaction:{version:1,kind:"switch",value:"false",
    effects:Array.from({length:10},()=>({field:"text",value:"忽略",target:{id:"out"}}))}};
  for(const script of [false,true]){
    const c=objects.source.interaction!;
    const control:BoardObject={...rect("box"),interaction:{version:1,kind:"checkbox",target:{id:"source"},field:"value",command:"toggle",
      ...(script?{trigger:"change",aliases:{result:{id:"out"}},script:'if event.value == "true" { content.set(result, "完成") }'}:
        {effects:[{field:"text",target:{id:"out"},value:"完成"}]})}};
    const doc:BoardDocument={id:"rules",theme:"paper",schemaVersion:9,objects:{...objects,box:control},order:[...Object.keys(objects),"box"],assets:{}};
    const get=lookup(doc),config=control.interaction!;
    const approved=script?new Map([["box",activateProgram(config,compileScript(config.script!,contextFor(config,get)))] ]):undefined;
    const start=performance.now(),plan=watchRules(doc,approved)!,init=performance.now()-start;
    const unrelated=transactionFor(get,[{target:{id:"plain"},field:"text",value:"无关编辑"}]);
    const times:number[]=[],idle:number[]=[];
    let runs=0;
    for(let n=-50;n<samples;n++){
      const a=performance.now(),unchanged=plan(doc,unrelated,undefined,()=>assert.fail("unexpected activation"));
      const b=performance.now(),root=transactionFor(get,controlWrites(get,"box")),result=plan(doc,root,undefined,()=>runs++);
      const end=performance.now();
      assert.equal(unchanged,unrelated);assert.equal(result.patches.length,2);assert.equal(c.value,"false");
      if(n>=0){times.push(end-b);idle.push(b-a);}
    }
    assert.equal(runs,samples+50);
    const p95=(values:number[])=>+values.sort((a,b)=>a-b)[Math.ceil(samples*.95)-1].toFixed(4);
    console.log(JSON.stringify({count,script,samples,initMs:+init.toFixed(2),unrelatedP95:p95(idle),planP95:p95(times)}));
  }
}
