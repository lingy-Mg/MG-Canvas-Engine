import assert from "node:assert/strict";
import {test,type TestContext} from "node:test";
import {setImmediate} from "node:timers/promises";
import type {SoftwareUpdateStatus as Status,SoftwareUpdateAction as Action} from "../app/desktop-bridge.ts";
import {createSoftwareUpdates} from "../app/desktop-software-update.ts";
import {groupNotes,installedNotes} from "../app/software-update-notes.ts";
import {currentBuild,showReadyNotice,transferProgress,updateDisplay,updateError,updateScope} from "../app/software-update-view.ts";
import {settingsFor,quickSettingsFor,visibleSettings} from "../app/settings-catalog.ts";
import {applyLanguage} from "../app/i18n.ts";

const base:Status={supported:true,testBuild:false,enabled:false,phase:"idle",current:"0.9.2",windows:1,prompt:false,received:0,revision:1};
function fixture(t:TestContext,respond:(action:Action)=>Status|Promise<Status>){
  const lifetime=new AbortController(),calls:Action[]=[];
  const win=Object.assign(new EventTarget(),{__MGCANVAS_MINIMIZED__:false});
  const doc=Object.assign(new EventTarget(),{hidden:false,active:true,busy:false,hasFocus(){return this.active;},
    querySelector(){return this.busy?{}:null;}});
  const app=createSoftwareUpdates(async action=>{calls.push(action);return respond(action);});
  for(const [name,value] of [["window",win],["document",doc]] as const){
    const original=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{value,configurable:true});
    t.after(()=>{
      if(original)Object.defineProperty(globalThis,name,original);
      else Reflect.deleteProperty(globalThis,name);
    });
  }
  t.after(()=>lifetime.abort());
  const event=(name:string)=>win.dispatchEvent(new Event(name));
  return {app,doc,win,calls,lifetime,start:(canPrompt=()=>true)=>app.start(lifetime.signal,canPrompt),
    focus:()=>event("focus"),notify:()=>event("mgcanvas-software-update"),visible:()=>event("mgcanvas-window-visibility")};
}

test("only supported native platforms offer update settings in both Lite and Pro",t=>{
  t.after(()=>applyLanguage("zh-CN"));
  for(const language of ["zh-CN","en"] as const){
    applyLanguage(language);
    for(const surface of ["windows","mac","web","offline","native","android"] as const){
      for(const supported of [false,true]){
        const pages=settingsFor(surface,supported),available=supported&&["windows","mac","android"].includes(surface);
        assert.equal(quickSettingsFor(surface,supported).some(g=>g.items.some(i=>i.id==="softwareUpdate")),available);
        for(const query of ["GitHub","自动更新","check update"]){
          const result=visibleSettings(pages,undefined,query);
          assert.deepEqual([...result.items],available?["softwareUpdate"]:[]);
          assert.deepEqual([...result.pages],available?[surface==="android"?"appearance":"project"]:[]);
        }
      }
    }
  }
});

test("local test builds use the public stable channel without changing the opt-in or release UI",t=>{
  t.after(()=>applyLanguage("zh-CN"));
  const local={...base,testBuild:true};
  for(const language of ["zh-CN","en"] as const){
    applyLanguage(language);
    const english=language==="en";
    assert.equal(currentBuild(local),english?"Local test build 0.9.2":"本机测试版 0.9.2");
    assert.equal(currentBuild(base),english?"Current version 0.9.2":"当前版本 0.9.2");
    for(const enabled of [false,true]){
      assert.match(updateScope({...local,enabled}),english?/newer stable releases from GitHub/:/版本号更高的 GitHub 正式版/);
      assert.doesNotMatch(updateScope({...base,enabled}),/正式版|stable releases/);
    }
    assert.equal(updateDisplay(local).action,"check");
    assert.equal(updateDisplay({...local,phase:"latest"}).title,english?"No newer stable release":"暂无版本号更高的正式版");
    assert.equal(updateDisplay({...base,phase:"latest"}).title,english?"You’re up to date":"已是最新版本");
    const missing=updateDisplay({...local,phase:"error",error:"unavailable"});
    assert.match(missing.detail,english?/Stable release information/:/正式版更新清单/);
    assert.equal(missing.action,"check");
    const found=updateDisplay({...local,phase:"available",version:"0.9.3"});
    assert.match(found.title,english?/Stable release 0\.9\.3/:/正式版 0\.9\.3/);
    assert.equal(found.action,"download");
  }
});

