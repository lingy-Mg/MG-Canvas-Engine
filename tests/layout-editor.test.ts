import assert from "node:assert/strict";
import {test} from "node:test";
import {defaultLayout,desktopItems,zoneIds} from "../app/desktop-layout.ts";
import {placeLayoutItem,hideLayoutItem} from "../app/layout-editor.ts";

test("every listed button or command moves between the seven regions without duplicating or mutating a saved layout",()=>{
  const initial=defaultLayout(),saved=structuredClone(initial);
  for(const {id} of desktopItems()){
    let draft=initial;
    for(const zone of zoneIds){
      draft=placeLayoutItem(draft,id,zone);
      assert.equal(draft.zones[zone].at(-1),id);
      assert.equal(Object.values(draft.zones).flat().filter(item=>item===id).length,1);
      assert(!draft.hidden.includes(id));
    }
  }
  assert.deepEqual(initial,saved);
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
  assert.deepEqual(moved.zones.topRight,["properties","fit","zoom-out","tool-shapes","zoom-reset","zoom-in"]);
  const settings=placeLayoutItem(moved,"settings","center");
  assert.equal(hideLayoutItem(settings,"settings"),settings);
  assert(!settings.hidden.includes("settings"));
  assert.deepEqual(settings.panels,initial.panels);
  assert.equal(settings.edge,initial.edge);
});
