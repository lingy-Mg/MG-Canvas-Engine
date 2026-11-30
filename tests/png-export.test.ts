import assert from "node:assert/strict";
import {test} from "node:test";
import {BOARD_PNG_SCALES,boardPngFrame} from "../app/png-render.ts";

test("PNG export multiplies the full frame and preserves placement at every scale",()=>{
  const bounds={min:{x:-40.5,y:20.25},max:{x:70,y:72}};
  for(const scale of BOARD_PNG_SCALES){
    const frame=boardPngFrame(bounds,scale);
    assert.deepEqual([frame.width,frame.height],[159*scale,100*scale]);
    assert.deepEqual(frame.offset,{x:64.5*scale,y:3.75*scale});
    assert.equal(frame.fits,true);
  }
  const blank=boardPngFrame(undefined,4);
  assert.deepEqual([blank.width,blank.height],[1024,768]);
});

test("PNG export reports dimension and area limits without reducing the scale",()=>{
  const min={x:0,y:0};
  assert.equal(boardPngFrame({min,max:{x:4048,y:1}},4).fits,true);
  const wide=boardPngFrame({min,max:{x:4049,y:1}},4);
  assert.equal(wide.width,16388);
  assert.equal(wide.fits,false);
  const square={min,max:{x:1000,y:1000}};
  assert.equal(boardPngFrame(square,4).fits,false);
  assert.equal(boardPngFrame(square,3).fits,true);
});
