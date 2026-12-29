import {test} from "node:test";
import assert from "node:assert/strict";
import {quickSettingsFor,visibleSettings,settingsFor,type SettingsSurface} from "../app/settings-catalog.ts";
import {bindCanvasBackground,bindCanvasSwitch,bindGroupIsolationPreferences,bindNoteStyle,bindSelectionPreferences} from "../app/canvas-preferences.ts";
import {WorkspaceUI} from "../app/react/workspace-ui.ts";
import {desktopDockEnabled,setDesktopDockEnabled,subscribeDesktopDock} from "../app/desktop-embed-preference.ts";

function results(surface:SettingsSurface,query=""):string[]{
  const catalog=settingsFor(surface);
  if(query)return [...visibleSettings(catalog,"canvas",query).items];
  return catalog.flatMap(page=>page.groups.flatMap(group=>group.items.map(item=>item.id)));
}

test("settings expose only the controls available on the current surface",()=>{
  for(const surface of ["windows","offline","native","android","web"] as const){
    const ids=results(surface);
    assert.equal(new Set(ids).size,ids.length);
    assert.equal(ids.includes("name"),surface==="windows"||surface==="android");
    assert.equal(ids.includes("navigation"),surface==="android");
    assert.deepEqual(results(surface,"分组隔离"),["groupClick","outsideOpacity"]);
    assert.deepEqual(results(surface,"框选 方向"),["marquee"]);
    assert.deepEqual(results(surface,"鼠标朝向"),["flowDirection"]);
    assert.deepEqual(results(surface,"默认字体"),["defaultFont"]);
    for(const word of ["备注样式","无框旁注","悬浮卡片","floating card"])
      assert.deepEqual(results(surface,word),["noteStyle"]);
    assert.deepEqual(results(surface,"手绘"),["drawingTheme"]);
    assert.deepEqual(results(surface,"excalidraw"),["drawingTheme"]);
    assert.deepEqual(results(surface,"原型设计"),["programming"]);
    assert.deepEqual(results(surface,"工具栏"),["dockStyle","dock"]);
    for(const term of ["旧版","经典图文","纯图标","classic"])assert.deepEqual(results(surface,term),["dockStyle"]);
    assert.deepEqual(results(surface,"自定义界面"),surface==="windows"||surface==="offline"?["dock"]:[]);
    if(surface==="windows"||surface==="offline"){
      assert.equal(ids[0],"theme");
      assert.deepEqual(results(surface,"菜单 布局"),["dock"]);
    }
    for(const id of ["theme","wheel","snap","placement","background","motion","performance","pressure","shortcuts","latex","styles","doubleClick","keepEmpty"])
      assert.ok(ids.includes(id),surface+" "+id);
    for(const term of ["点阵","显示画布点阵","无效果","空背景","空白背景","纯色","方格","十字","等距网格"])
      assert.deepEqual(results(surface,term),["background"],term);
    assert.deepEqual(results(surface,"横线"),["background","gridSnap"]);
    for(const term of ["画布背景色","背景纹理","跟随主题","纸质","牛皮纸","自定义选色","平铺","paper texture","hex"])
      assert.deepEqual(results(surface,term),["surface"],term);
    assert.deepEqual(results(surface,"网格对齐"),["gridSnap"]);
    assert.deepEqual(results(surface,"平滑缩放"),["smoothZoom"]);
    for(const term of ["删除 连线","跟随删除","落单","悬空","delete connectors"])
      assert.deepEqual(results(surface,term),["deleteConnectedLines"],term);
    for(const term of ["音效","静音","音量","风铃","音效丰富度","极简","逐项设置","纸笔音效","纸笔音量","手写摩擦声","橡皮擦声","擦除","eraser","sound","pixel","minimal"])
      assert.deepEqual(results(surface,term),["sounds"]);
    assert.deepEqual(results(surface,"过渡 动画"),["motion"]);
    assert.deepEqual(results(surface,"减少动画"),["motion"]);
    for(const id of ["boardView","windowSize","windowPosition","desktopDock","startup","prewarm","startAtLogin","openMode","watchExternalChanges","icons","thumbnails","attachmentMode","saveMode","drafts"])
      assert.equal(ids.includes(id),surface==="windows",surface+" "+id);
    for(const term of ["黑白印刷","彩色直角","Color Blocks","轻线白板","蓝墨手稿","Fine Line","Blue Manuscript","柔雾彩色","工程蓝图","钢笔淡彩","荧光手账","Blueprint","Highlighter"])
      assert.deepEqual(results(surface,term),["drawingTheme"],term);
    if(surface!=="windows")assert.deepEqual(results(surface,"工程"),["drawingTheme"]);
  }
});

