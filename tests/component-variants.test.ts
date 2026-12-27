import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {controlLabel} from "../features/interaction-values.ts";
import {scriptObjects} from "../features/script-objects.ts";
import {readProjectInput} from "../platform/project-archive.ts";
import {runDiskTool} from "../app/desktop-disk-tools.ts";
import {controls,componentVariants,validInteraction} from "../core/interactions.ts";
import {parseDocument,type BoardDocument} from "../core/document.ts";
import {createHistory,dispatch,undo,redo} from "../core/history.ts";
import {newComponent,presets,type InsertKind} from "../features/components.ts";
import {layoutsFor,variantsFor,variantHeight} from "../features/component-variants.ts";
import {controlWrites,validateValue} from "../features/interaction-edits.ts";
import {scriptHelp,makeControl} from "../features/interaction-ai.ts";
import {library,fromLibrary} from "../features/component-library.ts";
import {appearance,componentName,families,matchFamily,ownerOf,switchAppearance} from "../features/component-catalog.ts";
import {formatTodos,moveTodo,parseTodos,todosFit} from "../features/todo.ts";
import {libraryExamples} from "../scripts/component-library.mjs";
import {variantExamples} from "../scripts/component-variants.mjs";

test("saved Gantt bindings are supported outside the programmable control catalogue",()=>{
  assert(!new Set<string>(controls).has("gantt"));
  assert(!("gantt" in componentVariants));
  assert.throws(()=>scriptHelp("variants.gantt"));
  for(const variant of ["default","compact"])assert(validInteraction({kind:"gantt",version:1,settings:{variant}}));
  assert(!validInteraction({kind:"gantt",version:1,settings:{variant:"raised"}}));
});

