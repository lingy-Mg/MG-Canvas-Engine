import assert from "node:assert/strict";
import {test} from "node:test";
import {scope} from "../app/shortcut-commands.ts";
import {Shortcuts,recordable,shortcutChord,type ShortcutEvent} from "../app/shortcuts.ts";
import {arrangeCommands} from "../features/arrange.ts";
import {shapeModes} from "../features/flow-input.ts";

function key(key:string,mods:Partial<ShortcutEvent>={}):ShortcutEvent{
  return {key,code:"",keyCode:0,isComposing:false,metaKey:false,ctrlKey:false,shiftKey:false,altKey:false,getModifierState:()=>false,...mods};
}
test("each command has a stable ID, unambiguous defaults and can be rebound in each supported scope",()=>{
  for(const platform of ["desktop","mac","web","native","android"] as const){
    const shortcuts=new Shortcuts(platform);
    const ids=new Set(shortcuts.commands.map(c=>c.id));
    assert.equal(ids.size,shortcuts.commands.length);
    assert.equal(shortcuts.count,0);
    for(const id of [...arrangeCommands,...shapeModes.map(mode=>"shape-"+mode),"tool-multi","tool-sticky","tool-path","tool-document","tool-table","tool-image","tool-element-notes","zoom-in","zoom-out","zoom-reset","project-export-html"])
      assert.ok(ids.has(id),id);
    assert.equal(ids.has("desktop-always-on-top"),platform==="desktop");
    assert.equal(ids.has("desktop-save-as"),platform==="desktop"||platform==="mac");
    assert.equal(ids.has("desktop-share"),platform==="desktop"||platform==="mac");
    for(const {id,mask,defaults} of shortcuts.commands){
      assert.ok(defaults.every(recordable),id);
      const binding=shortcuts.binding(id);
      assert.equal(!!binding,defaults.length>0,id);
      if(binding){
        assert.equal(binding.id,id);
        assert.equal(binding.keys,defaults.map(k=>k.replace("Ctrl+","Control+")).join(" "),id);
        assert.equal(binding.keycap,defaults[0].replace("Escape","Esc"),id);
      }
      const custom=shortcuts.withKeys(id,["Ctrl+Shift+F8"]);
      for(const context of Object.values(scope)){
        if(!(mask&context))continue;
        for(const chord of defaults){
          assert.equal(shortcuts.lookup(chord,context),id);
          assert.equal(custom.lookup(chord,context),undefined);
        }
        assert.equal(custom.lookup("Ctrl+Shift+F8",context),id);
      }
    }
  }
});
test("print preview works across workbench contexts without replacing the pen tool",()=>{
  for(const platform of ["desktop","offline","web","native"] as const){
    const shortcuts=new Shortcuts(platform);
    for(const context of Object.values(scope))assert.equal(shortcuts.lookup("Ctrl+P",context),"project-print");
    assert.equal(shortcuts.lookup("P",scope.canvas),"tool-ink");
  }
  assert.equal(new Shortcuts("android").lookup("Ctrl+P",scope.canvas),undefined);
});
test("window shortcuts work across tools without taking over saved bindings or text input",()=>{
  for(const platform of ["desktop","native","web"] as const){
    const keys=new Shortcuts(platform);
    for(const context of Object.values(scope)){
      assert.equal(keys.match(key("F11"),context),"fullscreen");
      assert.equal(keys.match(key("F11",{shiftKey:true}),context),"zen-mode");
      assert.equal(keys.match(key("F11",{shiftKey:true,isComposing:true}),context),undefined);
      assert.equal(keys.match(key("/",{ctrlKey:true}),context),"shortcut-settings");
      assert.equal(keys.match(key("F11",{isComposing:true}),context),undefined);
    }
    const custom=keys.withKeys("zen-mode",["F8"]);
    assert.equal(new Shortcuts(platform,false,custom.serialize()).lookup("F8"),"zen-mode");
    const existing=new Shortcuts(platform,false,'{"tool-table":["Shift+F11"]}');
    assert.equal(existing.lookup("Shift+F11"),"tool-table");
    assert.equal(existing.binding("zen-mode"),undefined);
    assert.equal(keys.match(key("+",{ctrlKey:true,shiftKey:true})),"zoom-in");
    assert.equal(keys.match(key("+",{ctrlKey:true,code:"NumpadAdd"})),"zoom-in");
    assert.equal(keys.match(key("=",{metaKey:true})),"zoom-in");
    assert.equal(keys.match(key("-",{ctrlKey:true})),"zoom-out");
    assert.equal(keys.match(key("0",{ctrlKey:true})),"zoom-reset");
    assert.equal(keys.match(key("0")),"fit");
    const previous=new Shortcuts(platform,false,'{"tool-table":["F11"],"undo":["Ctrl+/"],"fit":["Ctrl+0"]}');
    assert.equal(previous.lookup("F11"),"tool-table");
    assert.equal(previous.lookup("Ctrl+/"),"undo");
    assert.equal(previous.lookup("Ctrl+0"),"fit");
    assert.equal(previous.binding("fullscreen"),undefined);
    const changed=previous.withKeys("fullscreen",["F8"]);
    assert.equal(new Shortcuts(platform,false,changed.serialize()).lookup("F8",scope.outline),"fullscreen");
  }
  assert.equal(new Shortcuts("android").lookup("F11"),undefined);
  assert.equal(new Shortcuts("android").lookup("Shift+F11"),undefined);
});
test("T belongs to the sticky tool while paperless notes remain independently assignable",()=>{
  for(const platform of ["desktop","web","native","android"] as const){
    const keys=new Shortcuts(platform);
    assert.equal(keys.lookup("T"),"tool-sticky");
    assert.equal(keys.label("tool-sticky"),"T");
    assert.equal(keys.label("tool-text"),undefined);
    const custom=keys.withKeys("tool-text",["T"]);
    assert.equal(custom.lookup("T"),"tool-text");
    assert.equal(custom.binding("tool-sticky"),undefined);
    assert.equal(custom.reset().lookup("T"),"tool-sticky");
  }
});