test("new installation waits for foreground, recovery and other dialogs; dismissal leaves updates off",async t=>{
  const {app,win,doc,calls,start,focus,visible,notify}=fixture(t,action=>
    action==="status"||action==="prompt"?{...base,prompt:true}:{...base,revision:2});
  let recovering=true;
  win.__MGCANVAS_MINIMIZED__=true;
  start(()=>!recovering);
  await setImmediate();
  assert.deepEqual(calls,[]);
  win.__MGCANVAS_MINIMIZED__=false;
  visible();await setImmediate();
  recovering=false;doc.busy=true;focus();
  doc.busy=false;doc.active=false;focus();
  assert.deepEqual(calls,["status"]);
  doc.active=true;focus();focus();await setImmediate();
  assert.deepEqual(calls,["status","prompt"]);
  assert.equal(app.snapshot().panel,"intro");
  assert.equal(app.snapshot().status?.enabled,false);
  await Promise.all([app.shown(),app.shown()]);
  app.dismiss();await setImmediate();focus();notify();await setImmediate();
  assert.deepEqual(calls,["status","prompt","shown","disable","status"]);
  assert.equal(app.snapshot().panel,undefined);
  assert.equal(app.snapshot().status?.enabled,false);
});

test("another window wins the prompt; opening and closing settings never opts in",async t=>{
  let pending=true;
  const {app,calls,start,focus}=fixture(t,action=>{
    if(action==="prompt")pending=false;
    return {...base,prompt:pending};
  });
  start();await setImmediate();
  assert.equal(app.snapshot().panel,undefined);
  app.settings();await app.shown();app.dismiss();focus();await setImmediate();
  assert.deepEqual(calls,["status","prompt","status"]);
});

test("an early native refusal rechecks eligibility, then focus and repeated events cannot claim twice",async t=>{
  t.mock.timers.enable({apis:["setTimeout","setInterval"]});
  let ready=false;
  const {app,start,calls,focus,notify}=fixture(t,action=>({...base,prompt:action==="status"||ready}));
  start();await setImmediate();
  assert.equal(app.snapshot().panel,undefined);
  ready=true;
  t.mock.timers.tick(1000);await setImmediate();
  assert.equal(app.snapshot().panel,"intro");
  assert.equal(app.snapshot().status?.prompt,false);
  app.dismiss();await setImmediate();
  focus();notify();await setImmediate();
  t.mock.timers.tick(5000);await setImmediate();
  assert.equal(app.snapshot().panel,undefined);
  assert.deepEqual(calls,["status","prompt","status","prompt","disable","status"]);
});

test("a claim alone never consumes onboarding if its window is destroyed before showing",async t=>{
  const {app,calls,lifetime,start}=fixture(t,()=>({...base,prompt:true}));
  start();await setImmediate();
  lifetime.abort();
  await app.shown();
  assert.deepEqual(calls,["status","prompt"]);
});

test("a failed opt-out can be saved again without enabling or checking",async t=>{
  let fail=true;
  const {app,start,calls}=fixture(t,action=>{
    if(action==="status"||action==="tick")return {...base,enabled:true};
    if(action==="disable"&&fail)return {...base,phase:"error",revision:2,error:"preferences"};
    return {...base,revision:3};
  });
  start();await setImmediate();app.settings();
  await app.choose("disable");
  fail=false;
  const result=updateDisplay(app.snapshot().status!);
  assert.equal(result.action,"disable");
  await app.choose(result.action);
  assert.equal(app.snapshot().status?.enabled,false);
  assert.equal(app.snapshot().status?.error,undefined);
  assert.deepEqual(calls,["status","tick","disable","disable"]);
});

