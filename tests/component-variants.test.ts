import assert from "node:assert/strict";
import {test} from "node:test";
import {validInteraction} from "../core/interactions.ts";
import {parseDocument,type BoardDocument} from "../core/document.ts";
import {createHistory,dispatch,undo,redo} from "../core/history.ts";
import {newComponent,presets,type ComponentKind} from "../features/components.ts";
import {layoutsFor,variantsFor,variantHeight} from "../features/component-variants.ts";
import {controlWrites,validateValue} from "../features/interaction-edits.ts";
import {scriptHelp,makeControl} from "../features/interaction-ai.ts";
import {library,fromLibrary} from "../features/component-library.ts";
import {libraryExamples} from "../scripts/component-library.mjs";
import {variantExamples} from "../scripts/component-variants.mjs";

test("every listed component variant is valid and fits its layout",()=>{
  for(const kind of Object.keys(presets) as ComponentKind[]){
    const {interaction,width}=newComponent(kind,"sample",{x:0,y:0});
    assert(validInteraction(interaction));
    const variants=variantsFor(kind);
    assert(Object.keys(variants).length>=2,kind);
    for(const [variant,title] of Object.entries(variants)){
      assert(title,kind+"."+variant);
      const c={...interaction,settings:{variant,hideLabel:true as const}};
      assert(validInteraction(c));
      assert(variantHeight(c,width)>=48);
      for(const layout of Object.keys(layoutsFor(kind)))assert(validInteraction({...c,settings:{variant,layout}}));
    }
  }
  for(const settings of [{variant:"ring"},{variant:"constructor"},{hideLabel:1},{layout:"grid"}])
    assert(!validInteraction({kind:"button",version:1,settings}));
  assert(!validInteraction({kind:"multi",version:1,settings:{layout:"diagonal"}}));
});

test("vertical multi-select grows, is bounded, and round-trips without a visible label",()=>{
  const item=newComponent("multi","choices",{x:0,y:0});
  const doc:BoardDocument={schemaVersion:9,id:"board",theme:"light",order:[item.id],objects:{[item.id]:item},assets:{}};
  const interaction={...item.interaction,settings:{layout:"column",variant:"cards",hideLabel:true} as const};
  const height=variantHeight(interaction,item.width);
  const grid=variantHeight({...interaction,settings:{...interaction.settings,layout:"grid"}},item.width);
  assert(height>grid&&grid>item.height);
  const many=Array.from({length:256},(_,i)=>"项"+i);
  assert(variantHeight({...interaction,options:many},item.width)<600);
  const next={...item,interaction,label:"",height};
  const result=dispatch(createHistory(doc),{label:"竖排",patches:[{op:"putObject",value:next}]});
  const back=undo(result.state);
  assert.deepEqual(back.state.doc.objects[item.id],item);
  const restored=parseDocument(JSON.stringify(redo(back.state).state.doc));
  assert.deepEqual(restored.objects[item.id],next);
});

test("the editable gallery covers every preset, variant and choice layout once",()=>{
  const expected=new Set<string>(),seen=new Set<string>();
  for(const kind of Object.keys(presets) as ComponentKind[]){
    for(const style of Object.keys(variantsFor(kind))){
      const layouts=Object.keys(layoutsFor(kind,style));
      for(const layout of layouts.length?layouts:[""])expected.add([kind,style,layout].join("/"));
    }
  }
  const ids=new Set<string>();
  for(const op of [...variantExamples,...libraryExamples]){
    if(op.op!=="control"||op.id.startsWith("state"))continue;
    const c=op.config;
    assert(validInteraction(c));
    assert(!ids.has(op.id));
    if(c.target)assert(ids.has(c.target.id));
    ids.add(op.id);
    const key=[c.kind,c.settings?.variant,c.settings?.layout].join("/");
    assert(!seen.has(key),key);
    seen.add(key);
  }
  assert.deepEqual(seen,expected);
});

test("all shelf entries share the AI directory, validate and survive an editable project round trip",()=>{
  const catalogue=scriptHelp("variants") as Record<string,string>;
  const objects=library.map((entry,i)=>{
    const item=fromLibrary(entry,"item"+i,{x:0,y:i*300});
    const c=item.interaction;
    assert(catalogue[c.kind].split(" ").includes(entry.variant));
    assert(validInteraction(c),entry.label);
    if(c.value)validateValue(c,c.value,c.options??[]);
    return item;
  });
  assert.equal(library.length,132);
  assert.deepEqual(scriptHelp("variants.number"),{number:catalogue.number});
  assert.throws(()=>scriptHelp("variants.hacker"));
  const doc:BoardDocument={schemaVersion:9,id:"board",theme:"light",order:objects.map(o=>o.id),objects:Object.fromEntries(objects.map(o=>[o.id,o])),assets:{}};
  assert.deepEqual(parseDocument(JSON.stringify(doc)).objects,doc.objects);
  const auto=makeControl("a",{x:0,y:0,label:"评分",config:{kind:"number",version:1,settings:{variant:"rating",feedback:"warning"}}});
  assert(auto.kind==="shape"&&auto.width>=282&&auto.height>=80);
});

test("input constraints apply to programmatic and form edits, with date and week boundaries",()=>{
  for(const [variant,good,bad] of [
    ["email","hello@example.org","@example."],["url","https://example.org","example"],["otp","000129","123"],
    ["color","#AB2100","#bad"],["week","2020-W53","2021-W53"],["month","2027-12","2027-13"],
    ["time","23:45","25:00"],["datetime","2028-02-29T00:00","2027-02-29T00:00"]
  ]){
    const item=newComponent("text","item",{x:0,y:0}),interaction={...item.interaction,settings:{variant}};
    const get=()=>({...item,interaction});
    assert.equal(controlWrites(get,"item",good)[0].value,good);
    assert.throws(()=>controlWrites(get,"item",bad),undefined,variant);
    assert.throws(()=>validateValue(interaction,bad,[],true));
    assert.doesNotThrow(()=>validateValue(interaction,"",[]));
  }
});

test("loading blocks all direct input, and unknown settings cannot enter the document",()=>{
  const item=newComponent("button","item",{x:0,y:0});
  const interaction={...item.interaction,settings:{feedback:"loading",feedbackText:"同步中",size:"large",icon:"check"} as const};
  assert(validInteraction(interaction));
  assert.throws(()=>controlWrites(()=>({...item,interaction}),"item"),/未启用/);
  for(const settings of [{feedback:"busy"},{size:"huge"},{icon:"custom"},{feedbackText:"字".repeat(161)}])
    assert(!validInteraction({...interaction,settings}));
  assert(!validInteraction({version:1,kind:"text",settings:{icon:"add"}}));
});
