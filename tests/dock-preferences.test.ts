import {dockDisplay} from "../app/dock-style.ts";
import {test} from "node:test";
import assert from "node:assert/strict";
import {
  applyDockPreset,creationSections,dockGroups,dockPresets,dockStorageKey,dockTools,loadDockPreferences,
  commandOf,dockRows,parseDockLayout,placeDockCommand,moveDockTool,orderedTools,parseDockPreferences,phoneTools,sameDockLayout,saveDockPreferences,setDockVisible,
  type CreationId,type DockSettings,
} from "../app/dock-preferences.ts";

const tools=dockTools.map(tool=>tool.id);
const creation=creationSections.flat(),ids=creation.map(tool=>tool.id);
const defaults:DockSettings={hidden:["labels","keys"],order:[],layouts:[]};

test("two toolbar styles share command placement but retain independent visibility and named layouts",()=>{
  const stock={labels:true,keys:true};
  for(const hidden of [[],["labels"],["keys"],["labels","keys"]]){
    const current={hidden,order:["mind","shapes"],classic:{labels:true,keys:false}};
    const saved=parseDockPreferences(JSON.stringify({...current,layouts:[{...current,name:"我的布局"}]}));
    const icons={labels:!hidden.includes("labels"),keys:!hidden.includes("keys")};
    assert.deepEqual(dockDisplay(saved,"icons"),icons);
    assert.deepEqual(dockDisplay(saved,"classic"),current.classic);
    assert(sameDockLayout(saved,saved.layouts[0]));
    assert(!sameDockLayout(saved,{...saved,classic:undefined}));
    assert.deepEqual(dockDisplay(placeDockCommand(saved,"tool-mind",{tray:"box"}),"classic"),current.classic);
    for(const classic of [null,stock,{},1,{labels:"yes",keys:false}]){
      const parsed=parseDockPreferences(JSON.stringify({...current,classic}));
      assert.equal(parsed.classic,undefined);
      assert.deepEqual(dockDisplay(parsed,"classic"),stock);
      assert.deepEqual(dockDisplay(parsed,"icons"),icons);
    }
  }
});

test("new docks use icons only, Android hides history and explicit display choices survive reopening",()=>{
  for(const android of [true,false]){
    for(const raw of [null,"bad","[]",'["unknown"]','{"hidden":"labels"}','{"hidden":[null]}']){
      assert.deepEqual(parseDockPreferences(raw,android).hidden,android?["history","labels","keys"]:["labels","keys"]);
    }
    for(const hidden of [[],["labels"],["keys"],["labels","keys"]]){
      const saved={hidden,order:[],layouts:[{name:"常用",hidden,order:[]}]};
      assert.deepEqual(parseDockPreferences(JSON.stringify(saved),android),saved);
    }
  }
});

test("dock groups cover each tool once and presets retain independent display options",()=>{
  assert.deepEqual(dockGroups.flatMap(group=>group.tools).sort(),[...tools].sort());
  assert.equal(new Set(tools).size,tools.length);
  assert.deepEqual(dockPresets.find(preset=>preset.id==="all")?.tools,tools);
  const options=["hand","history","labels","keys"] as const;
  for(const preset of dockPresets){
    const hidden=applyDockPreset(["shapes","table",...options],preset.tools);
    assert.deepEqual(tools.filter(id=>!hidden.includes(id)).sort(),[...preset.tools].sort());
    assert.deepEqual(applyDockPreset(hidden,tools),options);
    assert.deepEqual(applyDockPreset([],preset.tools),tools.filter(id=>!preset.tools.includes(id)));
  }
});

test("switches hide single tools, whole groups or every optional control without mutating the previous selection",()=>{
  const initial=Object.freeze(["mind","labels"] as const);
  const group=dockGroups[0].tools;
  const hidden=setDockVisible(initial,group,false);
  assert.deepEqual(hidden,["shapes","connect","mind","section","labels"]);
  assert.deepEqual(setDockVisible(hidden,group,false),hidden);
  assert.deepEqual(setDockVisible(hidden,["mind"],true),["shapes","connect","section","labels"]);
  assert.deepEqual(setDockVisible(hidden,group,true),["labels"]);
  assert.deepEqual(setDockVisible(initial,tools,false),[...tools,"labels"]);
  assert.deepEqual(applyDockPreset([],[]),tools);
});

test("old hidden arrays migrate without changing the default phone shortcuts",()=>{
  for(const raw of [null,"","null","false","bad","{}",'{"hidden":"ink","order":"mind","layouts":{}}','"ink"'])
    assert.deepEqual(parseDockPreferences(raw),defaults);
  const legacy='["keys","select","customize","ink","ink",null,5,["mind"],"__proto__","tool-image"]';
  assert.deepEqual(parseDockPreferences(legacy),{...defaults,hidden:["ink","keys"]});
  assert.deepEqual(parseDockPreferences('{"hidden":["ink"]}'),{...defaults,hidden:["ink"]});
});

