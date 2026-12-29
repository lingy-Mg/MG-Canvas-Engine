import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {searchArea,searchCamera} from "../app/board-search-camera.ts";
import {worldToScreen} from "../core/geometry.ts";
import {decodeProject} from "../platform/project.ts";
import {EditorSession} from "../session/editor.ts";

const origin={zoom:1,offset:{x:0,y:0}};
const port={left:0,top:0,right:1200,bottom:720};
const toolbar={id:"tools",edge:"bottom" as const,left:280,top:640,right:930,bottom:708};
const right={left:830,top:72,right:1184,bottom:550};

test("find clears the inspector, toolbar, floating results and mobile keyboard independently",()=>{
  const area=searchArea(port,[toolbar,{id:"zoom",edge:"top",left:950,top:12,right:1184,bottom:48}],right);
  assert.deepEqual(area,{left:0,top:0,right:830,bottom:640});
  const side=searchArea({...port,right:870},[toolbar],{...right,left:498,right:854});
  assert.equal(side.right,498);
  const phone=searchArea({left:0,right:390,top:0,bottom:504},[toolbar],{left:6,right:384,top:284,bottom:498});
  assert.deepEqual(phone,{left:0,right:390,top:0,bottom:284});
  const toast={...toolbar,id:"receipt",left:490,right:705,top:590};
  const after=searchArea(port,[toolbar,toast]);
  assert.equal(after.right,1200);assert.equal(after.bottom,590);
  assert.equal(searchCamera(origin,{min:{x:850,y:200},max:{x:920,y:255}},after),origin);
});

test("preview pans just enough for a visible field, enlarges tiny text and fits oversized objects",()=>{
  const area=searchArea(port,[toolbar],right);
  const r={min:{x:810,y:230},max:{x:920,y:268}};
  const moved=searchCamera(origin,r,area);
  assert.deepEqual(moved,{zoom:1,offset:{x:-118,y:0}});
  assert.equal(searchCamera(moved,r,area),moved);
  const last={min:{x:400,y:5200},max:{x:520,y:5248}};
  const end=searchCamera(origin,last,area);
  assert.ok(worldToScreen(last.max,end).y<=area.bottom-42);
  for(const bounds of [{min:{x:-31040,y:450},max:{x:-31020,y:463}},{min:{x:102,y:-980},max:{x:1980,y:230}}]){
    const camera=searchCamera({...origin,zoom:.1},bounds,area);
    const a=worldToScreen(bounds.min,camera),b=worldToScreen(bounds.max,camera);
    assert.ok(camera.zoom>.1&&a.x>=27&&a.y>=27&&b.x<=area.right-27&&b.y<=area.bottom-27);
  }
});

const doc=decodeProject(readFileSync(new URL("../docs/fixtures/M5AI-Topic-Tree.mgcanvas",import.meta.url),"utf8")).document;
test("returning to a topic range is atomic and never changes content or history",()=>{
  const ed=new EditorSession(doc,origin);
  ed.toggleTopic("booking-map","dup-b");ed.toggleTopic("archive-map","dup-a");ed.select("node",true);
  const ids=ed.selectedIds,topics=ed.selectedTopics,history=ed.history,restore=ed.selectionBookmark();
  ed.selectObjects(["node"]);
  let notifications=0;ed.listen(()=>notifications++);
  assert.ok(restore());assert.equal(notifications,1);assert.equal(ed.history,history);
  assert.deepEqual(ed.selectedIds,ids);assert.deepEqual(ed.selectedTopics,topics);
});

test("a stale return point cannot reselect after a lock, visibility, access or generation change",()=>{
  for(const change of [
    (ed:EditorSession)=>ed.setLayerVisibility(["node"],false),
    (ed:EditorSession)=>ed.setLayerLocks(["node"],true),
    (ed:EditorSession)=>ed.setReadOnly(true),
    (ed:EditorSession)=>ed.open(doc,true),
  ]){
    const ed=new EditorSession(doc,origin);
    ed.select("node");const restore=ed.selectionBookmark();ed.select();change(ed);
    assert.equal(restore(),false);assert.equal(ed.selectedIds.length,0);
  }
});
