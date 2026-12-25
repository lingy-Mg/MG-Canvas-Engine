import test from "node:test";
import assert from "node:assert/strict";
import {boxBounds,worldToScreen,ZOOM} from "../core/geometry.ts";
import {nodeEditCamera} from "../app/node-edit-view.ts";

const area={left:0,top:60,right:960,bottom:700};
const node={at:{x:-190,y:-100},width:380,height:200,rotation:0};
const offset={x:500,y:350};

test("keep a readable node in place, including large type on a zoomed-out board",()=>{
  for(const [zoom,size] of [[1,13],[.37,36],[2,8]]){
    const camera={zoom,offset};
    assert.equal(nodeEditCamera(camera,node,size,area),camera);
  }
});

test("zoom the board around the node when its projected text is too small",()=>{
  for(const zoom of [.37,.05,.001]){
    const focused=nodeEditCamera({zoom,offset},node,13,area);
    assert.equal(focused.zoom*13,16);
    assert.deepEqual(worldToScreen({x:0,y:0},focused),offset);
  }
});

test("enlarge small targets even with readable text and keep rotated corners in view",()=>{
  const small={at:{x:410,y:300},width:48,height:26,rotation:Math.PI/4};
  const focused=nodeEditCamera({zoom:1,offset},small,14,area);
  assert.ok(focused.zoom>1);
  const bounds=boxBounds(small);
  const end=worldToScreen(bounds.max,focused);
  assert.ok(end.x<=area.right-11.99&&end.y<=area.bottom-11.99);
});

test("prioritize readable text on a narrow phone, respecting the camera limit for scaled maps",()=>{
  const phone={left:0,top:0,right:360,bottom:300};
  const focused=nodeEditCamera({zoom:.05,offset},node,13,phone);
  assert.ok(focused.zoom*13>=12);
  assert.ok(focused.zoom*node.width<=phone.right);
  assert.equal(nodeEditCamera({zoom:.05,offset},node,.1,phone).zoom,ZOOM.max);
});
