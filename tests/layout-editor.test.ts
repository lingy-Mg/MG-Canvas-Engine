import assert from "node:assert/strict";
import {test} from "node:test";
import {defaultLayout,desktopItems} from "../app/desktop-layout.ts";
import {placeLayoutItem,hideLayoutItem,layoutPositions} from "../app/layout-editor.ts";

test("every listed control can move to all eight positions, and only Settings must remain visible",()=>{
  assert.deepEqual([...layoutPositions].sort(),["bottomCenter","bottomLeft","bottomRight","menuLeft","menuRight","topCenter","topLeft","topRight"]);
  const initial=defaultLayout(),saved=structuredClone(initial);
  for(const {id} of desktopItems()){
    let draft=initial;
    for(const position of layoutPositions){
      draft=placeLayoutItem(draft,id,position);
      const zone=position==="topCenter"||position==="bottomCenter"?"center":position;
      if(zone==="center")assert.equal(draft.edge,position==="topCenter"?"top":"bottom");
      assert.equal(draft.zones[zone].at(-1),id);
      assert.equal(Object.values(draft.zones).flat().filter(item=>item===id).length,1);
      assert(!draft.hidden.includes(id));
      const hidden=hideLayoutItem(draft,id);
      assert.equal(hidden.hidden.includes(id),id!=="settings",`${id} in ${zone}`);
      assert.deepEqual(hidden.zones,draft.zones);
    }
  }
  assert.deepEqual(initial,saved);
});

test("either center target moves the one toolbar without changing its order",()=>{
  const initial=defaultLayout(),top=placeLayoutItem(initial,"tool-select","topCenter");
  assert.equal(top.edge,"top");
  assert.deepEqual(top.zones,initial.zones);
  const bottom=placeLayoutItem(top,"tool-select","bottomCenter");
  assert.deepEqual(bottom,initial);
  const moved=placeLayoutItem(bottom,"fullscreen","topCenter");
  assert.equal(moved.edge,"top");
  assert.deepEqual(moved.zones.center,[...initial.zones.center,"fullscreen"]);
  const restored=placeLayoutItem(hideLayoutItem(moved,"fullscreen"),"fullscreen","bottomCenter");
  assert.deepEqual(restored.zones,moved.zones);
  assert(!restored.hidden.includes("fullscreen"));
});

test("each Windows action can be dragged out of More, hidden, and returned exactly once",()=>{
  const stock=defaultLayout();
  for(const [i,id] of stock.more!.entries()){
    const pinned=placeLayoutItem(stock,id,"topRight");
    assert(!pinned.more!.includes(id));
    assert.equal(pinned.zones.topRight.at(-1),id);
    const folded=placeLayoutItem(hideLayoutItem(pinned,id),id,"more",stock.more![i+1]);
    assert.deepEqual(folded,stock);
  }
  for(const id of ["share","cmd:save","tool-mind","desktop-close"])assert.equal(placeLayoutItem(stock,id,"more"),stock);
  const offline={...stock,more:undefined};
  assert.equal(placeLayoutItem(offline,"zen","more"),offline);
});

test("reordering a shortcut uses its new neighbour after removing it from the old index",()=>{
  const initial=defaultLayout();
  const copy=placeLayoutItem(initial,"cmd:copy","bottomLeft","undo");
  assert.deepEqual(copy.zones.bottomLeft,["announcement","cmd:copy","undo","redo"]);
  const moved=placeLayoutItem(copy,"cmd:copy","bottomLeft","redo");
  assert.deepEqual(moved.zones.bottomLeft,["announcement","undo","cmd:copy","redo"]);
  assert.deepEqual(placeLayoutItem(moved,"cmd:copy","bottomLeft","undo"),copy);
  assert.equal(placeLayoutItem(moved,"cmd:copy","bottomLeft","cmd:copy"),moved);
  assert.deepEqual(initial.zones.bottomLeft,["announcement","undo","redo"]);
});

test("hidden controls retain their location and can return elsewhere; settings always survives",()=>{
  const initial=defaultLayout(),hidden=hideLayoutItem(initial,"tool-shapes");
  assert.deepEqual(initial.zones,hidden.zones);
  assert(!initial.hidden.includes("tool-shapes"));
  assert.equal(hideLayoutItem(hidden,"tool-shapes"),hidden);
  assert.equal(hideLayoutItem(hidden,"cmd:copy"),hidden);
  const moved=placeLayoutItem(hidden,"tool-shapes","topRight","zoom-reset");
  assert(!moved.hidden.includes("tool-shapes"));
  assert(!moved.zones.center.includes("tool-shapes"));
  assert.deepEqual(moved.zones.topRight,["properties","board-find","fit","zoom-out","tool-shapes","zoom-reset","zoom-in"]);
  const settings=placeLayoutItem(moved,"settings","center");
  assert.equal(hideLayoutItem(settings,"settings"),settings);
  assert(!settings.hidden.includes("settings"));
  assert.deepEqual(settings.panels,initial.panels);
  assert.equal(settings.edge,initial.edge);
});
