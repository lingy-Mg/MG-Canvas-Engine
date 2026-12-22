import test from "node:test";
import assert from "node:assert/strict";
import {panelInsets,panelPlacement,type DesktopPanels} from "../app/desktop-panels.ts";
import {readComponentDock,rememberDock} from "../app/component-dock.ts";

const defaults:DesktopPanels={components:"left",properties:"right",hideComponents:false,hideProperties:false};

test("docked panels share tabs only when the available panes need the same space",()=>{
  for(const side of ["left","right"] as const){
    const separate={...defaults,components:side,properties:side==="left"?"right" as const:"left" as const};
    assert.deepEqual(panelPlacement(separate,true,true,"components",false),
      {joined:false,components:side,properties:separate.properties});
    const same={...separate,properties:side};
    assert.deepEqual(panelPlacement(same,true,true,"components",false),
      {joined:true,components:side,properties:undefined});
    assert.deepEqual(panelPlacement(same,true,true,"properties",false),
      {joined:true,components:undefined,properties:side});
    assert.deepEqual(panelPlacement(same,false,true,"components",false),
      {joined:false,components:undefined,properties:side});
    assert.deepEqual(panelPlacement(same,true,false,"properties",false),
      {joined:false,components:side,properties:undefined});
  }
});

test("temporary compact tabs and unobstructed canvas insets leave the saved sides unchanged",()=>{
  const saved=Object.freeze({...defaults});
  assert.deepEqual(panelPlacement(saved,true,true,"properties",true),
    {joined:true,components:undefined,properties:"left"});
  assert.equal(panelPlacement(saved,true,true,"properties",false).properties,"right");
  assert.deepEqual(panelInsets(1280,304,340),{left:304,right:340});
  assert.deepEqual(panelInsets(1280,340,304),{left:340,right:304});
  assert.deepEqual(panelInsets(400,0,340),{left:0,right:0});
  assert.deepEqual(panelInsets(400,340,0),{left:0,right:0});
});

test("Windows inherits the library page and pin while other platforms keep their original shelf",()=>{
  const desktop={select(){},close(){},visible:()=>false,insets:()=>({left:0,right:0})};
  const storage=new Map<string,string>();
  const localStorage={getItem:(key:string)=>storage.get(key)??null,setItem:(key:string,value:string)=>storage.set(key,value)};
  Object.defineProperties(globalThis,{window:{configurable:true,value:{localStorage}},localStorage:{configurable:true,value:localStorage}});
  try{
    assert.equal(readComponentDock().dock,"bottom");
    assert.equal(readComponentDock(desktop).dock,"left");
    for(const [value,page,pinned] of [
      ["bottom/assets/closed","assets",false],
      ["left/controls/open","controls",true],
      ["left/assets/closed","assets",false],
      ["right/broken/open","controls",false],
    ] as const){
      storage.set("mg-canvas:component-dock",value);
      const state=readComponentDock(desktop);
      assert.equal(state.dock,"left");
      assert.equal(state.page,page);
      assert.equal(state.pinned,pinned);
      rememberDock(state,true);
      assert.equal(readComponentDock(desktop).pinned,true);
      rememberDock(state,false);
      assert.equal(readComponentDock(desktop).pinned,false);
    }
  }finally{
    Reflect.deleteProperty(globalThis,"window");
    Reflect.deleteProperty(globalThis,"localStorage");
  }
});
