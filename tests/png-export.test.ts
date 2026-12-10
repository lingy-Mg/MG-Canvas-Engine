import assert from "node:assert/strict";
import {test} from "node:test";
import {BOARD_PNG_SCALES,boardPngFrame} from "../app/png-render.ts";

test("PNG export multiplies the full frame and preserves placement at every scale",()=>{
  const bounds={min:{x:-40.5,y:20.25},max:{x:70,y:72}};
  for(const scale of BOARD_PNG_SCALES){
    const frame=boardPngFrame(bounds,scale);
    assert.deepEqual([frame.width,frame.height],[159*scale,100*scale]);
    assert.deepEqual(frame.offset,{x:64.5*scale,y:3.75*scale});
  }
  const blank=boardPngFrame(undefined,4);
  assert.deepEqual([blank.width,blank.height],[1024,768]);
});

test("PNG export keeps large board dimensions at the requested scale",()=>{
  const bounds={min:{x:158.604,y:-804},max:{x:10216,y:6217}};
  for(const scale of BOARD_PNG_SCALES){
    const {width,height}=boardPngFrame(bounds,scale);
    assert.deepEqual([width,height],[10106*scale,7069*scale]);
  }
});