test("search matches labels, aliases, option names and combined terms across categories",()=>{
  for(const [query,expected] of [
    ["默认",["drawingTheme","flowDirection","defaultFont","styles","saveMode","name"]],[" 共享  默认 ",["name"]],["触控板",["wheel"]],["笔压",["pressure"]],
    [" LaTeX  公式 ",["latex"]],["Ｆｐｓ",["performance"]],["跟随系统",["theme","motion"]],["桌面 保存",["saveMode"]],
    ["后台 预热",["prewarm"]],["快速启动",["prewarm"]],["橙色分支",["icons"]],["没有这个选项",[]],
    ["监听 外部",["watchExternalChanges"]],["文件变化",["watchExternalChanges"]],
    ["桌面 停靠",["desktopDock"]],["嵌入桌面 吸附",["desktopDock"]],["desktop auto dock",["desktopDock"]],
    ["画布视野",["boardView"]],["管理共享",["name"]],["调整音效",["sounds"]],["Adjust sounds",["sounds"]],
    ["开机自启",["prewarm","startAtLogin"]],["托盘",["prewarm","startAtLogin"]],["登录 Windows",["startAtLogin"]],
  ] as const)assert.deepEqual(results("windows",query),expected,query);
  assert.deepEqual(results("android","平移工具"),["navigation"]);
  assert.deepEqual(results("web","   "),[...visibleSettings(settingsFor("web"),"canvas","").items]);
});

test("settings reuse the index and only reveal the requested groups",()=>{
  const pages=settingsFor("windows");
  assert.equal(settingsFor("windows"),pages);
  assert.equal(visibleSettings(pages,undefined,"").items.size,0);
  const saving=visibleSettings(pages,"save","");
  assert.deepEqual([...saving.items],["attachmentMode","saveMode","drafts"]);
  assert.deepEqual([...saving.groups].map(group=>group.title),["附件","自动保存","恢复未命名画板"]);
  const found=visibleSettings(pages,"canvas","默认");
  assert.deepEqual([...found.pages],["canvas","selection","creation","save","share"]);
  assert.deepEqual(found.matches.get("creation"),["defaultFont","styles"]);
  assert.deepEqual([...found.matches.values()].flat(),[...found.items]);
});

test("Lite shares general, connector deletion and reopening controls without exposing Pro tools",()=>{
  for(const surface of ["windows","android","web","native","offline"] as const){
    const pages=settingsFor(surface),quick=quickSettingsFor(surface);
    const keys=quick.flatMap(group=>group.items.map(item=>item.id));
    const restore=surface==="windows"?["boardView","windowSize","windowPosition"]:[];
    assert.deepEqual(keys,["theme","dockStyle","language","sounds","background","surface","deleteConnectedLines","motion",...restore,
      ...(surface==="windows"?["desktopDock"]:[])]);
    assert.deepEqual(quick.filter(group=>group.fold).flatMap(group=>group.items.map(item=>item.id)),restore);
    assert(quick.every(group=>group.items.every(item=>pages.some(page=>page.groups.some(g=>g.items.includes(item))))));
    assert(visibleSettings(pages,"appearance","").items.has("sounds"));
    assert.deepEqual([...visibleSettings(pages,"selection","").items],["marquee","flowDirection","groupClick","outsideOpacity"]);
    assert.deepEqual(results(surface,"窗口位置"),surface==="windows"?["windowPosition"]:[]);
  }
});

