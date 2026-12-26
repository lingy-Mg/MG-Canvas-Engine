import test from "node:test";
import assert from "node:assert/strict";
import {wheelIntent,wheelPreference,zoomLabel} from "../app/canvas-navigation.ts";
import {pinchDelta} from "../session/navigation.ts";

const page={x:810,y:620};
const sample={deltaMode:0,deltaX:0,deltaY:1,ctrlKey:false,metaKey:false,shiftKey:false};
test("zoom labels distinguish small whole-board views without excess digits at regular scales",()=>{
  assert.deepEqual([.00001,.0001,.00436,.00999,.0234,.05,.0625,.8,1,1.5625,16].map(zoomLabel),
    ["<0.01%","0.01%","0.44%","1%","2.3%","5%","6.3%","80%","100%","156%","1600%"]);
});
test("scroll intent preserves fractional and diagonal motion, normalizes line and page axes, and respects modifiers",()=>{
  assert.deepEqual(wheelIntent({...sample,deltaX:.125,deltaY:-.25},page,"pan"),{zoom:false,delta:{x:.125,y:-.25}});
  assert.deepEqual(wheelIntent({...sample,deltaMode:2,deltaX:-1},page,"pan")?.delta,{x:-810,y:620});
  assert.deepEqual(wheelIntent({...sample,deltaMode:1,shiftKey:true},page,"zoom"),{zoom:false,delta:{x:16,y:0}});
  assert.equal(wheelIntent({...sample,deltaX:2},page,"zoom")?.zoom,false);
  assert.equal(wheelIntent(sample,page,"zoom")?.zoom,true);
  for(const modifier of ["ctrlKey","metaKey"])assert(wheelIntent({...sample,[modifier]:true},page,"pan")?.zoom);
  for(const event of [{deltaY:0},{deltaMode:9},{deltaX:NaN},{deltaY:Infinity}])assert(!wheelIntent({...sample,...event},page,"pan"));
  assert(!wheelIntent(sample,{x:0,y:0},"pan"));
});
test("wheel mode works without storage and near-coincident fingers cannot amplify noise",()=>{
  const prefs=wheelPreference("viewer");
  assert.equal(prefs.mode,"pan");prefs.set("zoom");assert.equal(prefs.mode,"zoom");
  prefs.set("unknown");assert.equal(prefs.mode,"pan");
  assert.equal(pinchDelta({x:0,y:1},page,{x:0,y:0}).scale,1);
});
