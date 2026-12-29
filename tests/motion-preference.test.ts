import test,{type TestContext} from "node:test";
import assert from "node:assert/strict";
import {bindCanvasSwitch} from "../app/canvas-preferences.ts";
import {bindMotionPreference,motionAllowed,motionPreferenceKey,motionScroll,prepareMotionPreference} from "../app/motion-preference.ts";
import {WorkspaceUI} from "../app/react/workspace-ui.ts";
import {LaserPointer} from "../app/laser-pointer.ts";

function fixture(t:TestContext){
  const lifetime=new AbortController();
  const system=Object.assign(new EventTarget(),{matches:false});
  const writes:string[]=[];
  let saved:string|null="on";
  const localStorage={
    getItem:(key:string)=>key===motionPreferenceKey?saved:null,
    setItem(key:string,value:string){assert.equal(key,motionPreferenceKey);writes.push(value);saved=value;},
  };
  const host=Object.assign(new EventTarget(),{matchMedia:()=>system,localStorage});
  const root=()=>{
    const attributes=new Set<string>();
    return {
      hasAttribute:(key:string)=>attributes.has(key),
      toggleAttribute(key:string,enabled:boolean){if(enabled)attributes.add(key);else attributes.delete(key);},
    } as unknown as HTMLElement;
  };
  const workspace=root(),html=root(),ui=new WorkspaceUI(),changes:boolean[]=[];
  const frames=new Map<number,FrameRequestCallback>();
  let serial=0;
  function install(name:string,value:unknown){
    const original=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{configurable:true,value});
    t.after(()=>{if(original)Object.defineProperty(globalThis,name,original);else Reflect.deleteProperty(globalThis,name);});
  }
  install("window",host);
  install("document",{documentElement:html});
  install("requestAnimationFrame",(f:FrameRequestCallback)=>{frames.set(++serial,f);return serial;});
  install("cancelAnimationFrame",(id:number)=>frames.delete(id));
  t.after(()=>lifetime.abort());
  return {
    html,workspace,ui,writes,changes,frames,lifetime,
    bind(preview=false){
      bindMotionPreference(lifetime.signal,{root:workspace,preview,changed:reduced=>changes.push(reduced),
        bind:update=>bindCanvasSwitch(ui,lifetime.signal,"reduce-motion",update)});
    },
    toggle(){ui.dispatch("reduce-motion","click",new Event("click"));},
    system(value:boolean){system.matches=value;system.dispatchEvent(new Event("change"));},
    external(value:string|null){
      saved=value;
      host.dispatchEvent(Object.assign(new Event("storage"),{key:value===null?null:motionPreferenceKey,newValue:value,storageArea:localStorage}));
    },
    frame(now:number){
      const callbacks=[...frames.values()];frames.clear();
      for(const f of callbacks)f(now);
    },
  };
}

test("OS, saved preference and other windows share a single motion policy without rewriting the switch",t=>{
  const f=fixture(t);
  prepareMotionPreference();
  assert(!motionAllowed()); // Before React mounts.
  f.bind();
  const check=(reduced:boolean,checked:boolean)=>{
    assert.equal(f.ui.control("reduce-motion").read()["aria-checked"],checked);
    assert.equal(f.workspace.hasAttribute("data-reduce-motion"),reduced);
    assert.equal(f.html.hasAttribute("data-reduce-motion"),reduced);
    assert.equal(motionAllowed(),!reduced);
  };
  check(true,true);
  f.system(true);f.toggle();check(true,false);
  assert.deepEqual(f.changes,[]);
  f.system(false);check(false,false);
  f.external("on");check(true,true);
  f.external(null);check(false,false);
  assert.deepEqual(f.writes,["off"]);
  assert.deepEqual(f.changes,[false,true,false]);
  f.lifetime.abort();
  f.system(true);f.external("on");check(false,false);
});

test("standalone windows follow storage and OS, while an isolated read-only preview stays still",t=>{
  const f=fixture(t);
  bindMotionPreference(f.lifetime.signal);
  assert(!motionAllowed());
  f.external(null);assert(motionAllowed());
  f.system(true);assert(!motionAllowed());
  f.system(false);assert(motionAllowed());
  f.lifetime.abort();
  prepareMotionPreference(true);
  assert(!motionAllowed());
});

test("short panel reveals land immediately on reduced motion and yield to manual scrolling",t=>{
  const f=fixture(t);f.bind();
  const panel={
    scrollLeft:0,scrollTop:0,isConnected:true,
    scrollBy({left,top}:ScrollToOptions){this.scrollLeft+=left??0;this.scrollTop+=top??0;},
    scrollTo({left,top}:ScrollToOptions){this.scrollLeft=left??0;this.scrollTop=top??0;},
  };
  const element=panel as unknown as HTMLElement;
  motionScroll(element,{left:120});
  assert.equal(panel.scrollLeft,120);assert.equal(f.frames.size,0);
  f.toggle();
  motionScroll(element,{top:200});
  f.frame(performance.now()+40);
  assert(panel.scrollTop>0&&panel.scrollTop<200);
  f.system(true);
  assert.equal(panel.scrollTop,200);assert.equal(f.frames.size,0);
  f.system(false);
  motionScroll(element,{left:80});
  motionScroll(element,{left:40});
  assert.equal(f.frames.size,1);
  panel.scrollLeft=13;
  f.frame(performance.now()+100);
  assert.equal(panel.scrollLeft,13);assert.equal(f.frames.size,0);
});

test("the laser follows the pointer but skips or clears released trails on demand",t=>{
  const f=fixture(t);f.bind();
  const paths=new Set<unknown>();
  Object.assign(document,{createElementNS:()=>({
    append(node:unknown){paths.add(node);},remove(){paths.delete(this);},replaceChildren(){paths.clear();},setAttribute(){},
  })});
  const laser=new LaserPointer({append(){}} as unknown as HTMLElement);
  laser.sync({zoom:1,offset:{x:0,y:0}},400,300);
  const move=()=>laser.move([{x:10,y:10},{x:30,y:30}]);
  move();assert.equal(paths.size,1);laser.end();
  assert.equal(paths.size,0);assert.equal(f.frames.size,0);
  f.toggle();move();laser.end();move();
  assert.equal(paths.size,2);
  f.system(true);laser.clearReleased();
  assert.equal(paths.size,1);
  laser.end();assert.equal(paths.size,0);assert.equal(f.frames.size,0);
});