test("desktop docking defaults off, follows other windows without echo and survives blocked storage",()=>{
  const key="mg-canvas:desktop-auto-dock",changes:boolean[]=[],writes:string[]=[];
  let value:string|null=null,blocked=false,reads=0;
  const localStorage={
    getItem(k:string){assert.equal(k,key);reads++;return value;},
    setItem(k:string,v:string){assert.equal(k,key);if(blocked)throw Error("blocked");writes.push(v);value=v;},
  };
  const host=Object.assign(new EventTarget(),{localStorage});
  const restore=Object.getOwnPropertyDescriptor(globalThis,"window");
  Object.defineProperty(globalThis,"window",{configurable:true,value:host});
  const unsubscribe=subscribeDesktopDock(()=>changes.push(desktopDockEnabled()));
  try{
    assert.equal(desktopDockEnabled(),false);
    assert.equal(setDesktopDockEnabled(true),true);
    for(let i=0;i<100;i++)assert.equal(desktopDockEnabled(),true);
    assert.equal(reads,1);
    const storage=(k:string|null,v:string|null)=>{
      if(k===key||k===null)value=v;
      host.dispatchEvent(Object.assign(new Event("storage"),{key:k,newValue:v,storageArea:localStorage}));
    };
    storage("unrelated","off");storage(key,"off");storage(key,"on");storage(null,null);
    assert.deepEqual(changes,[true,false,true,false]);
    assert.deepEqual(writes,["on"]);
    blocked=true;
    assert.equal(setDesktopDockEnabled(true),false);
    assert.equal(desktopDockEnabled(),true);
    unsubscribe();
    assert.equal(desktopDockEnabled(),true);
    blocked=false;
    assert.equal(setDesktopDockEnabled(false),true);
    assert.deepEqual(changes,[true,false,true,false,true]);
    assert.deepEqual(writes,["on","off"]);
    value="on";
    assert.equal(desktopDockEnabled(),true);
  }finally{
    unsubscribe();
    if(restore)Object.defineProperty(globalThis,"window",restore);
    else Reflect.deleteProperty(globalThis,"window");
  }
});

