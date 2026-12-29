/** Single-cell edit, including rule preparation and immutable history publication.
 * Run this separately from the dependency microbenchmark. */
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {decodeProject} from "../platform/project.ts";
import {bindCell} from "../core/binding-keys.ts";
import {lookup,transactionFor} from "../features/interaction-edits.ts";
import {watchRules} from "../features/interaction-rules.ts";
import {EditorSession} from "../session/editor.ts";
import {createTable} from "../features/table.ts";

const count=Number(process.argv[2]??100);
assert.ok(Number.isInteger(count)&&count>0);
const original=decodeProject(readFileSync("docs/fixtures/Interaction-Tasks.mgcanvas","utf8")).document;
const keys=Array.from({length:100},(_,i)=>i);
const table={...createTable({x:0,y:0}),id:"report",bindingKeys:{rows:keys,cols:keys,next:100},
  cells:keys.map(()=>keys.map(()=>({text:""})))};
const links=table.cells.flatMap((row,i)=>row.map((_,j)=>({
  cell:bindCell(table,i,j),task:{id:"project",topicId:i||j?"device":"acceptance"},
  field:"owner" as const,both:true as const
})));
const e=new EditorSession({...original,schemaVersion:10,objects:{...original.objects,
  report:{...table,interaction:{version:2,kind:"hotspot",links}}}},{zoom:1,offset:{x:0,y:0}});
const rules=watchRules(e.doc)!;
e.prepareInteraction=tx=>rules(e.doc,tx);
const times:number[]=[];
for(let i=0;i<count+5;i++){
  const start=performance.now();
  const tx=transactionFor(lookup(e.doc),[{target:links[0].cell,field:"text",value:String(i)}]);
  assert(e.commitEdit(tx,e.generation));
  const elapsed=performance.now()-start;
  const map=e.doc.objects.project;
  assert.ok(map.kind==="mindmap"&&map.topics.acceptance.work?.owner===String(i));
  if(i>=5)times.push(elapsed);
}
times.sort((a,b)=>a-b);
const ms=(p:number)=>Number(times[Math.ceil(count*p)-1].toFixed(3));
console.log({cells:links.length,samples:count,p50:ms(.5),p95:ms(.95),max:ms(1)});
