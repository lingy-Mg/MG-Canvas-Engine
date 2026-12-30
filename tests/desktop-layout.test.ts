import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test,type TestContext} from "node:test";
import {
  defaultLayout,desktopItems,layoutKey,layoutPresetsKey,readLayout,readLayoutPresets,saveLayout,saveLayoutPresets,zoneIds,
} from "../app/desktop-layout.ts";
import {creationSections,dockStorageKey} from "../app/dock-preferences.ts";
import {applyLanguage} from "../app/i18n.ts";
import {arrangeCommands} from "../features/arrange.ts";
import {placeLayoutItem,hideLayoutItem} from "../app/layout-editor.ts";
import {visibleItems} from "../app/layout-slots.ts";
import {foldedDockItems} from "../app/dock-overflow.ts";

test("overflow reserves settings before taking the longest prefix in the saved order",()=>{
  assert.equal(visibleItems([],10,-1,34),0);
  assert.equal(visibleItems([32,44,32],108,2,32),3);
  assert.equal(visibleItems([32,44,32],96,2,32),1);
  assert.equal(visibleItems([32,44,32],96,0,32),1);
  assert.equal(visibleItems([140,32,32],80,2,32),0);
  assert.equal(visibleItems([32,44,32],80,-1,32),1);
});

test("the bottom dock can fold nonadjacent tools while protecting settings and the diagram tools",()=>{
  const order=["tool-image","tool-mind","tool-path","tool-select","tool-element-notes","tool-shapes","tool-connect","settings"];
  const items=order.map(id=>({id,width:id==="settings"?36:46}));
  const visible=(limit:number)=>{
    const folded=foldedDockItems(items,limit,46);
    return items.filter(item=>!folded.has(item.id)).map(item=>item.id);
  };
  assert.deepEqual(visible(358),order);
  assert.deepEqual(visible(357),["tool-mind","tool-path","tool-select","tool-shapes","tool-connect","settings"]);
  assert.deepEqual(visible(266),["tool-mind","tool-select","tool-shapes","tool-connect","settings"]);
  assert.deepEqual(visible(82),["settings"]);
  assert.deepEqual(visible(358),order);
});

function profile(t:TestContext){
  const records=new Map<string,string>(),reads:string[]=[],writes:string[]=[],locked:string[]=[];
  const store={
    getItem(key:string){reads.push(key);return records.get(key)??null;},
    setItem(key:string,value:string){writes.push(key);records.set(key,value);},
  };
  let queue=Promise.resolve();
  const locks={
    request<T>(key:string,fn:()=>T){
      const pending=queue.then(()=>{locked.push(key);return fn();});
      queue=pending.then(()=>{},()=>{});
      return pending;
    },
  };
  const host={localStorage:store,navigator:{locks},matchMedia:()=>({matches:false})};
  Object.defineProperty(globalThis,"window",{configurable:true,value:host});
  t.after(()=>Reflect.deleteProperty(globalThis,"window"));
  return {records,reads,writes,locked,host};
}

test("the seven zones and menus contain one copy of each persistent control",t=>{
  const {host,reads,writes}=profile(t),layout=defaultLayout();
  assert.deepEqual(readLayout(),{layout,revision:0,custom:false});
  assert.deepEqual(reads,[layoutKey,dockStorageKey]);
  assert.deepEqual(writes,[]);
  assert.deepEqual(Object.keys(layout.zones),zoneIds);
  assert.equal(zoneIds.length,7);
  assert.equal(layout.edge,"bottom");
  assert.equal(layout.labels,false);
  assert.equal(layout.keys,false);
  assert.deepEqual(layout.panels,{components:"left",properties:"right",hideComponents:false,hideProperties:false});
  assert.deepEqual(layout.zones.topRight,["properties","board-find","fit","zoom-out","zoom-reset","zoom-in"]);
  assert.deepEqual(layout.zones.bottomLeft,["announcement","undo","redo"]);
  assert.deepEqual(layout.zones.bottomRight,["theme"]);
  assert.deepEqual(layout.zones.menuRight,["share"]);
  assert.deepEqual(layout.more,["zen","fullscreen","settings","desktop-embed","desktop-always-on-top"]);
  assert.deepEqual(layout.hidden,["tool-multi","board-find"]);
  host.matchMedia=()=>({matches:true});
  assert.deepEqual(defaultLayout().hidden,[]);
  const ids=desktopItems().map(item=>item.id);
  assert.equal(new Set(ids).size,ids.length);
  assert.deepEqual([...Object.values(layout.zones).flat(),...layout.toolbox,...layout.more!].sort(),ids.filter(id=>!id.startsWith("cmd:")).sort());
  assert(!ids.some(id=>/^(desktop-(minimize|maximize|close)|cmd:window-close)$/.test(id)));
  for(const id of [...arrangeCommands,"copy","topic-align-left","project-export-png","open-project"])
    assert(ids.includes("cmd:"+id),id);
  layout.more!.splice(0);
  assert(defaultLayout().more!.includes("settings"));
});