test("canvas preferences restore legacy values, sync without echo and tolerate unavailable storage",()=>{
  const saved=new Map([["mgcanvas.android.showNavigation","true"],["mg-canvas:workspace-drag-snap","on"],
    ["mg-canvas:workspace-grid","invalid"]]);
  const writes:string[]=[];
  const localStorage={
    getItem:(key:string)=>saved.get(key)??null,
    setItem(key:string,value:string){writes.push(key+"="+value);if(key.endsWith("grid"))throw Error("blocked");},
  };
  const host=Object.assign(new EventTarget(),{localStorage});
  const lifetime=new AbortController(),ui=new WorkspaceUI();
  const storage=(key:string|null,newValue:string|null)=>host.dispatchEvent(Object.assign(new Event("storage"),{key,newValue,storageArea:localStorage}));
  const patterns:string[]=[];
  Object.defineProperty(globalThis,"window",{configurable:true,value:host});
  try{
    const selectionLifetime=new AbortController();
    const selection=bindSelectionPreferences(ui,selectionLifetime.signal);
    ui.mode.set("pro");
    assert.equal(selection.marqueeMode(),"intersect");assert(selection.followPointer());
    const marqueeKey="mg-canvas:workspace-marquee-mode",flowKey="mg-canvas:workspace-flow-creation-direction";
    storage(marqueeKey,"direction");storage(flowKey,"default");
    assert.equal(selection.marqueeMode(),"direction");assert(!selection.followPointer());
    ui.mode.set("lite");
    assert.equal(selection.marqueeMode(),"intersect");assert(selection.followPointer());
    ui.mode.set("pro");
    assert.equal(selection.marqueeMode(),"direction");assert(!selection.followPointer());
    storage(marqueeKey,"obsolete");storage(flowKey,"invalid");
    assert.equal(selection.marqueeMode(),"intersect");assert(selection.followPointer());
    selectionLifetime.abort();
    const groups=bindGroupIsolationPreferences(ui,lifetime.signal,()=>{});
    assert.deepEqual(groups.value,{doubleClick:"isolate",outsideOpacity:25});
    const mode="mg-canvas:workspace-group-double-click",opacity="mg-canvas:workspace-group-outside-opacity";
    storage(mode,"direct");storage(opacity,"100");
    assert.deepEqual(groups.value,{doubleClick:"direct",outsideOpacity:100});
    assert.equal(ui.control("group-outside-opacity-readout").read().caption,"100%");
    storage(opacity,"0");assert.equal(groups.value.outsideOpacity,0);
    storage(mode,"unknown");storage(opacity,"-1");
    assert.deepEqual(groups.value,{doubleClick:"isolate",outsideOpacity:25});
    assert.deepEqual(writes,[]);
    const zoom:boolean[]=[];
    bindCanvasSwitch(ui,lifetime.signal,"smooth-zoom",on=>zoom.push(on));
    assert.equal(ui.control("smooth-zoom").read()["aria-checked"],false);
    ui.dispatch("smooth-zoom","click",new Event("click"));
    assert.equal(ui.control("smooth-zoom").read()["aria-checked"],true);
    storage("mg-canvas:workspace-smooth-zoom","off");
    assert.deepEqual(zoom,[false,true,false]);
    const deletion:boolean[]=[],key="mg-canvas:workspace-delete-connected-lines";
    bindCanvasSwitch(ui,lifetime.signal,"delete-connected-lines",enabled=>deletion.push(enabled));
    assert.equal(ui.control("delete-connected-lines").read()["aria-checked"],true);
    ui.dispatch("delete-connected-lines","click",new Event("click"));
    assert.equal(ui.control("delete-connected-lines").read()["aria-checked"],false);
    assert.equal(writes.pop(),key+"=off");
    storage(key,"on");
    storage(key,"off");
    storage(key,null);
    assert.deepEqual(deletion,[true,false,true,false,true]);
    bindCanvasBackground(ui,lifetime.signal,pattern=>patterns.push(pattern));
    const styles:string[]=[];
    const noteKey="mg-canvas:workspace-note-style";
    saved.set(noteKey,"card");
    bindNoteStyle(ui,lifetime.signal,mode=>styles.push(mode));
    assert.equal(ui.control("note-style-card").read().checked,true);
    storage(noteKey,"obsolete");
    assert.equal(ui.control("note-style-margin").read().checked,true);
    ui.dispatch("note-style-card","change",new Event("change"));
    assert.equal(ui.control("note-style-margin").read().checked,false);
    assert.equal(writes.pop(),noteKey+"=card");
    const grid:boolean[]=[];
    const programming:boolean[]=[];
    bindCanvasSwitch(ui,lifetime.signal,"programmable-controls",enabled=>programming.push(enabled));
    assert.deepEqual(programming,[true]);
    ui.dispatch("programmable-controls","click",new Event("click"));
    assert.deepEqual(programming,[true,false]);
    assert.equal(ui.control("programmable-controls").read()["aria-checked"],false);
    bindCanvasSwitch(ui,lifetime.signal,"settings-grid-snap",enabled=>grid.push(enabled));
    assert.equal(ui.control("settings-grid-snap").read()["aria-checked"],false);
    ui.dispatch("settings-grid-snap","click",new Event("click"));
    assert.equal(ui.control("settings-grid-snap").read()["aria-checked"],true);
    for(const id of ["settings-drag-snap","show-android-navigation"] as const){
      bindCanvasSwitch(ui,lifetime.signal,id,()=>{});
      assert.equal(ui.control(id).read()["aria-checked"],true);
      ui.dispatch(id,"click",new Event("click"));
    }
    ui.dispatch("background-none","change",new Event("change"));
    assert.equal(ui.canvasBackground.read(),"none");
    storage("mg-canvas:workspace-grid","off");
    storage("mg-canvas:workspace-grid","on");
    ui.dispatch("background-isometric","change",new Event("change"));
    storage("mg-canvas:workspace-grid","lines");
    storage("mg-canvas:workspace-grid","off");
    assert.equal(ui.canvasBackground.read(),"none");
    assert.deepEqual(grid,[false,true]);
    storage(null,null);
    assert.deepEqual(grid,[false,true,false]);
    assert.equal(ui.canvasBackground.read(),"dots");
    lifetime.abort();
    storage(noteKey,"card");
    assert.deepEqual(styles,["card","margin","card","margin"]);
    storage("mg-canvas:workspace-grid","off");
    assert.deepEqual(patterns,["dots","none","dots","isometric","lines","none","dots"]);
    assert.deepEqual(writes,["mg-canvas:workspace-smooth-zoom=on","mg-canvas:programmable-controls=off","mg-canvas:workspace-grid-snap=on","mg-canvas:workspace-drag-snap=off",
      "mgcanvas.android.showNavigation=false","mg-canvas:workspace-grid=off","mg-canvas:workspace-grid=isometric"]);
  }finally{
    lifetime.abort();
    Reflect.deleteProperty(globalThis,"window");
  }
});