test("a late result cannot re-enable updates or resurrect a closed window",async t=>{
  const old=Promise.withResolvers<Status>();
  let next:Status={...base,prompt:true};
  const {app,calls,start,notify,lifetime}=fixture(t,action=>{
    if(action==="enable")return old.promise;
    return next;
  });
  start();await setImmediate();
  const waiting=app.choose("enable");
  assert.equal(app.snapshot().panel,undefined);
  assert.equal(app.snapshot().status?.enabled,false);
  next={...base,revision:4};notify();await setImmediate();
  old.resolve({...base,revision:3,enabled:true,phase:"checking"});await waiting;
  assert.equal(app.snapshot().status?.enabled,false);
  lifetime.abort();notify();
  assert.deepEqual(calls,["status","prompt","enable","status"]);
  assert.equal(app.supported(),false);
});

test("configured clients schedule checks only while visible and show the completion notice once",async t=>{
  t.mock.timers.enable({apis:["setTimeout","setInterval"]});
  let consumed=false;
  const {app,start,calls,doc,focus}=fixture(t,action=>{
    const updated=!consumed;
    if(action==="prompt")consumed=true;
    return {...base,enabled:true,updated};
  });
  start();await setImmediate();
  assert.equal(app.snapshot().updated,true);
  assert.equal(app.snapshot().panel,undefined);
  assert.deepEqual(calls,["status","prompt","tick"]);
  await Promise.all([app.shown(),app.shown()]);
  assert.equal(calls.filter(c=>c==="shown").length,1);
  const elapsed=30*60*1000;
  t.mock.timers.tick(elapsed);await setImmediate();
  assert.equal(app.snapshot().updated,false);
  focus();doc.hidden=true;doc.dispatchEvent(new Event("visibilitychange"));
  t.mock.timers.tick(elapsed);await setImmediate();
  assert.equal(calls.filter(c=>c==="tick").length,2);
  doc.hidden=false;doc.dispatchEvent(new Event("visibilitychange"));await setImmediate();
  assert.equal(calls.filter(c=>c==="tick").length,3);
  assert.equal(calls.filter(c=>c==="prompt").length,1);
});

test("claiming an upgrade without displaying it does not consume the success message",async t=>{
  const {app,start,lifetime,calls}=fixture(t,()=>({...base,updated:true}));
  start();await setImmediate();
  assert.equal(app.snapshot().updated,true);
  lifetime.abort();await app.shown();
  assert.deepEqual(calls,["status","prompt"]);
});

test("the success notice gets its reading time after mounting and after restoring a minimized window",async t=>{
  t.mock.timers.enable({apis:["setTimeout","setInterval"]});
  let claimed=false;
  const {app,start,win,visible,calls}=fixture(t,action=>{
    const updated=!claimed;
    if(action==="prompt")claimed=true;
    return {...base,updated};
  });
  start();await setImmediate();
  t.mock.timers.tick(9000);
  assert.equal(app.snapshot().updated,true);
  await app.shown();
  win.__MGCANVAS_MINIMIZED__=true;visible();
  t.mock.timers.tick(9000);
  assert.equal(app.snapshot().updated,true);
  win.__MGCANVAS_MINIMIZED__=false;visible();await setImmediate();
  t.mock.timers.tick(7999);
  assert.equal(app.snapshot().updated,true);
  t.mock.timers.tick(1);
  assert.equal(app.snapshot().updated,false);
  assert.deepEqual(calls,["status","prompt","shown","status"]);
});

