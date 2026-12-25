import assert from "node:assert/strict";
import {test} from "node:test";
import {hostKeyInit,hostShortcut} from "../obsidian-plugin/src/shortcuts.ts";
import type {HostShortcut} from "../obsidian-plugin/src/protocol.ts";

function chord(key:string,extra:Partial<KeyboardEvent>={}) {
  return hostShortcut({key,isTrusted:true,ctrlKey:true,metaKey:false,shiftKey:false,
    getModifierState:()=>false,...extra} as KeyboardEvent);
}

test("only tab navigation, palette and quick switcher chords reach Obsidian",()=>{
  for (const meta of [true,false]) {
    const mod={ctrlKey:!meta,metaKey:meta};
    for (const key of ["w","o","p","P"]) {
      const shift=key==="P";
      const message=chord(key,{...mod,shiftKey:shift});
      assert.deepEqual(message,{type:"shortcut",key:key.toLowerCase(),meta,shift});
      assert.deepEqual(hostKeyInit(message!),{key,code:"Key"+key.toUpperCase(),...mod,shiftKey:shift,
        bubbles:true,cancelable:true});
    }
    for (const key of ["s","z","y","0","=","-","+","v","/","Delete","F1"]) assert.equal(chord(key,mod),undefined);
    assert.equal(chord("w",{...mod,shiftKey:true}),undefined);
  }
  for (const shiftKey of [true,false]) {
    assert.equal(hostKeyInit(chord("Tab",{shiftKey})!)?.shiftKey,shiftKey);
    assert.equal(chord("Tab",{shiftKey,ctrlKey:false,metaKey:true}),undefined);
  }
});

test("IME, synthetic and already consumed input cannot issue host shortcuts",()=>{
  for (const extra of [{isTrusted:false},{defaultPrevented:true},{isComposing:true},{keyCode:229},
    {altKey:true},{getModifierState:()=>true},{ctrlKey:false},{metaKey:true}]) {
    for (const key of ["w","p","Tab"]) assert.equal(chord(key,extra),undefined);
  }
});

test("the host independently rejects forged keys and ignores extra properties",()=>{
  const valid=chord("w")!;
  for (const invalid of [{key:"Delete"},{key:"__proto__"},{key:["p"]},{meta:1},{shift:"false"},
    {shift:true},{key:"o",shift:true},{key:"Tab",meta:true}]) {
    assert.equal(hostKeyInit({...valid,...invalid} as HostShortcut),undefined);
  }
  const injected={...valid,altKey:true,code:"Delete",bubbles:false};
  assert.deepEqual(hostKeyInit(injected),hostKeyInit(valid));
});
