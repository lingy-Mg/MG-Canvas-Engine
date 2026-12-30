import assert from "node:assert/strict";
import {test,type TestContext} from "node:test";
import {openEmbeddedWorkspace} from "../app/embedded-workspace.ts";
import {blankBoard} from "../platform/project-format.ts";
import type {FromBoard,ToBoard} from "../platform/obsidian/protocol.ts";

function browserGlobal(t:TestContext,name:string,value:unknown){
  const previous=Object.getOwnPropertyDescriptor(globalThis,name);
  Object.defineProperty(globalThis,name,{configurable:true,value});
  t.after(()=>{if(previous)Object.defineProperty(globalThis,name,previous);else Reflect.deleteProperty(globalThis,name);});
}

// Exercise the plugin's actual data-obsidian entry and port handshake.
// The editor's own viewport sizing runs separately from this outer shell.
async function open(t:TestContext,preview:boolean){
  const {port1,port2}=new MessageChannel();
  const lifetime=new AbortController();
  t.after(()=>{lifetime.abort();port1.close();port2.close();});
  port2.onmessage=({data}:MessageEvent<FromBoard>)=>{
    if(data.type==="ready")port2.postMessage({type:"load",data:blankBoard("画板"),preview,dark:false} satisfies ToBoard);
  };
  const surface=Object.assign(new EventTarget(),{setAttribute(){},removeAttribute(){}});
  const buttons=Array.from({length:4},()=>({onclick:()=>{}}));
  const shell={
    querySelector:(selector:string)=>selector===".board-surface"?surface:{},
    querySelectorAll:()=>buttons,
  };
  const html={dataset:{boardMode:""}};
  browserGlobal(t,"window",Object.assign(new EventTarget(),{parent:{},__mgBoardPort:Promise.resolve(port1)}));
  browserGlobal(t,"document",Object.assign(new EventTarget(),{
    documentElement:html,createElement:()=>shell,body:{append(){}},
  }));
  const frames:FrameRequestCallback[]=[];
  browserGlobal(t,"requestAnimationFrame",(draw:FrameRequestCallback)=>frames.push(draw));
  let disconnects=0;
  const observers:((entries:{contentRect:{width:number;height:number}}[])=>void)[]=[];
  browserGlobal(t,"ResizeObserver",class{
    constructor(callback:typeof observers[number]){observers.push(callback);}
    observe(target:unknown){assert.strictEqual(target,html);}
    disconnect(){disconnects++;}
  });
  const marker={hasAttribute:(key:string)=>key==="data-obsidian",remove(){}};
  const workspace=await openEmbeddedWorkspace({} as HTMLElement,marker as unknown as HTMLElement);
  let fits=0;
  workspace.bind({fit(){fits++;},zoomAt(){},pan(){}},lifetime.signal);
  for(const draw of frames)draw(0);
  const resize=(width:number,height:number)=>{
    for(const notify of observers)notify([{contentRect:{width,height}}]);
  };
  return {mode:html.dataset.boardMode,resize,workspace,port2,lifetime,
    fit:()=>buttons[1].onclick(),counts:()=>({fits,frames:frames.length,observers:observers.length,disconnects})};
}

test("editable Obsidian tabs leave the camera to the editor even on repeated hide and split changes",{timeout:3000},async t=>{
  const view=await open(t,false);
  assert.equal(view.mode,"edit");
  for(let i=0;i<50;i++){
    view.resize(1000,700);
    view.resize(0,0);
    view.resize(600,700);
  }
  assert.deepEqual(view.counts(),{fits:0,frames:0,observers:0,disconnects:0});
});

test("Obsidian previews refit only at positive size changes and preserve explicit object navigation",{timeout:3000},async t=>{
  const view=await open(t,true);
  assert.equal(view.mode,"preview");
  view.resize(640,360);
  for(let i=0;i<50;i++){
    view.resize(640,0);
    view.resize(0,360);
    view.resize(0,0);
    view.resize(640,360);
  }
  assert.deepEqual(view.counts(),{fits:1,frames:0,observers:1,disconnects:0});
  view.resize(800,360);
  assert.equal(view.counts().fits,2);
  const focused=Promise.withResolvers<void>();
  view.workspace.obsidian!.bind({
    theme(){},focusObject(){focused.resolve();return true;},
  } as never,view.lifetime.signal);
  view.port2.postMessage({type:"focus",objectId:"target"} satisfies ToBoard);
  await focused.promise;
  view.resize(800,500);
  assert.equal(view.counts().fits,2);
  view.fit();
  assert.equal(view.counts().fits,3);
  view.lifetime.abort();
  view.resize(900,500);
  assert.deepEqual(view.counts(),{fits:3,frames:0,observers:1,disconnects:1});
});