test("Ctrl+Enter on either keyboard toggles completion only in the mind map",()=>{
  const shortcuts=new Shortcuts("desktop");
  for(const code of ["Enter","NumpadEnter"]){
    const event=key("Enter",{code,ctrlKey:true});
    assert.equal(shortcuts.match(event,scope.mind),"mind-complete");
    assert.equal(shortcuts.match({...event,isComposing:true},scope.mind),undefined);
    assert.equal(shortcuts.match(event,scope.canvas),undefined);
    assert.equal(shortcuts.match(event,scope.outline),undefined);
    assert.equal(shortcuts.match(key("Enter",{code}),scope.mind),"mind-sibling");
  }
});
test("find in board and find in outline keep separate bindings on all workbenches",()=>{
  for(const platform of ["desktop","mac","web","offline","native","android"] as const){
    const shortcuts=new Shortcuts(platform,platform==="mac");
    const find=key("f",platform==="mac"?{metaKey:true}:{ctrlKey:true});
    for(const context of [scope.canvas,scope.shape,scope.mind,scope.cells,scope.multiple,scope.attachment]){
      assert.equal(shortcuts.match(find,context),"board-find");
    }
    assert.equal(shortcuts.match(find,scope.outline),"outline-find");
    assert.equal(shortcuts.match(find,scope.path),undefined);
    assert.equal(shortcuts.match({...find,isComposing:true}),undefined);
    assert.equal(shortcuts.lookup("Ctrl+G"),"group");
    const restored=new Shortcuts(platform,false,'{"fit":["Ctrl+F"]}');
    assert.equal(restored.lookup("Ctrl+F"),"fit");
    assert.equal(restored.binding("board-find"),undefined);
    assert.equal(restored.lookup("Ctrl+F",scope.outline),"outline-find");
  }
});
test("changing shared keys respects the current editor and retains unrelated aliases",()=>{
  const defaults=new Shortcuts("desktop");
  assert.equal(defaults.lookup("Tab",scope.mind),"mind-child");
  assert.equal(defaults.lookup("Ctrl+F",scope.outline),"outline-find");
  assert.equal(defaults.lookup("Alt+ArrowRight",scope.outline),"outline-indent");
  assert.equal(defaults.lookup("Alt+ArrowLeft",scope.outline),"outline-outdent");
  assert.equal(defaults.lookup("Alt+ArrowRight",scope.mind),"outline-indent");
  assert.equal(defaults.lookup("Alt+ArrowLeft",scope.mind),"outline-outdent");
  assert.equal(defaults.lookup("Ctrl+ArrowUp",scope.mind),"mind-parent");
  assert.equal(defaults.lookup("Home",scope.mind),"mind-root");
  assert.equal(defaults.lookup("Shift+Enter",scope.mind),"mind-before");
  assert.equal(defaults.lookup("Alt+ArrowLeft",scope.canvas),undefined);
  assert.equal(defaults.lookup("Shift+ArrowDown",scope.outline),"outline-extend-down");
  for(const [key,id] of [["Ctrl+C","copy"],["Ctrl+X","cut"],["Ctrl+V","paste"],["Delete","delete"]]){
    assert.equal(defaults.lookup(key,scope.outline),id);
  }
  assert.equal(defaults.lookup("Ctrl+F",scope.mind),"board-find");
  assert.equal(defaults.withKeys("outline-find",["F3"]).lookup("F3",scope.outline),"outline-find");
  assert.equal(defaults.lookup("Tab",scope.shape),"downstream");
  assert.equal(defaults.lookup("Tab",scope.cells),"cell-next");
  assert.equal(defaults.lookup("Ctrl+ArrowRight",scope.cells),"cell-Right-edge");
  assert.equal(defaults.lookup("Ctrl+Shift+ArrowUp",scope.cells),"extend-Up-edge");
  assert.equal(defaults.lookup("Ctrl+ArrowRight",scope.canvas),undefined);
  assert.equal(defaults.withKeys("table-fill-down",["Ctrl+F9"]).lookup("Ctrl+F9",scope.cells),"table-fill-down");
  assert.equal(defaults.lookup("Enter",scope.path),"path-finish");
  assert.equal(defaults.lookup("Enter",scope.multiple),"enter");
  const changed=defaults.withKeys("mind-child",["F8"]).withKeys("tool-sticky",["Ctrl+Y"]);
  assert.equal(changed.lookup("Tab",scope.outline),undefined);
  assert.equal(changed.lookup("Tab",scope.shape),"downstream");
  assert.equal(changed.lookup("F8",scope.outline),"mind-child");
  assert.equal(changed.lookup("F8"),undefined);
  assert.equal(changed.lookup("Ctrl+Y"),"tool-sticky");
  assert.equal(changed.lookup("Ctrl+Shift+Z"),"redo");
  const restored=new Shortcuts("desktop",false,changed.serialize());
  assert.equal(restored.lookup("Ctrl+Y"),"tool-sticky");
  assert.deepEqual(restored.conflicts("redo",["Ctrl+Y","Ctrl+Shift+Z"]).map(c=>c.id),["tool-sticky"]);
  assert.equal(restored.withKeys("redo",[]).binding("redo"),undefined);
  assert.equal(restored.reset().serialize(),"{}");
  assert.equal(defaults.binding("redo")?.keys,"Control+Y Control+Shift+Z");
  assert.equal(new Shortcuts("web",true).label("redo"),"⇧⌘Z");
});
test("keyboard normalization handles shifted punctuation, Option, IME, aliases and invalid overrides",()=>{
  assert.equal(shortcutChord(key("}",{shiftKey:true})),"Shift+]");
  assert.equal(shortcutChord(key("!",{shiftKey:true,ctrlKey:true})),"Ctrl+Shift+1");
  assert.equal(shortcutChord(key("å",{altKey:true,code:"KeyA"})),"Alt+A");
  assert.equal(shortcutChord(key("z",{metaKey:true,shiftKey:true})),"Ctrl+Shift+Z");
  assert.equal(shortcutChord(key(" ")),"Space");
  for(const e of [key("t",{isComposing:true}),key("t",{keyCode:229}),key("x",{getModifierState:()=>true}),
    key("Shift"),key("Dead"),key("Process"),key("a",{ctrlKey:true,metaKey:true})])
    assert.equal(shortcutChord(e),"");
  for(const raw of ["{","[]","null",'{"bad":["V"],"undo":[12],"save":"S","copy":["Shift"],"__proto__":["A"]}']){
    assert.equal(new Shortcuts("desktop",false,raw).count,0);
  }
  const broken=new Shortcuts("desktop",false,'{"undo":["F7"],"redo":["F7"],"tool-hand":["V"]}');
  assert.equal(broken.lookup("F7"),"undo");
  assert.equal(broken.lookup("V"),"tool-hand");
  assert.equal(broken.binding("tool-select"),undefined);
  assert.equal(broken.binding("redo"),undefined);
});
test("key dispatch reads only the precomputed index even with a fully customized workspace",()=>{
  const keys=new Shortcuts("desktop").withKeys("tool-table",["Ctrl+Alt+K"]);
  const hit=key("k",{ctrlKey:true,altKey:true}),miss=key("F12");
  Object.defineProperty(keys,"commands",{get(){throw new Error("scanned catalog during dispatch");}});
  for(let i=0;i<10000;i++){
    assert.equal(keys.match(hit),"tool-table");
    assert.equal(keys.match(miss),undefined);
  }
});