test("old Windows layouts fold the stock actions and keep moved and hidden shortcuts",t=>{
  const {records,writes}=profile(t),stock=defaultLayout();
  const old={...structuredClone(stock),more:undefined};
  old.zones.menuRight.push("zen","fullscreen","settings");
  const load=()=>{records.set(layoutKey,JSON.stringify({version:1,revision:7,layout:old}));return readLayout();};
  assert.deepEqual(load(),{layout:stock,custom:false,revision:7});
  old.zones.menuRight.pop();
  old.zones.topLeft.push("settings");
  old.hidden.push("zen");
  const {layout}=load();
  assert.deepEqual(layout.zones.topLeft,["settings"]);
  assert.deepEqual(layout.zones.menuRight,old.zones.menuRight);
  assert.deepEqual(layout.more,["desktop-embed","desktop-always-on-top"]);
  assert.deepEqual(layout.hidden,old.hidden);
  assert.deepEqual(writes,[]);
});

test("More persists the chosen order, including an empty group, across windows and presets",async t=>{
  const {records}=profile(t),stock=defaultLayout();
  let layout=stock;
  for(const id of stock.more!)layout=placeLayoutItem(layout,id,"menuRight");
  assert.deepEqual(layout.more,[]);
  assert.equal(await saveLayout(layout,0),"ok");
  assert.deepEqual(readLayout().layout,layout);
  layout=placeLayoutItem(layout,"desktop-embed","more");
  layout=placeLayoutItem(layout,"settings","more","desktop-embed");
  assert.equal(await saveLayout(layout,1),"ok");
  assert.deepEqual(readLayout().layout,layout);
  assert(saveLayoutPresets([{name:"清爽",layout}]));
  assert.deepEqual(readLayoutPresets()[0].layout,layout);
  records.set(layoutKey,JSON.stringify({version:1,layout:{...layout,more:["settings","settings","share","zen","unknown","desktop-close"],hidden:[...layout.hidden,"settings"]}}));
  assert.deepEqual(readLayout().layout,layout);
});

test("toolbox moves keep one command, allow every surrounding tool and reopen across windows and presets",async t=>{
  const {records}=profile(t),initial=defaultLayout();
  const all=(layout:typeof initial)=>[...Object.values(layout.zones).flat(),...layout.toolbox];
  for(const id of initial.zones.center.filter(id=>id!=="tool-table")){
    const boxed=placeLayoutItem(initial,id,"toolbox","tool-stickers");
    assert.equal(boxed.toolbox[boxed.toolbox.indexOf("tool-stickers")-1],id);
    assert.deepEqual(all(boxed).sort(),all(initial).sort());
    assert(!boxed.hidden.includes(id));
  }
  for(const id of initial.toolbox){
    const pinned=placeLayoutItem(initial,id,"center","tool-mind");
    assert(!pinned.toolbox.includes(id));
    assert.deepEqual(all(pinned).sort(),all(initial).sort());
  }
  for(const id of ["settings","tool-table","status","filename"])assert.equal(placeLayoutItem(initial,id,"toolbox"),initial);
  let layout=placeLayoutItem(hideLayoutItem(initial,"tool-table"),"tool-interactions","toolbox","tool-gantt");
  assert(!layout.hidden.includes("tool-table"));
  layout=placeLayoutItem(layout,"tool-stickers","topRight");
  layout=placeLayoutItem(layout,"cmd:duplicate","toolbox");
  layout=hideLayoutItem(layout,"tool-timer");
  assert.equal(await saveLayout(layout,0),"ok");
  assert.deepEqual(readLayout().layout,layout);
  readLayoutPresets();
  assert(saveLayoutPresets([{name:"学习",layout}]));
  assert.deepEqual(readLayoutPresets()[0].layout,layout);
  const damaged=structuredClone(layout);
  damaged.toolbox.push("tool-table","tool-stickers","tool-gantt","settings","unknown");
  records.set(layoutKey,JSON.stringify({version:1,layout:damaged}));
  assert.deepEqual(readLayout().layout,layout);
  const old={...initial,toolbox:undefined};
  records.set(layoutKey,JSON.stringify({version:1,layout:old}));
  assert.deepEqual(readLayout().layout,initial);
});

