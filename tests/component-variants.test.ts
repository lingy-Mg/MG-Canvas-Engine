import assert from "node:assert/strict";
import {test} from "node:test";
import {validInteraction} from "../core/interactions.ts";
import {parseDocument,type BoardDocument} from "../core/document.ts";
import {createHistory,dispatch,undo,redo} from "../core/history.ts";
import {newComponent,presets,type ComponentKind} from "../features/components.ts";
import {layoutsFor,variantsFor,variantHeight} from "../features/component-variants.ts";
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
    const layouts=Object.keys(layoutsFor(kind));
    for(const style of Object.keys(variantsFor(kind)))
      for(const layout of layouts.length?layouts:[""])expected.add([kind,style,layout].join("/"));
  }
  const ids=new Set<string>();
  for(const op of variantExamples){
    if(op.op!=="control")continue;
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
