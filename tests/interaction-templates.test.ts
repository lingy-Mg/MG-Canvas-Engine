import {test} from "node:test";
import assert from "node:assert/strict";
import {referenceKey} from "../features/interaction-dependencies.ts";
import {repairReference,renameAlias} from "../features/interaction-repair.ts";
import {library} from "../platform/interaction-library.ts";
import {createVersion,upgrade,detach,instantiate,isTemplate} from "../features/interaction-templates.ts";
import {mixed} from "./fixtures/mixed.ts";
import type {Interaction} from "../core/interactions.ts";
import type {BoardDocument} from "../core/document.ts";
const objects:BoardDocument["objects"]=mixed.objects;
const source:Interaction={kind:"checkbox",version:1,disabled:true,target:{id:"project-secret",topicId:"task-secret"},
  field:"completed",aliases:{memo:{id:"private-note"}},parameters:{label:"OK",n:1},trigger:"change",
  script:'content.set(memo,param.label)',effects:[{field:"text",target:{id:"cells-secret",row:5,col:1},value:"ok"}]};
test("published versions have independent slots without board identities, state, or task schedules",()=>{
  const first=createVersion([],source," 交付 ");
  assert(isTemplate(first));assert(!first.disabled);
  assert.doesNotMatch(JSON.stringify(first),/secret|private-note/);
  assert.equal(first.template.name,"交付");
  assert(instantiate(first).target?.lost);
  const work=createVersion([],{version:1,kind:"task",task:{owner:"张",completed:true,after:{id:"x"}}},"任务");
  assert.deepEqual(work.task,{});
  assert(!isTemplate({...work,task:{completed:true}}));
  assert(!isTemplate({...first,target:{id:"oops"}}));
});
test("upgrade preview and rollback preserve local targets, overrides and disabled state without mutating older pins",()=>{
  const v1=createVersion([],source,"交付");
  const own=instantiate(v1,{...source,target:{id:"map-a",topicId:"child-a"},aliases:{memo:{id:"note"}},
    effects:[{field:"text",target:{id:"note"},value:"x"}],parameters:{label:"华北",n:12}});
  const v2=createVersion([v1],{...own,parameters:{label:"华南",n:"数",color:"#FFF"},script:'content.set(memo,"new")'},"验收",true);
  const next=upgrade(v2,own,id=>objects[id]);
  assert.deepEqual(next.parameters,{label:"华北",n:"数",color:"#FFF"});
  assert(next.disabled);assert.deepEqual(next.aliases,own.aliases);assert.deepEqual(next.effects,own.effects);
  assert.equal(own.template!.version,1);assert.equal(next.template!.version,2);
  assert.equal(upgrade(v1,next,id=>objects[id]).script,source.script);
  assert(!("template" in detach(next)));assert.equal(detach(next).script,next.script);
  const missing=createVersion([v1,v2],{...next,aliases:{extra:{id:"unknown"}}},"第三版",true);
  assert.throws(()=>upgrade(missing,own,id=>objects[id]),/extra/);
});
test("local catalogs are read on demand, stale writers fail and corrupt data isn't overwritten",()=>{
  let data:string|null=null;
  const store={getItem:()=>data,setItem:(_:string,s:string)=>{data=s;}};
  const a=library(store),b=library(store);
  a.save([createVersion([],source,"交付")]);
  assert.equal(library(store).versions.length,1);
  assert.throws(()=>b.save([]),/其他窗口/);
  data="[{}]";assert.throws(()=>library(store),/无效/);
  assert.equal(data,"[{}]");
});

test("template actions keep their own destinations after reordering, removal and rollback",()=>{
  const a={field:"text" as const,target:{id:"note"},value:"写便签",slot:"memo"};
  const b={...a,target:{id:"shape-start"},value:"写徽标",slot:"badge"};
  const one:Interaction={version:1,kind:"switch",effects:[a,b]};
  const v1=createVersion([],one,"签收"),instance={...one,template:v1.template},get=(id:string)=>objects[id];
  const v2=createVersion([v1],{...instance,effects:[b,a]},"签收",true);
  const next=upgrade(v2,instance,get);
  assert.deepEqual(next.effects,[b,a]);
  assert.deepEqual(upgrade(v1,next,get).effects,[a,b]);
  const v3=createVersion([v1,v2],{...instance,effects:[b]},"签收",true);
  assert.deepEqual(upgrade(v3,instance,get).effects,[b]);
  assert.throws(()=>upgrade(v2,upgrade(v3,instance,get),get),/动作 2/);
  const legacy={...instance,effects:[a,b].map(({slot,...action})=>action)};
  assert.throws(()=>upgrade(v2,legacy,get),/动作/);
  assert(!isTemplate({...v2,effects:[v2.effects![0],v2.effects![0]]}));
});

test("batch repairs use stable action slots, preserve literal strings, and rename condition and format reads",()=>{
  const lost={id:"old",row:2,col:8,lost:true as const},dest={id:"new",row:2,col:3};
  const c:Interaction={version:1,kind:"button",aliases:{memo:lost},script:'// memo\ncontent.set(memo, "memo" + memo.text)',
    settings:{format:"{memo.text} · {target.text}"},effects:[{target:lost,value:"a",field:"text",slot:"badge",
      conditions:[{alias:"memo",field:"text",op:"ne",equals:""}]}]};
  const fixed=repairReference(c,"lost."+referenceKey(lost),dest);
  assert.deepEqual(fixed.effects?.[0].target,dest);
  assert.deepEqual(fixed.aliases?.memo,dest);
  const next=renameAlias(fixed,"memo","receipt");
  assert.equal(next.script,'// memo\ncontent.set(receipt, "memo" + receipt.text)');
  assert.equal(next.settings?.format,"{receipt.text} · {target.text}");
  assert.equal(next.effects?.[0].conditions?.[0].alias,"receipt");
  assert.throws(()=>renameAlias(next,"receipt","target"));
  assert.throws(()=>repairReference(next,"action.1",dest));
  assert.deepEqual(repairReference(next,"action.badge",{id:"x"}).effects?.[0].target,{id:"x"});
});