test("language changes only affect labels, with a shipped glyph for every item",t=>{
  t.after(()=>applyLanguage("zh-CN"));
  const before=desktopItems(),icons=readFileSync("app/glyphs.svg","utf8");
  for(const {id,icon} of before)assert(icons.includes('id="glyph-'+icon+'"'),id);
  assert.equal(before.find(it=>it.id==="cmd:copy")?.label,"复制");
  applyLanguage("en");
  const after=desktopItems();
  assert.deepEqual(after.map(it=>it.id),before.map(it=>it.id));
  assert.equal(after.find(it=>it.id==="cmd:copy")?.label,"Copy");
  for(const item of after){
    assert(item.label&&item.group,item.id);
    assert.doesNotMatch(item.group+item.label,/\p{Script=Han}/u);
  }
});

test("old hidden arrays and ordered tool layouts migrate without writing, including previous personal layouts",t=>{
  const {records,writes,reads}=profile(t);
  records.set(dockStorageKey,'["shapes","hand","keys","unknown","history","__proto__","shapes"]');
  const fromArray=readLayout();
  assert.equal(fromArray.custom,true);
  assert.deepEqual(fromArray.layout.hidden,["tool-multi","board-find","tool-hand","undo","redo","tool-shapes"]);
  assert.equal(fromArray.layout.keys,false);
  const old=JSON.stringify({
    hidden:["labels","element-notes"],order:["image","table","image","oops"],
    layouts:[{name:" 速写 ",hidden:["image"],order:["ink"]},{name:"速写",hidden:[]}],
  });
  records.set(dockStorageKey,old);
  const {layout,custom}=readLayout();
  assert(custom);
  assert(!layout.labels&&layout.keys);
  assert.deepEqual(layout.zones.center.slice(0,5),["tool-select","tool-hand","tool-multi","tool-image","tool-table"]);
  assert.equal(new Set(layout.zones.center).size,layout.zones.center.length);
  assert(layout.hidden.includes("tool-element-notes"));
  assert(!reads.includes(layoutPresetsKey));
  const restored=readLayoutPresets();
  assert.equal(restored.length,1);
  assert.equal(restored[0].name,"速写");
  assert.equal(restored[0].layout.zones.center[3],"tool-ink");
  assert(restored[0].layout.hidden.includes("tool-image"));
  assert.deepEqual(writes,[]);
  assert.equal(records.get(dockStorageKey),old);
  records.set(dockStorageKey,JSON.stringify({order:creationSections.flat().map(t=>t.id),layouts:[{name:"测试"}]}));
  assert.equal(readLayout().custom,false);
});

test("classic visibility migrates and round-trips without rewriting the icon preferences",async t=>{
  const {records}=profile(t),layout=defaultLayout(),classic={labels:true,keys:false};
  records.set(dockStorageKey,JSON.stringify({hidden:["labels","keys"],classic}));
  assert.deepEqual(readLayout(),{layout:{...layout,classic},revision:0,custom:true});
  assert.equal(await saveLayout({...layout,classic},0),"ok");
  assert.deepEqual(readLayout(),{layout:{...layout,classic},revision:1,custom:true});
  assert.equal(await saveLayout({...layout,classic:{labels:true,keys:true}},1),"ok");
  assert.deepEqual(readLayout(),{layout,revision:2,custom:false});
});

test("older desktop toolboxes gain visible to-do and tier list commands",t=>{
  const {records}=profile(t),stock=defaultLayout();
  const layout={...stock,toolbox:[...stock.toolbox.filter(id=>id!=="tool-todo"&&id!=="tool-tier"),"place-task-gantt","board-gantt"]};
  records.set(layoutKey,JSON.stringify({version:1,revision:3,layout}));
  assert.deepEqual(readLayout().layout,stock);
});

