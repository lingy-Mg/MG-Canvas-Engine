import {test} from "node:test";
import assert from "node:assert/strict";
import {demo} from "../app/demo.ts";
import {captureView,mergeBounds,viewCamera} from "../app/desktop-placement.ts";
import {AssetVault} from "../features/image-assets.ts";
import {encodeProject,readProjectNames} from "../platform/project.ts";
import {encodeProjectArchive,readProjectInput} from "../platform/project-archive.ts";

test("board center and zoom survive a different viewport and every native encoding",async()=>{
  const view=captureView({offset:{x:800,y:-300},zoom:2},1200,800)!;
  assert.deepEqual(view,{center:{x:-100,y:350},zoom:2});
  assert.deepEqual(viewCamera(view,800,600),{offset:{x:600,y:-400},zoom:2});
  const vault=new AssetVault(),names={title:"View",view};
  for(const data of [await encodeProjectArchive(demo,vault,names),encodeProject(demo,vault,names,"editable"),encodeProject(demo,vault,names)]){
    const project=await readProjectInput(data);
    assert.deepEqual(project.view,view);
    assert.equal(project.document.id,demo.id);
  }
  assert.equal((await readProjectInput(await encodeProjectArchive(demo,vault))).view,undefined);
});

test("unusable views fall back without rejecting the board",()=>{
  for(const view of [null,{}, {zoom:Infinity,center:{x:0,y:0}},{zoom:1,center:{x:NaN,y:0}},
    {zoom:0,center:{x:0,y:0}},{zoom:1,center:{x:1e30,y:0}}])
    assert.deepEqual(readProjectNames({title:"Board",view}),{title:"Board"});
});

test("window position is independent of size and maximization",()=>{
  const local={x:-1200,y:20,width:900,height:600,maximized:false};
  const global={x:300,y:10,width:1200,height:800,maximized:true};
  assert.deepEqual(mergeBounds(global,global,local),{...global,x:-1200,y:20});
  assert.deepEqual(mergeBounds(global,local),{...local,x:300,y:10});
  assert.deepEqual(mergeBounds(local),local);
});
