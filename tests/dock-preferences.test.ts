import {test} from "node:test";
import assert from "node:assert/strict";
import {
  applyDockPreset,dockGroups,dockPresets,dockStorageKey,dockTools,loadDockPreferences,
  parseDockPreferences,saveDockPreferences,setDockVisible,
} from "../app/dock-preferences.ts";

const tools=dockTools.map(tool=>tool.id);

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

test("dock storage ignores duplicates, unknown tools and attempts to hide fixed controls",()=>{
  for(const raw of [null,"","null","false","bad","{}",'{"hidden":["ink"]}','"ink"'])
    assert.deepEqual(parseDockPreferences(raw),[]);
  assert.deepEqual(parseDockPreferences('["keys","select","customize","ink","ink",null,5,["mind"],"__proto__","tool-image"]'),["ink","keys"]);
});

test("dock preferences survive reopening and degrade safely when browser storage is blocked",()=>{
  const store=new Map<string,string>();
  const localStorage={getItem:(key:string)=>store.get(key)??null,setItem:(key:string,value:string)=>store.set(key,value)};
  Object.defineProperty(globalThis,"window",{configurable:true,value:{localStorage}});
  try{
    const hidden=["table","ink","hand","keys"] as const;
    assert.deepEqual(loadDockPreferences(),[]);
    assert.equal(saveDockPreferences(hidden),true);
    assert.equal(store.get(dockStorageKey),JSON.stringify(hidden));
    assert.deepEqual(loadDockPreferences(),hidden);
    assert.equal(saveDockPreferences([]),true);
    assert.deepEqual(loadDockPreferences(),[]);
    Object.defineProperty(window,"localStorage",{get(){throw Error("blocked");}});
    assert.deepEqual(loadDockPreferences(),[]);
    assert.equal(saveDockPreferences(hidden),false);
  }finally{
    Reflect.deleteProperty(globalThis,"window");
  }
});
