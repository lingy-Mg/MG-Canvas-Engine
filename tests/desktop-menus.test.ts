import assert from "node:assert/strict";
import {test} from "node:test";
import {desktopMenuSections} from "../app/desktop-menus.ts";
import {arrangeCommands,canArrange} from "../features/arrange.ts";
import {EditorSession} from "../session/editor.ts";
import {mixed} from "./fixtures/mixed.ts";

function setup(){
  const editor=new EditorSession(mixed,{offset:{x:0,y:0},zoom:1});
  const items=(options:Partial<Parameters<typeof desktopMenuSections>[2]>={})=>{
    const context={placing:false,waypoint:false,cells:false,groups:[],...options};
    const rows=(["edit","arrange"] as const).flatMap(kind=>desktopMenuSections(kind,editor,context).flatMap(section=>section.items));
    const byId=new Map(rows.map(item=>[item.command,item]));
    assert.equal(rows.length,byId.size);
    return byId;
  };
  return {editor,items};
}

test("desktop menus leave zoom and history to their dedicated controls and respect the current selection",()=>{
  const {editor,items}=setup();
  const empty=items();
  assert.deepEqual([...empty.values()].filter(item=>!item.disabled).map(item=>item.command),["paste","select-all","copy-board-markdown"]);
  for(const id of ["undo","redo","fit","zoom-in","zoom-out","zoom-reset"])assert(!Array.from<string>(empty.keys()).includes(id));
  editor.select("shape-start");
  assert(!items().get("copy")!.disabled);
  assert(items({placing:true}).get("delete")!.disabled);
  editor.setLayerLocks(["shape-start"],true);
  const locked=items();
  assert(!locked.get("copy")!.disabled);
  assert(locked.get("cut")!.disabled&&locked.get("delete")!.disabled);
  assert(arrangeCommands.every(key=>locked.get(key)!.disabled));
});

test("menu arrangement follows the same rules as keyboard commands for bound lines and flow groups",()=>{
  const {editor,items}=setup();
  for(const id of ["shape-start","link-main","shape-choice","picture"]){
    editor.select(id,true);
    const menu=items();
    for(const key of arrangeCommands)assert.equal(!menu.get(key)!.disabled,canArrange(editor,key),key);
  }
  assert(!items().get("distribute-x")!.disabled);
  editor.selectObjects(["shape-start","shape-choice"]);
  assert(!items({groups:["group"]}).get("group")!.disabled);
  assert(editor.groupSelection());
  const group=items({groups:["enter","ungroup"]});
  assert(!group.has("group")&&!group.get("ungroup")!.disabled);
  assert(group.get("left")!.disabled);
});

test("delete and cut identify their scope for topics, waypoints and table cells",()=>{
  const {editor,items}=setup();
  editor.select("map-a");
  const root=items({topic:"root"});
  assert.equal(root.get("delete")!.label,"删除整张脑图");
  assert(root.get("cut")!.disabled&&root.get("duplicate")!.disabled);
  assert.equal(items({topic:"branch"}).get("delete")!.label,"删除分支");
  assert.equal(items({waypoint:true}).get("delete")!.label,"删除拐点");
  const cells=items({cells:true});
  assert.equal(cells.get("delete")!.label,"清空单元格");
  assert.equal(cells.get("select-all")!.label,"选择整张表格");
  assert(cells.get("duplicate")!.disabled&&cells.get("front")!.disabled);
});
