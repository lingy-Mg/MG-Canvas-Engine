/** Measure irrelevant field changes on a shared task, a sibling and another map.
 * Run with node scripts/bench-interaction-dependencies.ts [even samples per case] [rounds].
 * The timed section ends after the synchronous scene update, before drawing or saving.
 */
import assert from "node:assert/strict";
import type {BoardDocument,BoardObject} from "../core/document.ts";
import type {Reference} from "../core/interactions.ts";
import {lookup,transactionFor} from "../features/interaction-edits.ts";
import {readField} from "../features/interaction-values.ts";
import {SceneProjection} from "../scene/projector.ts";
import {EditorSession} from "../session/editor.ts";
import {mixed} from "../tests/fixtures/mixed.ts";

const samples=Number(process.argv[2]??200),rounds=Number(process.argv[3]??3);
assert(Number.isSafeInteger(samples)&&samples>0&&samples%2===0,"Use an even, positive sample count");
assert(Number.isSafeInteger(rounds)&&rounds>0,"Use a positive round count");
const edited={id:"map-a",topicId:"child-a"};
const cases={
  sameTask:edited,
  sibling:{id:"map-a",topicId:"child-b"},
  otherMap:{id:"map-b",topicId:"root-b"}
};

function scenario(target:Reference){
  const objects:Record<string,BoardObject>={"map-a":mixed.objects["map-a"],"map-b":mixed.objects["map-b"]};
  for(let i=0;i<1000;i++){
    const id="r"+i;
    objects[id]={...mixed.objects["shape-start"],id,label:id,at:{x:140*(i%40),y:68*Math.floor(i/40)},
      interaction:{version:1,kind:"display",field:"date",target}};
  }
  const doc:BoardDocument={schemaVersion:9,id:"audit",theme:"paper",assets:{},objects,order:Object.keys(objects)};
  const editor=new EditorSession(doc,{zoom:1,offset:{x:0,y:0}});
  const scene=new SceneProjection(editor.doc),times:number[]=[];
  const initial=readField(lookup(editor.doc),target,"date");
  let projected=-1,full=false,fullCount=0,maxProjected=0;
  editor.listen(change=>{
    if(!change)return;
    const result=scene.update(editor.doc,change);
    projected=result.projected;
    full=result.mode==="full";
  });
  return {
    edit(field:"progress"|"text",value:string,measure:boolean){
      projected=-1;
      const start=performance.now();
      const tx=transactionFor(lookup(editor.doc),[{target:edited,field,value}]);
      const ok=editor.commitEdit(tx,editor.generation);
      const elapsed=performance.now()-start;
      assert(ok&&projected>=0);
      assert.equal(readField(lookup(editor.doc),target,"date"),initial);
      assert.equal(readField(lookup(editor.doc),edited,field),value);
      if(!measure)return;
      times.push(elapsed);
      maxProjected=Math.max(maxProjected,projected);
      if(full)fullCount++;
    },
    stats(){
      assert.equal(times.length,samples);
      times.sort((a,b)=>a-b);
      const percentile=(n:number)=>Number(times[Math.ceil(n*samples)-1].toFixed(3));
      return {fullCount,maxProjected,p50ms:percentile(.5),p95ms:percentile(.95)};
    }
  };
}

console.log("Node",process.version,"1000 date displays,",samples,"samples per case");
for(let round=1;round<=rounds;round++)for(const field of ["progress","text"] as const){
  const groups=Object.entries(cases).map(([name,ref])=>({name,...scenario(ref)}));
  const sequence=[...groups,...[...groups].reverse()];
  for(let i=-5;i<samples/2;i++){
    let n=i*sequence.length;
    for(const group of sequence){
      n++;
      group.edit(field,field==="progress"?String(1+((n+100)%98)):"update-"+n,i>=0);
    }
  }
  for(const group of groups)console.log(JSON.stringify({round,field,case:group.name,...group.stats()}));
}
