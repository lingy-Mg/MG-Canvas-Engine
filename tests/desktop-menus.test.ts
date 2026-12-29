import assert from "node:assert/strict";
import {test} from "node:test";
import {alignDesktopTopics,desktopMenuSections} from "../app/desktop-menus.ts";
import {getMap} from "../features/mindmap.ts";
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
  assert.deepEqual([...empty.values()].filter(item=>!item.disabled).map(item=>item.command),["paste","select-all","board-find","copy-board-markdown"]);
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
  const root=items({topic:{mapId:"map-a",topicId:"root-a"}});
  assert.equal(root.get("delete")!.label,"选择整图");
  assert(root.get("cut")!.disabled&&root.get("duplicate")!.disabled);
  assert.equal(items({topic:{mapId:"map-a",topicId:"child-a"}}).get("delete")!.label,"删除分支");
  assert.equal(items({waypoint:true}).get("delete")!.label,"删除拐点");
  for(const key of ["copy","cut","paste","duplicate","lock","front"] as const)assert(items({waypoint:true}).get(key)?.disabled);
  const cells=items({cells:true});
  assert.equal(cells.get("delete")!.label,"清空单元格");
  assert.equal(cells.get("select-all")!.label,"选择整表");
  assert(cells.get("duplicate")!.disabled&&cells.get("front")!.disabled);
});

test("Arrange changes only focused topic text, and whole-map selection keeps geometric alignment",()=>{
  const {editor,items}=setup(),topic={mapId:"map-a",topicId:"child-a"};
  editor.select(topic.mapId);
  const menu=()=>items({topic}),current=()=>getMap(editor,topic.mapId)!;
  const original=current();
  assert(menu().get("topic-align-center")!.pressed);
  assert(!menu().has("left")&&!menu().has("distribute-x"));
  assert(!menu().has("front")&&!menu().has("wrap-section")&&!menu().has("lock"));
  assert(!alignDesktopTopics(editor,topic,"topic-align-center"));
  assert(alignDesktopTopics(editor,topic,"topic-align-left"));
  assert(menu().get("topic-align-left")!.pressed);
  assert.deepEqual(current().topics[topic.topicId].appearance,{align:"left"});
  assert.deepEqual(current().origin,original.origin);
  assert.deepEqual(current().topics["child-b"],original.topics["child-b"]);
  assert(!alignDesktopTopics(editor,topic,"topic-align-left"));
  assert.equal(editor.history.past.length,1);
  assert(alignDesktopTopics(editor,topic,"topic-align-center"));
  assert.deepEqual(current(),original);
  editor.selectObjects(["map-a","map-b"]);
  assert(!items().has("topic-align-center")&&!items().get("left")!.disabled);
  assert(!alignDesktopTopics(editor,topic,"topic-align-right"));
});

test("mixed topic alignment changes across maps are atomic and respect locked selections",()=>{
  const {editor,items}=setup();
  editor.toggleTopic("map-a","child-a");
  assert(alignDesktopTopics(editor,undefined,"topic-align-left"));
  editor.toggleTopic("map-a","child-b");
  editor.toggleTopic("map-b","root-b");
  assert(![...items().values()].some(item=>item.pressed));
  const before=editor.doc;
  assert(alignDesktopTopics(editor,undefined,"topic-align-right"));
  assert(items().get("topic-align-right")!.pressed);
  assert.equal(editor.selectedElementCount,3);
  for(const [mapId,ids] of editor.selectedTopics)for(const id of ids)
    assert.equal(getMap(editor,mapId)!.topics[id].appearance?.align,"right");
  assert.equal(getMap(editor,"map-a")!.topics["root-a"].appearance,undefined);
  editor.undo();assert.strictEqual(editor.doc,before);
  editor.redo();assert(items().get("topic-align-right")!.pressed);
  editor.setLayerLocks(["map-b"],true);
  const locked=editor.history;
  assert(items().get("topic-align-center")!.disabled);
  assert(!alignDesktopTopics(editor,undefined,"topic-align-center"));
  assert.strictEqual(editor.history,locked);
});
