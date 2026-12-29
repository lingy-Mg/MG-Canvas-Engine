/** Node-only diagnostics for active boards. Run from the repo root with
 * node scripts/bench-interaction-plans.ts [samples=30]. Excludes rendering,
 * worker startup, compilation, history publication and file I/O. */
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {bindCell} from "../core/binding-keys.ts";
import type {BoardDocument} from "../core/document.ts";
import type {Interaction,Reference} from "../core/interactions.ts";
import {planBoardOperations} from "../features/board-commands.ts";
import {lookup,transactionFor} from "../features/interaction-edits.ts";
import {watchRules} from "../features/interaction-rules.ts";
import {planCommands} from "../features/interaction-planner.ts";
import {contextFor} from "../features/interaction-programs.ts";
import {compileScript} from "../features/interaction-script.ts";
import {createTable} from "../features/table.ts";
import {decodeProject} from "../platform/project.ts";
import {EditorSession} from "../session/editor.ts";

const samples=Number(process.argv[2]??30);
assert.ok(Number.isSafeInteger(samples)&&samples>0);
const seed=decodeProject(readFileSync("docs/fixtures/Interaction-Tasks.mgcanvas","utf8")).document;
const session=(doc:BoardDocument)=>new EditorSession(doc,{zoom:1,offset:{x:0,y:0}});
const available=()=>true;
function measure(name:string,run:()=>unknown){
  const times:number[]=[];
  for(let i=0;i<samples+5;i++){
    const start=performance.now();
    run();
    if(i>=5)times.push(performance.now()-start);
  }
  times.sort((a,b)=>a-b);
  const ms=(p:number)=>Number(times[Math.ceil(samples*p)-1].toFixed(3));
  console.log(JSON.stringify({name,samples,p50:ms(.5),p95:ms(.95),max:ms(1)}));
}
function prepare(editor:EditorSession,aliases:Record<string,Reference>,script:string){
  const config:Interaction={version:2,kind:"button",command:"script",aliases,script};
  const program=compileScript(script,contextFor(config,lookup(editor.doc)),true);
  return ()=>planCommands(editor.doc,"handover",config,program,available,
    (tx,ops)=>planBoardOperations(editor,tx,ops));
}

function mirrors(){
  // Same 100 x 100 setup as bench-table-bindings, but change the shared task too.
  const keys=Array.from({length:100},(_,i)=>i);
  const table={...createTable({x:0,y:0}),id:"report",bindingKeys:{rows:keys,cols:keys,next:100},
    cells:keys.map(()=>keys.map(()=>({text:""})))};
  const links=table.cells.flatMap((row,i)=>row.map((_,j)=>({
    cell:bindCell(table,i,j),task:{id:"project",topicId:i||j?"device":"acceptance"},
    field:"owner" as const,both:true as const
  })));
  const e=session({...seed,schemaVersion:10,objects:{...seed.objects,
    report:{...table,interaction:{version:2,kind:"hotspot",links}}}});
  const doc=e.doc,rules=watchRules(doc)!;
  const update=(target:Reference)=>transactionFor(lookup(doc),[{target,field:"owner",value:"新负责人"}]);
  const single=update(links[0].task),shared=update(links[1].task);
  assert.equal(rules(doc,single).patches.length,2);
  measure("1 mirror",()=>rules(doc,single));
  // A failed write is the intended result here. Unexpected exceptions fail the run.
  measure("9,999 mirrors, refused",()=>assert.throws(()=>rules(doc,shared),/256/));
  const aliases={grid:{id:table.id}};
  const read='let last = table.cell(grid, 100, 100)\nlet job = table.linked(last)\nview.locate(job)';
  const one=prepare(e,aliases,read);
  assert.equal(one().views[0].ref.topicId,"device");
  measure("table.linked last of 10,000",one);
  const two=prepare(e,aliases,read+'\nlet first = table.cell(grid, 1, 1)\nlet other = table.linked(first)\nview.locate(other)');
  assert.equal(two().views[1].ref.topicId,"acceptance");
  measure("table.linked twice",two);
  assert.equal(e.doc,doc);
}
function layers(count:number){
  const shape=seed.objects.result;
  assert.ok(shape.kind==="shape");
  const ids=Array.from({length:count},(_,i)=>"box"+i);
  const extra=Object.fromEntries(ids.map((id,i)=>[id,{...shape,id,at:{x:i*10,y:i*10}}]));
  const e=session({...seed,order:[...seed.order,...ids],objects:{...seed.objects,...extra}});
  const doc=e.doc;
  for(const script of ['element.move(box, 10, 20)','element.order(box, "front")']){
    const plan=prepare(e,{box:{id:ids[1]}},script);
    assert.ok(plan().tx.patches.length);
    measure(count+" shapes · "+script,plan);
    if(script.startsWith("element.order")){
      const {tx}=plan();
      measure(count+" shapes · validate order",()=>e.prepareConfirmation(tx));
    }
  }
  assert.equal(e.doc,doc);
}
console.log(process.version,process.platform,process.arch,"plan time in ms");
mirrors();
for(const size of [1500,30000,100000])layers(size);