test("reading Recap before a delayed success claim avoids a second invitation",async t=>{
  t.mock.timers.enable({apis:["setTimeout","setInterval"]});
  const claim=Promise.withResolvers<Status>();
  const {app,start,calls}=fixture(t,action=>action==="prompt"?claim.promise:{...base,updated:action==="status"});
  start();await setImmediate();
  app.settings();app.recap();await app.shown();
  assert.deepEqual(calls,["status","prompt"]);
  claim.resolve({...base,updated:true,revision:2});await setImmediate();
  assert.equal(app.snapshot().panel,"recap");
  assert.deepEqual(calls,["status","prompt","shown"]);
  app.dismiss();t.mock.timers.tick(1000);await setImmediate();
  assert.ok(!app.snapshot().updated);
  assert.deepEqual(calls,["status","prompt","shown"]);
});

test("closing and reopening settings invalidates delayed reviews, even for the same package",async t=>{
  const ready:Status={...base,phase:"ready",version:"0.9.3"};
  const first=Promise.withResolvers<Status>(),second=Promise.withResolvers<Status>();
  let next=first;
  const {app,start,calls}=fixture(t,action=>action==="review"?next.promise:ready);
  start();await setImmediate();app.settings();
  const pending=app.confirm();
  void app.confirm();
  assert.deepEqual(calls,["status","review"]);
  app.dismiss();app.settings();
  next=second;
  const current=app.confirm();
  first.resolve({...ready,dirty:1});await pending;
  assert.equal(app.snapshot().panel,"settings");
  assert.ok(app.snapshot().review);
  second.resolve({...ready,dirty:0});await current;
  assert.equal(app.snapshot().panel,"confirm");
  assert.equal(app.snapshot().dirty,0);
  assert.ok(!app.snapshot().review);
  app.dismiss();await setImmediate();app.settings();
  next=Promise.withResolvers<Status>();
  const old=app.confirm();app.recap();app.settings();
  next.reject(Error("closed window"));await old;
  assert.equal(app.snapshot().warning,undefined);
  assert.equal(app.snapshot().panel,"settings");
});

test("a late IPC error cannot reopen dismissed settings or a deferred installation",async t=>{
  const check=Promise.withResolvers<Status>();
  let state=base;
  const {app,start,notify}=fixture(t,action=>{
    if(action==="check")return check.promise;
    if(action==="later")throw Error("already replaced");
    return state;
  });
  start();await setImmediate();app.settings();
  const pending=app.choose("check");app.dismiss();
  check.reject(Error("network"));await pending;
  assert.equal(app.snapshot().panel,undefined);
  state={...base,phase:"ready",version:"0.9.3",revision:2};notify();await setImmediate();
  app.settings();await app.confirm();app.dismiss();await setImmediate();
  assert.equal(app.snapshot().panel,undefined);
});

test("manual download keeps consent off; installation needs a separate confirmation for the same version",async t=>{
  let next=base;
  const {app,calls,start,notify}=fixture(t,()=>next);
  start();await setImmediate();
  app.settings();
  next={...base,phase:"available",version:"0.9.3",revision:2};
  await app.choose("check");
  assert.equal(updateDisplay(app.snapshot().status!).action,"download");
  next={...next,phase:"downloading",revision:3};
  await app.choose("download");
  app.dismiss();
  assert.deepEqual(calls,["status","check","download"]);
  next={...next,phase:"verifying",revision:4};notify();await setImmediate();
  assert.equal(updateDisplay(app.snapshot().status!).action,"cancel");
  next={...next,phase:"ready",revision:5};notify();await setImmediate();
  app.settings();await app.choose("install");
  assert.ok(!calls.includes("install"));
  next={...next,windows:3};
  await app.confirm();
  assert.equal(app.snapshot().status?.windows,3);
  next={...next,later:"0.9.3",revision:6};
  app.dismiss();await setImmediate();
  assert.equal(calls.at(-1),"later");
  assert.equal(app.snapshot().status?.later,"0.9.3");
  app.settings();await app.confirm();
  next={...next,version:"0.9.4",revision:7};notify();await setImmediate();
  assert.equal(app.snapshot().panel,"settings");
  await app.confirm();
  next={...next,phase:"preparing",revision:8};
  await app.choose("install");
  assert.equal(app.snapshot().panel,undefined);
  assert.equal(calls.filter(c=>c==="install").length,1);
  assert.ok(!calls.includes("enable"));
});