test("every listed component variant is valid and fits its layout",()=>{
  for(const kind of Object.keys(presets) as InsertKind[]){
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
  for(const kind of Object.keys(presets) as InsertKind[]){
    for(const style of Object.keys(variantsFor(kind))){
      const layouts=Object.keys(layoutsFor(kind,style));
      for(const layout of layouts.length?layouts:[""])expected.add([kind,style,layout].join("/"));
    }
  }
  const ids=new Set<string>();
  for(const op of [...variantExamples,...libraryExamples]){
    if(op.op!=="control"||op.id.startsWith("state")||op.id.startsWith("build"))continue;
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

test("all supported variants share the AI directory, validate and survive an editable project round trip",()=>{
  const catalogue=scriptHelp("variants") as Record<string,string>;
  const objects=library.map((entry,i)=>{
    const item=fromLibrary(entry,"item"+i,{x:0,y:i*300});
    const c=item.interaction;
    assert(catalogue[c.kind].split(" ").includes(entry.variant));
    assert(validInteraction(c),entry.label);
    if(c.value)validateValue(c,c.value,c.options??[]);
    return item;
  });
  assert.equal(library.length,127);
  assert(!("gantt" in catalogue));
  assert(!("variable" in catalogue));
  assert.throws(()=>scriptHelp("variants.variable"));
  assert.deepEqual(scriptHelp("variants.number"),{number:catalogue.number});
  assert.throws(()=>scriptHelp("variants.hacker"));
  const doc:BoardDocument={schemaVersion:9,id:"board",theme:"light",order:objects.map(o=>o.id),objects:Object.fromEntries(objects.map(o=>[o.id,o])),assets:{}};
  assert.deepEqual(parseDocument(JSON.stringify(doc)).objects,doc.objects);
  const auto=makeControl("a",{x:0,y:0,label:"评分",config:{kind:"number",version:1,settings:{variant:"rating",feedback:"warning"}}});
  assert(auto.kind==="shape"&&auto.width>=282&&auto.height>=80);
});

test("the todo list has its own searchable entry, without joining the default form",()=>{
  const matches=families.filter(f=>matchFamily(f," ToDo "));
  assert.equal(matches.length,1);
  const [todo]=matches;
  assert(todo.common);
  assert.equal(todo.label,"待办清单");
  assert.equal(matchFamily(todo,"待办"),todo.entry);
  assert.equal(todo.entry.category,"输入");
  const item=fromLibrary(todo.entry,"list",{x:50,y:80});
  assert.equal(item.label,todo.label);
  assert.equal(item.interaction.kind,"textarea");
  assert.equal(item.interaction.value,"");
  assert.deepEqual(item.interaction.settings,{variant:"todo"});
  assert(!validInteraction({...item.interaction,kind:"text"}));
  const ai=makeControl("list",{...item.at,label:item.label,config:item.interaction});
  assert(ai.kind==="shape");
  assert.deepEqual([ai.width,ai.height],[item.width,item.height]);
  assert.deepEqual([item.width,item.height],[320,220]);
});

test("to-do lines keep order, duplicates and literal brackets through edits and a project round trip",async()=>{
  const items=parseTodos(" \r\n带钥匙\r\n * [X] 带钥匙\n[ ] [x] 是标记\r- [ ] \n[x]归档\n");
  assert.deepEqual(items,[
    {text:"带钥匙",done:false},{text:"带钥匙",done:true},{text:"[x] 是标记",done:false},{text:"[x]归档",done:false}
  ]);
  assert.deepEqual(parseTodos(formatTodos(items)),items);
  assert.equal(formatTodos(parseTodos("\n   \n")),"");
  const input=formatTodos(items.slice(1));
  const operations=[
    {op:"control",id:"list",label:"准备",x:40,y:20,config:{kind:"textarea",version:1,settings:{variant:"todo"}}},
    {op:"triggerInteraction",id:"list",input}
  ];
  const created=await runDiskTool("new",{arguments:{operations}},new Uint8Array());
  const {document:doc}=await readProjectInput(await created.output!.bytes());
  assert.equal(doc.schemaVersion,9);
  assert.deepEqual(parseTodos(doc.objects.list.interaction!.value!),items.slice(1));
});

test("reordering open to-dos keeps completed slots fixed, including repeated titles",()=>{
  const items=parseTodos("买票\n[x] 买票\n入住\n[x] 打包\n退房\n买票");
  const [a,b,c,d,e,f]=items;
  const moved=moveTodo(items,0,5,true);
  assert.deepEqual(moved,[c,b,e,d,f,a]);
  assert.equal(moved[5],a);
  assert.equal(moved[4],f);
  assert.deepEqual(moveTodo(moved,5,0,true),items);
  assert.deepEqual(moveTodo(items,3,0),[d,a,b,c,e,f]);
  assert.equal(moveTodo(items,1,0,true),items);
  assert.equal(moveTodo(items,0,3,true),items);
  assert.equal(moveTodo(items,2,2),items);
  assert.equal(moveTodo(items,0,-1),items);
  assert.deepEqual(items,[a,b,c,d,e,f]);
});

test("to-do limits include Markdown markers, even for a plain-text paste",()=>{
  assert(todosFit(formatTodos(parseTodos("x".repeat(11994)))));
  assert(!todosFit(formatTodos(parseTodos("x".repeat(11995)))));
  assert(todosFit("- [x] 🧭",7));
  assert(!todosFit("- [x] 🧭",6));
});

test("each supported appearance belongs to one component, and each component has one button",()=>{
  const seen=new Set<string>();
  assert.equal(new Set(families.map(f=>f.label)).size,families.length);
  for(const f of families)for(const mode of f.modes)for(const entry of mode.entries){
    const {interaction:c}=fromLibrary(entry,"sample",{x:0,y:0});
    assert.equal(ownerOf(c)?.family,f);
    assert.equal(ownerOf(c)?.mode,mode);
    assert.equal(entry.category,f.entry.category);
    assert.equal(componentName(c),f.label);
    const key=entry.kind+"."+entry.variant;
    assert(!seen.has(key),key);
    seen.add(key);
    for(const style of Object.keys(appearance(c).styles)){
      const next={...c,settings:switchAppearance(c,style)};
      assert(validInteraction(next),key+" "+style);
      assert.equal(ownerOf(next)?.family,f);
      assert.equal(appearance(next).value,style);
    }
  }
  assert.deepEqual(seen,new Set(library.map(e=>e.kind+"."+e.variant)));
  const find=(query:string)=>families.flatMap(f=>matchFamily(f,query)?[f.label]:[]);
  assert.deepEqual(find("评分"),["评分"]);
  assert.deepEqual(find("邮箱"),["单行输入"]);
  assert.deepEqual(find("单行输入"),["单行输入"]);
  assert.deepEqual(find("仪表盘"),["进度条"]);
  const text=families.find(f=>f.label==="单行输入")!;
  const a={...text.entry,label:"备用邮箱",variant:"email-backup"};
  const b={...text.entry,label:"邮箱",variant:"email"};
  const variants={...text,modes:[{name:"内部",entries:[a]},{name:"外部",entries:[b]}]};
  assert.equal(matchFamily(variants," EMAIL "),b);
  assert.equal(matchFamily(variants,"邮箱"),b);
  assert.equal(matchFamily(variants,"邮"),a);
  assert.equal(matchFamily(variants,"输入备用"),a);
  assert.deepEqual(find("共享变量"),[]);
  assert.deepEqual(find("variable"),[]);
  assert.deepEqual(find("甘特"),[]);
  assert.deepEqual(find("gantt"),[]);
  const c={kind:"number",version:1,settings:{variant:"rating"}} as const;
  assert.throws(()=>switchAppearance(c,"pagination"));
});

test("field editor and appearance stay independent through save, undo and format changes",()=>{
  const item=newComponent("text","input",{x:0,y:0});
  const c={...item.interaction,value:"a@example.org",settings:{variant:"email",group:"用户",required:true as const}};
  const settings=switchAppearance(c,"stacked");
  assert.deepEqual(settings,{...c.settings,fieldStyle:"stacked"});
  const interaction={...c,settings};
  assert.throws(()=>validateValue(interaction,"无效",[]));
  assert.deepEqual(switchAppearance(interaction,"default",true),{variant:"stacked",group:"用户",required:true});
  const before={...item,interaction:c},after={...item,interaction};
  const doc:BoardDocument={schemaVersion:9,id:"board",theme:"light",order:[item.id],objects:{[item.id]:before},assets:{}};
  const result=dispatch(createHistory(doc),{label:"样式",patches:[{op:"putObject",value:after}]});
  assert.deepEqual(undo(result.state).state.doc.objects[item.id],before);
  assert.deepEqual(parseDocument(JSON.stringify(result.state.doc)).objects[item.id],after);
  for(const bad of [{variant:"email",fieldStyle:"unknown"},{variant:"otp",fieldStyle:"line"},{fieldStyle:"line"}])
    assert(!validInteraction({...c,settings:bad}));
  for(const config of [interaction,{version:1,kind:"text",settings:{variant:"stacked"}},
      {version:1,kind:"multi",options:["A","B","C"],settings:{variant:"cards",layout:"column"}}] as const){
    const shape=makeControl("sample",{x:1,y:2,label:"示例",config});
    assert(shape.kind==="shape"&&shape.height>=variantHeight(config,shape.width));
  }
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

test("component skill boards use numbered text inputs and reflect the edited value after reopening",async()=>{
  for(const [sample,input,display] of [["components","输入框02","result"],["component-code","输入框04","echo"]]){
    const operations=JSON.parse(readFileSync(new URL("../skills/mg-canvas-diagrams/examples/"+sample+".json",import.meta.url),"utf8"));
    operations.push({op:"triggerInteraction",id:"build",input:"v2.7"});
    const created=await runDiskTool("new",{arguments:{operations}},new Uint8Array());
    const bytes=await created.output!.bytes();
    const {document:doc}=await readProjectInput(bytes);
    assert.equal(doc.objects.build.interaction?.kind,"text");
    assert.deepEqual(scriptObjects(doc).resolve(input),{id:"build"});
    assert.match(controlLabel(display,"",doc.objects[display].interaction!,id=>doc.objects[id]),/^v2\.7/);
    if(sample==="component-code"){
      const {report}=await runDiskTool("apply",{arguments:{operationId:"trial",baseRevision:"rev",
        operations:[{op:"previewScript",id:"update"}]}},bytes);
      const [trial]=report.results as {changes:{target:object;to:string}[]}[];
      assert.deepEqual(trial.changes.map(({target,to})=>[target,to]),[
        [{id:"records",row:1,col:1},"v2.7"],[{id:"map",topicId:"phone"},"true"]
      ]);
    }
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