test("old toolbox snapshots drop both board Gantt buttons and keep the eight tools in order",()=>{
  const tools=["place-table","tool-gantt","tool-calendar","tool-todo","tool-calculator","tool-timer","tool-tier","tool-stickers"];
  const layout=parseDockLayout({toolbox:[...tools,"place-task-gantt","board-gantt"],order:[],hidden:[]});
  assert.deepEqual(dockRows(layout).box,tools);
  assert.deepEqual(layout.order,[]);
});

test("old toolboxes gain a list beside calendar without moving an explicit pin",()=>{
  const toolbox=["tool-calendar","tool-timer"];
  const layout=parseDockLayout({toolbox,hidden:[],order:[]});
  assert.deepEqual(dockRows(layout).box,["tool-calendar","tool-todo","tool-timer","tool-tier"]);
  const ranked=placeDockCommand(layout,"tool-tier",{tray:"rail"});
  assert(!dockRows(parseDockLayout(ranked)).box.includes("tool-tier"));
  const pinned=placeDockCommand(layout,"tool-todo",{tray:"rail"});
  assert(!dockRows(parseDockLayout(pinned)).box.includes("tool-todo"));
  const hidden=placeDockCommand(layout,"tool-todo",{tray:"hidden"});
  assert(dockRows(parseDockLayout(hidden)).hidden.includes("tool-todo"));
});

test("phone and web layouts move, reorder, hide and restore toolbox commands without duplicates",()=>{
  const pin=placeDockCommand(defaults,"tool-stickers",{tray:"rail",before:"tool-shapes"});
  const moved=placeDockCommand(pin,"tool-interactions",{tray:"box",before:"tool-gantt"});
  const ordered=placeDockCommand(moved,"tool-timer",{tray:"box",before:"place-table"});
  assert.deepEqual(dockRows(ordered).box.slice(0,4),["tool-timer","place-table","tool-interactions","tool-gantt"]);
  assert.equal(phoneTools(ordered).map(commandOf)[0],"tool-stickers");
  assert(!dockRows(ordered).rail.includes("tool-interactions"));
  const hidden=placeDockCommand(ordered,"tool-timer",{tray:"hidden"});
  assert(dockRows(hidden).hidden.includes("tool-timer"));
  assert(!dockRows(hidden).box.includes("tool-timer"));
  const restored=placeDockCommand(hidden,"tool-timer",{tray:"box",before:"place-table"});
  assert(sameDockLayout(restored,ordered));
  assert.equal(placeDockCommand(ordered,"tool-table",{tray:"box"}),ordered);
  const read=parseDockPreferences(JSON.stringify({...ordered,layouts:[{...hidden,name:"工作"}]}));
  assert(sameDockLayout(read,ordered));
  assert(sameDockLayout(read.layouts[0],hidden));
  for(const id of dockRows(defaults).rail.filter(id=>id!=="tool-table")){
    const next=placeDockCommand(defaults,id,{tray:"box"});
    assert(dockRows(next).box.includes(id));
    assert.equal(Object.values(dockRows(next)).flat().filter(key=>key===id).length,1);
    assert(sameDockLayout(parseDockPreferences(JSON.stringify(next)),next));
  }
  const empty=dockRows(defaults).box.reduce((layout,id)=>placeDockCommand(layout,id,{tray:"rail"}),defaults as import("../app/dock-preferences.ts").DockLayout);
  assert.deepEqual(dockRows(parseDockPreferences(JSON.stringify(empty))).box,[]);
});

test("phone shortcuts use enabled tools in default or manual order, limited to four",()=>{
  const phone=(hidden:DockSettings["hidden"],order:readonly CreationId[]=[])=>phoneTools({hidden,order}).map(t=>t.id);
  assert.deepEqual(phone([]),["shapes","sticky","connect","mind"]);
  assert.deepEqual(phone(["shapes","connect"]),["sticky","mind","document","table"]);
  assert.deepEqual(phone([],ids),ids.slice(0,4));
  assert.deepEqual(phone(["image","section"],ids.toReversed()),["ink","path","interactions","table"]);
  assert.deepEqual(phone(ids),[]);
});