test("an unsaved board requires another choice, and a changed window count invalidates consent",async t=>{
  let state:Status={...base,phase:"ready",version:"0.9.3"};
  const {app,start,calls,notify}=fixture(t,action=>action==="review"?{...state,dirty:1}:state);
  start();await setImmediate();
  app.settings();await app.confirm();
  await app.choose("install");
  assert.equal(app.snapshot().panel,"save");
  assert.ok(!calls.includes("install"));
  state={...state,windows:2,revision:2};
  notify();await setImmediate();
  assert.equal(app.snapshot().panel,"settings");
  await app.choose("install");
  assert.ok(!calls.includes("install"));
  await app.confirm();await app.choose("install");
  app.dismiss();await setImmediate();
  assert.equal(calls.at(-1),"later");
  assert.ok(!calls.includes("install"));
  app.settings();await app.confirm();await app.choose("install");await app.choose("install");
  assert.equal(calls.filter(action=>action==="install").length,1);
});

test("Android waits for a local save, unlocks after a permission prompt and only retries on request",async t=>{
  let state:Status={...base,phase:"ready",version:"0.9.3"};
  let dirty=true,locked=false,permission=false,canSave=false;
  const {app,calls,lifetime,focus}=fixture(t,action=>{
    if(action==="install"){
      assert.ok(locked);
      state={...state,revision:state.revision+1,error:permission?undefined:"permission",later:permission?state.version:undefined};
    }
    return state;
  });
  const saves:boolean[]=[];
  app.start(lifetime.signal,()=>true,{platform:"android",dirty:()=>dirty,prepare:async save=>{
    saves.push(save);
    if(!canSave)return;
    locked=true;dirty=false;
    return ()=>{locked=false;};
  }});
  await setImmediate();
  app.settings();await app.confirm();await app.choose("install");
  assert.equal(app.snapshot().panel,"save");
  await app.choose("install");
  assert.equal(app.snapshot().warning,"busy");
  assert.equal(app.snapshot().panel,"settings");
  assert.ok(!calls.includes("install"));
  canSave=true;
  await app.confirm();await app.choose("install");await app.choose("install");
  assert.equal(app.snapshot().status?.error,"permission");
  assert.equal(app.snapshot().panel,"settings");
  assert.equal(updateDisplay(app.snapshot().status!).label,"重试安装");
  assert.ok(!locked);
  permission=true;focus();await setImmediate();
  assert.equal(calls.filter(action=>action==="install").length,1);
  await app.confirm();await app.choose("install");
  assert.equal(calls.filter(action=>action==="install").length,2);
  assert.deepEqual(saves,[true,true,false]);
  assert.ok(!locked);
  assert.equal(app.snapshot().panel,undefined);
  assert.equal(app.snapshot().status?.later,state.version);
  assert.ok(!calls.includes("enable"));
});

test("macOS refuses stale or hidden DMG handoffs and unlocks after a failed launch",async t=>{
  let state:Status={...base,phase:"ready",version:"0.9.3"};
  const {app,lifetime,notify,calls,doc}=fixture(t,action=>{
    if(action==="install")throw Error("launch failed");
    return state;
  });
  let unlocks=0;
  const saved=Promise.withResolvers<void>();
  app.start(lifetime.signal,()=>true,{platform:"mac",dirty:()=>false,prepare:async()=>{
    await saved.promise;
    return ()=>{unlocks++;};
  }});
  await setImmediate();
  app.settings();await app.confirm();
  const launch=app.choose("install");
  state={...state,version:"0.9.4",revision:3};
  notify();await setImmediate();saved.resolve();await launch;
  assert.equal(unlocks,1);
  assert.equal(app.snapshot().warning,"busy");
  doc.hidden=true;await app.confirm();await app.choose("install");
  assert.equal(unlocks,2);
  assert.ok(!calls.includes("install"));
  doc.hidden=false;await app.confirm();await app.choose("install");
  assert.equal(unlocks,3);
  assert.equal(calls.at(-1),"install");
  assert.equal(app.snapshot().warning,"install");
  assert.equal(app.snapshot().panel,"settings");
});

