import assert from "node:assert/strict";
import {setTimeout as delay} from "node:timers/promises";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
export {fixtures} from "./performance.mjs";

const mib=n=>Math.round(n/104857.6)/10;
const round=n=>Math.round(n*10)/10;

// The isolated instance reports its own process IDs. Never include another
// Obsidian instance or count shared pages twice as private allocations.
async function footprint(browser){
  if(process.platform!=="win32")return {};
  const {processInfo}=await browser.send("SystemInfo.getProcessInfo");
  const ids=processInfo.map(p=>p.id).filter(n=>Number.isSafeInteger(n)&&n>0);
  assert(ids.length);
  const script="Get-Process -Id "+ids.join(",")+" -ErrorAction SilentlyContinue | Select-Object Id,PrivateMemorySize64,WorkingSet64 | ConvertTo-Json -Compress";
  const {stdout}=await promisify(execFile)("powershell.exe",["-NoProfile","-NonInteractive","-Command",script],{windowsHide:true});
  const rows=[JSON.parse(stdout)].flat();
  const sum=(metric,filter=()=>true)=>mib(rows.filter(filter).reduce((n,row)=>n+row[metric],0));
  const renderers=processInfo.filter(p=>p.type==="renderer").map(p=>p.id);
  return {processes:rows.length,privateMiB:sum("PrivateMemorySize64"),rendererMiB:sum("PrivateMemorySize64",p=>renderers.includes(p.Id)),workingSetMiB:sum("WorkingSet64")};
}

async function switchBatch(page,names,laps){
  const samples=await page.evaluate(async({names,laps})=>{
    const {workspace}=window.app;
    const leaves=workspace.getLeavesOfType("mgcanvas-board");
    const targets=names.map(name=>leaves.find(l=>l.view.file?.path===name));
    const paint=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    const times=[];
    for(let i=0;i<laps;i++){
      for(const leaf of targets){
        const start=performance.now();
        workspace.setActiveLeaf(leaf,{focus:true});
        const activation=performance.now()-start;
        await paint();
        await paint();
        const frame=leaf.view.session?.frame;
        if(workspace.activeLeaf!==leaf||!frame?.loaded||frame.disposed||!frame.iframe.clientWidth)
          throw Error("Switch failed on "+leaf.view.file?.path);
        times.push([performance.now()-start,activation]);
      }
    }
    const active=workspace.activeLeaf.view.session.frame.iframe;
    const rect=active.getBoundingClientRect();
    if(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)!==active)
      throw Error("Another leaf intercepted the visible editor");
    for(const leaf of targets){
      const frame=leaf.view.session.frame.iframe;
      if(frame===active)continue;
      if(frame.getClientRects().length&&getComputedStyle(frame).visibility==="visible")
        throw Error("A hidden editor is still visible");
      if(document.activeElement===frame)throw Error("A hidden editor retained focus");
    }
    return times;
  },{names,laps});
  const sorted=samples.map(s=>s[0]).sort((a,b)=>a-b);
  const p=q=>round(sorted[Math.ceil(sorted.length*q)-1]);
  return {n:sorted.length,median:p(.5),p95:p(.95),max:p(1),over100:sorted.filter(t=>t>100).length,
    activationMean:round(samples.reduce((n,s)=>n+s[1],0)/samples.length)};
}

export async function measure({page,open,example,community}){
  const browser=await page.context().browser().newBrowserCDPSession();
  const client=await page.context().newCDPSession(page);
  await client.send("Performance.enable");
  const names=["Plan.mgcanvas",example,...Array.from({length:8},(_,i)=>"Large"+i+".mgcanvas")];
  await page.waitForFunction(()=>window.app.loadLocalStorage("map-it-out:board-links")?.rows?.length===18);
  const version=await page.evaluate(()=>{
    const {vault,plugins}=window.app;
    const m=window.stressCounts={boots:0,reads:0,writes:0};
    window.addEventListener("message",e=>{if(e.data?.type==="mg-boot")m.boots++;});
    for(const [method,key] of [["readBinary","reads"],["modifyBinary","writes"]]){
      const original=vault[method];
      vault[method]=function(file,...args){
        if(file.extension==="mgcanvas")m[key]++;
        return original.call(this,file,...args);
      };
    }
    return plugins.plugins["map-it-out"].manifest.version;
  });
  const quick=process.argv.includes("--quick");
  const batches=quick?2:process.argv.includes("--long")?30:10;
  console.log("Stress",JSON.stringify({host:await page.title(),version,community,boards:names.length,quick,batches,software:process.argv.includes("--software")}));
  // Sample natural growth during switches. Collect garbage only at stage
  // boundaries in the host. Out-of-process editors are included in Windows
  // private memory but not in host-only JS or DOM counters.
  const sample=async(stage,collect=false,timing={})=>{
    if(collect){
      await delay(450);
      await client.send("HeapProfiler.collectGarbage");
    }
    const heap=await client.send("Runtime.getHeapUsage");
    const dom=await client.send("Memory.getDOMCounters");
    const {metrics}=await client.send("Performance.getMetrics");
    const stats=Object.fromEntries(metrics.map(m=>[m.name,m.value]));
    const counters=await page.evaluate(()=>({...window.stressCounts,
      frames:document.querySelectorAll(".mgc-view iframe").length,
      editors:window.app.workspace.getLeavesOfType("mgcanvas-board").length,
      users:window.app.plugins.plugins["map-it-out"].workbench.users}));
    console.log("Sample",JSON.stringify({stage,collect,...timing,...counters,heapMiB:mib(heap.usedSize),
      buffersMiB:mib(heap.backingStorageSize),...dom,layouts:stats.LayoutCount,taskSeconds:round(stats.TaskDuration),...await footprint(browser)}));
    return counters;
  };
  await sample("idle",true);
  for(let cycle=1;cycle<=(quick?1:3);cycle++){
    for(const name of names){
      await open(name);
      await page.waitForFunction(name=>{
        const view=window.app.workspace.activeLeaf?.view;
        return view?.file?.path===name&&view.session?.frame.loaded;
      },name,{timeout:20000});
    }
    const start=await sample(cycle+"-open",true);
    assert.equal(start.editors,names.length);
    assert.equal(start.frames,names.length);
    for(let batch=1;batch<=(cycle===1?batches:1);batch++){
      const timing=await switchBatch(page,names,quick?3:10);
      const current=await sample(cycle+"-"+batch,false,timing);
      assert.deepEqual(current,start,"switching must retain the same editors without reads, writes or reloads");
    }
    await sample(cycle+"-retained",true);
    await page.evaluate(()=>{
      const {workspace}=window.app;
      for(const leaf of workspace.getLeavesOfType("mgcanvas-board"))leaf.detach();
    });
    await page.waitForFunction(()=>!window.app.workspace.getLeavesOfType("mgcanvas-board").length&&
      !window.app.plugins.plugins["map-it-out"].workbench.users);
    const closed=await sample(cycle+"-closed",true);
    assert.equal(closed.frames,0);
    assert.equal(closed.users,0);
  }
  if(!quick){
    await delay(16000);
    await sample("idle-after-release");
    await sample("final",true);
  }
  await client.detach();
  await browser.detach();
}