test("manual order contains every creation tool once and preserves explicit default priority",()=>{
  assert.equal(ids.length,11);
  assert.deepEqual(orderedTools([]),creation);
  assert.deepEqual(parseDockPreferences(JSON.stringify({order:ids})).order,ids);
  assert.deepEqual(parseDockPreferences('{"order":["element-notes","hand","unknown"]}').order,[]);
  const settings=parseDockPreferences(JSON.stringify({
    hidden:["path","history","bad","path"],order:["image","element-notes","path",4,"image","constructor","keys",null],
  }));
  const expected=["image","path",...ids.filter(id=>id!=="path"&&id!=="image")];
  assert.deepEqual(settings,{hidden:["path","history"],order:expected,layouts:[]});
  assert.deepEqual(orderedTools(settings.order).map(tool=>tool.id),expected);
  assert.deepEqual(orderedTools(["image","path","image"]).map(tool=>tool.id),expected);
  assert.deepEqual(orderedTools([]),creation);
});

test("reordering in both directions moves only visible tools, including across hidden slots",()=>{
  const hidden=["connect","sticky","table","ink","labels","element-notes"] as const;
  for(const order of [[],ids.toReversed()]){
    const layout={hidden,order:Object.freeze(order)};
    const original=order.length?order:ids;
    const visible=original.filter(id=>!layout.hidden.some(key=>key===id));
    for(const from of original)for(const to of original){
      const moved=moveDockTool(layout,from,to);
      if(from===to||!visible.includes(from)||!visible.includes(to)){
        assert.equal(moved,order);
        continue;
      }
      assert.equal(moved.length,original.length);
      const next=moved.filter(id=>visible.some(key=>key===id));
      assert.equal(next.indexOf(from),visible.indexOf(to));
      assert.deepEqual(next.filter(id=>id!==from),visible.filter(id=>id!==from));
      original.forEach((id,index)=>{if(!visible.includes(id))assert.equal(moved[index],id);});
    }
  }
  assert.equal(moveDockTool(defaults,"element-notes" as CreationId,"path"),defaults.order);
  assert.equal(moveDockTool({...defaults,hidden:ids},"path","ink"),defaults.order);
  const order=moveDockTool(defaults,"shapes","image");
  assert.deepEqual(moveDockTool({hidden:[],order},"image","shapes"),[...ids.slice(1,-1),"shapes","image"]);
  assert.deepEqual(moveDockTool({hidden:[],order},"shapes","connect"),ids);
});

test("personal layouts trim names, keep the first duplicate and independently repair incomplete layouts",()=>{
  const longName="自定义".repeat(10);
  const settings=parseDockPreferences(JSON.stringify({layouts:[
    null,{},[],{name:"  "},{name:12},
    {name:"  笔记 ",hidden:["element-notes","unknown","connect"],order:["image","image","history"]},
    {name:"笔记",hidden:["ink"]},{name:longName,order:ids},{name:"速写",hidden:false,layouts:[{name:"nested"}]},
  ]}));
  assert.deepEqual(settings.layouts,[
    {name:"笔记",hidden:["connect","element-notes"],order:["image",...ids.slice(0,-1)]},
    {name:longName,hidden:defaults.hidden,order:ids},
    {name:"速写",hidden:defaults.hidden,order:[]},
  ]);
  assert.ok(sameDockLayout(settings,settings.layouts[2]));
  assert.ok(!sameDockLayout(settings,settings.layouts[1]));
  const notes=settings.layouts[0],copy={...notes,name:"复本",hidden:notes.hidden.toReversed()};
  assert.ok(sameDockLayout(notes,copy));
  assert.ok(!sameDockLayout(notes,{...copy,hidden:[]}));
  assert.ok(!sameDockLayout(notes,{...copy,order:ids}));
  assert.deepEqual(parseDockPreferences(JSON.stringify(settings)),settings);
});

test("dock preferences survive reopening and degrade safely when browser storage is blocked",()=>{
  const store=new Map<string,string>();
  const localStorage={getItem:(key:string)=>store.get(key)??null,setItem:(key:string,value:string)=>store.set(key,value)};
  Object.defineProperty(globalThis,"window",{configurable:true,value:{localStorage}});
  try{
    const settings:DockSettings={hidden:["table","ink","hand","keys"],order:ids,layouts:[{name:"画图",hidden:["history"],order:[]}]};
    assert.deepEqual(loadDockPreferences(),defaults);
    assert.equal(saveDockPreferences(settings),true);
    assert.equal(store.get(dockStorageKey),JSON.stringify(settings));
    assert.deepEqual(loadDockPreferences(),settings);
    assert.equal(saveDockPreferences(defaults),true);
    assert.deepEqual(loadDockPreferences(),defaults);
    Object.defineProperty(window,"localStorage",{get(){throw Error("blocked");}});
    assert.deepEqual(loadDockPreferences(),defaults);
    assert.equal(saveDockPreferences(settings),false);
  }finally{
    Reflect.deleteProperty(globalThis,"window");
  }
});