test("the installer keeps the save barrier until the host completes, even if the WebView misses the event",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  let state:Status={...base,phase:"ready",version:"0.9.3"},locked=false;
  const {app,lifetime,calls}=fixture(t,action=>{
    if(action==="install")state={...state,revision:2,phase:"preparing"};
    return state;
  });
  app.start(lifetime.signal,()=>true,{platform:"android",dirty:()=>false,prepare:async()=>{
    locked=true;return ()=>{locked=false;};
  }});
  await setImmediate();
  app.settings();await app.confirm();
  const installing=app.choose("install");await setImmediate();
  assert.ok(locked);
  assert.equal(app.snapshot().status?.phase,"preparing");
  assert.equal(app.snapshot().panel,undefined);
  state={...state,revision:3,phase:"ready",error:"permission"};
  t.mock.timers.tick(1500);await installing;
  assert.ok(!locked);
  assert.equal(app.snapshot().panel,"settings");
  t.mock.timers.tick(3000);await setImmediate();
  assert.deepEqual(calls,["status","review","install","status"]);
});

test("only known totals yield percentages; verification and failure do not offer installation",t=>{
  t.after(()=>applyLanguage("zh-CN"));
  assert.equal(transferProgress({...base,received:10}).percent,undefined);
  assert.equal(transferProgress({...base,received:999,size:1000}).percent,99);
  assert.equal(transferProgress({...base,received:1000,size:1000}).percent,100);
  applyLanguage("en");
  for(const code of ["network","unavailable","invalid","signature","storage","space","busy","install","permission","preferences"]){
    const result=updateDisplay({...base,phase:"error",error:code});
    assert.equal(result.action,code==="preferences"?"disable":"check");
    assert.doesNotMatch(result.detail,/\p{Script=Han}/u);
  }
  assert.match(updateError("space","36 MB"),/36 MB/);
  assert.equal(updateDisplay({...base,phase:"verifying"}).action,"cancel");
  assert.equal(updateDisplay({...base,phase:"ready",version:"0.9.3"}).title,"0.9.3 is ready");
});

test("a different window deferring an update only hides the same version's notice",async t=>{
  let state:Status={...base,phase:"ready",version:"0.9.3"};
  const {app,start,notify,calls}=fixture(t,()=>state);
  start();await setImmediate();
  assert.ok(showReadyNotice(app.snapshot().status!));
  state={...state,later:"0.9.3",revision:2};notify();await setImmediate();
  assert.ok(!showReadyNotice(app.snapshot().status!));
  app.settings();
  assert.equal(updateDisplay(app.snapshot().status!).action,"confirm");
  app.dismiss();
  state={...state,version:"0.9.4",revision:3};notify();await setImmediate();
  assert.ok(showReadyNotice(app.snapshot().status!));
  assert.deepEqual(calls,["status","status","status"]);
});

