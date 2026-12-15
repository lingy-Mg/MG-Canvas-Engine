// node scripts/bench-shortcuts.ts
// Measures normalization + indexed dispatch only. DOM event delivery, command
// execution and paint are measured separately from this synchronous lookup.
import assert from "node:assert/strict";
import {Shortcuts,type ShortcutEvent} from "../app/shortcuts.ts";
import {scope} from "../app/shortcut-commands.ts";

const baseline=new Shortcuts("desktop"),contexts=Object.values(scope);
const events:ShortcutEvent[]=[];
const all:Record<string,string[]>={};
const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
for(const [i,{id}] of baseline.commands.entries()){
  const key=alphabet[i%36],flags=Math.floor(i/36);
  const ctrlKey=!!(flags&4),altKey=!!(flags&2),shiftKey=!!(flags&1);
  all[id]=[(ctrlKey?"Ctrl+":"")+(altKey?"Alt+":"")+(shiftKey?"Shift+":"")+key];
  events.push({key,code:"Key"+key,ctrlKey,altKey,shiftKey,metaKey:false,isComposing:false,keyCode:0,getModifierState:()=>false});
}
const raw=JSON.stringify(all),iterations=1_000_000;
for(const [name,settings] of [["default",null],["custom",raw]] as const){
  const start=performance.now(),bindings=new Shortcuts("desktop",false,settings);
  const build=performance.now()-start;
  if(settings)for(const [i,c] of bindings.commands.entries()){
    assert.equal(bindings.match(events[i],contexts.find(context=>context&c.mask)),c.id);
  }
  let hits=0;
  const samples=[];
  for(let pass=0;pass<8;pass++){
    hits=0;
    const begin=performance.now();
    for(let i=0;i<iterations;i++)if(bindings.match(events[i%events.length],contexts[i%contexts.length]))hits++;
    if(pass)samples.push(performance.now()-begin);
  }
  const median=samples.sort((a,b)=>a-b)[3];
  console.log(name,{commands:bindings.commands.length,overrides:bindings.count,buildMs:+build.toFixed(3),
    iterations,hits,medianNsPerLookup:Math.round(median*1e6/iterations)});
}