test("stock icon-only layouts skip projection, while saved display choices still project",async t=>{
  const {records}=profile(t),stock=defaultLayout();
  for(const old of [[],{},["labels","keys"],["unknown"],{hidden:false},{hidden:["labels","keys"]}]){
    records.set(dockStorageKey,JSON.stringify(old));
    assert.deepEqual(readLayout(),{layout:stock,custom:false,revision:0});
  }
  records.set(dockStorageKey,JSON.stringify({hidden:[]}));
  assert.deepEqual(readLayout(),{layout:{...stock,labels:true,keys:true},custom:true,revision:0});
  for(const layout of [stock,{...stock,labels:"false",keys:1},null,{}]){
    records.set(layoutKey,JSON.stringify({version:1,revision:3,layout}));
    assert.deepEqual(readLayout(),{layout:stock,custom:false,revision:3});
  }
  let revision=3;
  for(const [labels,keys] of [[true,false],[false,true],[true,true],[false,false]]){
    const layout={...stock,labels,keys};
    assert.equal(await saveLayout(layout,revision),"ok");
    assert.deepEqual(readLayout(),{layout,custom:labels||keys,revision:++revision});
  }
});

test("an applied snapshot is isolated from later draft changes, reads only the active layout and blocks stale edits",async t=>{
  const {records,reads,writes,locked}=profile(t);
  const first=readLayout(),second=readLayout();
  const next=first.layout;
  next.more=next.more!.filter(id=>id!=="settings");
  next.zones.center.unshift("settings","cmd:copy");
  next.zones.bottomRight.push("cmd:left","cmd:project-export-png");
  next.panels={components:"right",properties:"right",hideProperties:true,hideComponents:false};
  next.edge="top";
  next.hidden.push("tool-shapes","edit");
  const expected=structuredClone(next);
  const a=saveLayout(next,first.revision),b=saveLayout(second.layout,second.revision);
  next.edge="bottom";
  next.zones.center.pop();
  assert.deepEqual(await Promise.all([a,b]),["ok","conflict"]);
  assert.deepEqual(locked,[layoutKey,layoutKey]);
  assert.deepEqual(writes,[layoutKey]);
  reads.length=0;
  const saved=readLayout();
  assert.deepEqual(reads,[layoutKey]);
  assert.deepEqual(saved,{layout:expected,custom:true,revision:1});
  assert.equal(await saveLayout(defaultLayout(),saved.revision),"ok");
  assert.equal(readLayout().revision,2);
  assert.equal(await saveLayout(second.layout,1),"conflict");
  assert.deepEqual([...records.keys()],[layoutKey]);
});

test("reset uses the stock UI and keeps the revision, legacy presets and per-device defaults",async t=>{
  const {host,records,reads}=profile(t);
  const old=JSON.stringify({hidden:["history"],layouts:[{name:"草稿",hidden:["ink"]}]});
  records.set(dockStorageKey,old);
  const previous=readLayout();
  assert(previous.custom);
  assert.equal(await saveLayout(defaultLayout(),0),"ok");
  assert.deepEqual(JSON.parse(records.get(layoutKey)!),{version:1,revision:1,layout:null});
  host.matchMedia=()=>({matches:true});
  reads.length=0;
  assert.deepEqual(readLayout(),{layout:defaultLayout(),revision:1,custom:false});
  assert.deepEqual(reads,[layoutKey]);
  assert.equal(await saveLayout(previous.layout,0),"conflict");
  assert.equal(records.get(dockStorageKey),old);
  assert.equal(readLayoutPresets()[0].name,"草稿");
});