test("signed notes are read locally on demand and an old reply never belongs to a new package",async t=>{
  const first={...base,phase:"available",version:"0.9.3",notesId:"a"} as const;
  const entry={version:first.version,title:"更方便的搜索",changes:["可搜索画板文字。"]};
  const delayed=Promise.withResolvers<Status>();
  let current:Status=first;
  let response:Status|Promise<Status>=delayed.promise;
  const {app,calls,start,notify}=fixture(t,action=>action==="notes"?response:current);
  start();await setImmediate();app.settings();
  assert.equal(await app.notes("0.9.2","a"),undefined);
  assert.deepEqual(calls,["status"]);
  const pending=app.notes(first.version,"a");
  current={...first,revision:2,notesId:"b"};
  notify();await setImmediate();
  delayed.resolve({...first,notes:entry});
  assert.equal(await pending,undefined);
  response={...current,notes:{...entry,version:"0.9.4"}};
  assert.equal(await app.notes(first.version,"b"),undefined);
  response={...current,notes:entry};
  assert.deepEqual(await app.notes(first.version,"b"),entry);
  assert.equal(app.snapshot().status?.enabled,false);
  assert.ok(calls.every(action=>action==="status"||action==="notes"));
});

test("a background manual result links to its notes once and cancellation does not announce it again",async t=>{
  let current=base;
  const {app,start,notify}=fixture(t,()=>current);
  start();await setImmediate();app.settings();
  current={...base,phase:"checking",revision:2};
  await app.choose("check");app.dismiss();
  current={...base,phase:"available",version:"0.9.3",revision:3};
  notify();await setImmediate();
  assert.equal(app.snapshot().discovered,true);
  app.settings();app.dismiss();
  assert.ok(!app.snapshot().discovered);
  current={...current,phase:"downloading",revision:4};
  notify();await setImmediate();
  current={...current,phase:"available",revision:5};
  notify();await setImmediate();
  assert.ok(!app.snapshot().discovered);
});

test("a success notice opens the exact installed archive even if a newer package is ready",async t=>{
  const {app,start,calls}=fixture(t,action=>({...base,phase:"ready",version:"0.9.4",notesId:"target",updated:action!=="notes"}));
  const archive=["0.9.4","0.9.2","0.9.1"].map(version=>({version,title:version,changes:["测试"]}));
  start();await setImmediate();
  assert.ok(app.snapshot().updated);
  app.recap();
  await app.shown();
  assert.equal(app.snapshot().panel,"recap");
  assert.equal(app.snapshot().updated,false);
  assert.equal(installedNotes(archive,app.snapshot().status!.current),archive[1]);
  assert.equal(installedNotes(archive,"0.9.3"),undefined);
  app.dismiss();app.settings();app.recap();
  assert.equal(app.snapshot().panel,"recap");
  assert.deepEqual(calls,["status","prompt","shown"]);
});

test("release highlights span categories, prefer desktop changes and retain every original detail",()=>{
  const list=["Obsidian 新增笔记库。","新增日志。可按版本搜索。","修复窗口闪烁。","【安全】核对来源。","【优化】打开大文件更快。","Mac 新增快捷键。"];
  const {sections,more}=groupNotes(list);
  assert.ok(more);
  assert.deepEqual(sections.map(group=>group.kind),["new","improved","fixed","security"]);
  assert.deepEqual(sections.flatMap(group=>group.highlights),["新增日志。","打开大文件更快。","修复窗口闪烁。","核对来源。"]);
  assert.deepEqual(sections.flatMap(group=>group.all).sort(),list.map(line=>line.replace(/^【.+?】/,"")).sort());
  assert.equal(groupNotes(["优化显示。","修复复制。"]).more,false);
  const long="【新增】"+"🧡".repeat(220);
  const result=groupNotes([long]);
  assert.ok(result.more);
  assert.equal(result.sections[0].highlights[0],"🧡".repeat(46)+"…");
  assert.equal(result.sections[0].all[0],long.slice(4));
});

test("release highlights follow the native host while the full log spans all platforms",()=>{
  const changes=["Windows 新增桌面功能。","macOS 新增窗口功能。","Android 新增触控功能。","修复显示。","优化打开速度。"];
  for(const [platform,index] of [["windows",0],["mac",1],["android",2]] as const){
    const {sections,more}=groupNotes(changes,platform);
    assert.ok(more);
    assert.deepEqual(sections[0].highlights,[changes[index]]);
    assert.deepEqual(sections[0].all,changes.slice(0,3));
  }
});