test("repair keeps settings reachable without filling empty regions or executing unknown commands",async t=>{
  const {records}=profile(t),layout=defaultLayout();
  for(const key of zoneIds)layout.zones[key]=[];
  layout.zones.topLeft.push("cmd:copy","cmd:copy","unknown","__proto__","cmd:window-close");
  layout.hidden=[...layout.more!,"settings","cmd:copy","save","__proto__"];
  const set=(data:unknown)=>records.set(layoutKey,JSON.stringify({version:1,revision:41,layout:data}));
  set({...layout,edge:"both",panels:{components:"bottom",properties:"center",hideProperties:"no"}});
  const fixed=readLayout();
  assert.equal(fixed.revision,41);
  assert.equal(fixed.layout.edge,"bottom");
  assert.deepEqual(fixed.layout.panels,defaultLayout().panels);
  assert.deepEqual(fixed.layout.zones.topLeft,["cmd:copy"]);
  const all=[...Object.values(fixed.layout.zones).flat(),...fixed.layout.more!];
  assert.equal(all.length,new Set(all).size);
  assert.deepEqual(all.filter(id=>!fixed.layout.hidden.includes(id)),["settings"]);
  assert.equal(await saveLayout(fixed.layout,fixed.revision),"ok");
  assert.deepEqual(readLayout().layout,fixed.layout);
  set({zones:{menuLeft:["settings","file"],menuRight:["settings"],center:null},hidden:["settings"]});
  const repaired=readLayout().layout;
  assert.deepEqual(repaired.zones.menuLeft,["settings","file","home","edit","arrange","export","filename","status"]);
  assert(!repaired.zones.menuRight.includes("settings")&&!repaired.hidden.includes("settings"));
  assert.deepEqual(repaired.zones.center,defaultLayout().zones.center);
});

test("autosaving workspaces omit the default save button but keep custom save shortcuts",t=>{
  const {records}=profile(t),layout=defaultLayout();
  assert(!layout.zones.menuLeft.includes("save"));
  assert(desktopItems().some(item=>item.id==="cmd:save"));
  for(const [zone,expected] of [["menuLeft",false],["topRight",true]] as const){
    const old=structuredClone(layout);
    old.zones[zone].push("save");
    records.set(layoutKey,JSON.stringify({version:1,revision:2,layout:old}));
    assert.equal(readLayout().layout.zones[zone].includes("cmd:save"),expected);
  }
});

test("saved personal layouts never activate themselves or overwrite a newer library revision",async t=>{
  const {records,writes}=profile(t),layout=defaultLayout();
  layout.edge="top";
  const presets=[{name:"  常用  ",layout},{name:"常用",layout:defaultLayout()},{name:" ",layout}];
  assert(saveLayoutPresets(presets));
  assert.deepEqual(readLayoutPresets(),[{name:"常用",layout}]);
  assert.deepEqual(readLayout(),{layout:defaultLayout(),revision:0,custom:false});
  assert.deepEqual(writes,[layoutPresetsKey]);
  const other=JSON.stringify({version:1,revision:2,layouts:[{name:"另一个窗口",layout}]});
  records.set(layoutPresetsKey,other);
  assert(!saveLayoutPresets([]));
  assert.equal(records.get(layoutPresetsKey),other);
  assert.equal(readLayoutPresets()[0].name,"另一个窗口");
  assert(saveLayoutPresets([]));
  assert.deepEqual(readLayoutPresets(),[]);
  assert.equal(await saveLayout(layout,0),"ok");
  assert.deepEqual(readLayoutPresets(),[]);
});

test("blocked storage, failed writes, malformed data and downgrade cannot silently overwrite a working layout",async t=>{
  const {records,host,writes}=profile(t),defaults=defaultLayout();
  for(const raw of ["{","null","[]",'{"version":1,"layout":"oops","revision":-1}']){
    records.set(layoutKey,raw);
    assert.deepEqual(readLayout().layout,defaults);
  }
  const future=JSON.stringify({version:2,revision:8,data:"new"});
  records.set(layoutKey,future);records.set(layoutPresetsKey,future);
  assert.equal(await saveLayout(defaults,readLayout().revision),"error");
  assert(!saveLayoutPresets([]));
  assert.equal(records.get(layoutKey),future);
  assert.equal(records.get(layoutPresetsKey),future);
  records.delete(layoutKey);records.delete(layoutPresetsKey);
  host.localStorage.setItem=()=>{throw Error("quota");};
  assert.equal(await saveLayout(defaults,0),"error");
  assert(!saveLayoutPresets([]));
  Object.defineProperty(host,"localStorage",{get(){throw Error("blocked");}});
  assert.deepEqual(readLayout(),{layout:defaults,custom:false,revision:0});
  assert.deepEqual(readLayoutPresets(),[]);
  assert.equal(await saveLayout(defaults,0),"error");
  assert(!saveLayoutPresets([]));
  assert.deepEqual(writes,[]);
});
