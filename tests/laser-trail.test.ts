import {test} from "node:test";
import assert from "node:assert/strict";
import {InkInput} from "../features/ink-input.ts";
import {LaserTail,LASER_HOLD_PX} from "../features/laser-trail.ts";

const pt=(x:number,y=0)=>({x,y});
const options={camera:{zoom:2,offset:pt(40)},brush:{color:"#123456",baseWidth:4},laser:true,fingerInk:false};
const touch=(id:number)=>({id,device:"touch" as const,at:pt(60),primaryTip:true});

test("keep the last 72 CSS pixels along the curve, including a cut inside a sparse sample",()=>{
  for(const zoom of [.25,1,8]){
    const tail=new LaserTail();
    const a=pt(0),b=pt(42/zoom),c=pt(42/zoom,30/zoom),d=pt(-90/zoom,30/zoom);
    assert.deepEqual(tail.append([a,b],zoom),[]);
    assert.deepEqual(tail.append([b,c],zoom),[]);
    assert.equal(tail.held.length,2);
    const fading=tail.append([c,d],zoom);
    assert.deepEqual(fading.map(s=>s.length),[42,30,60]);
    assert.deepEqual(tail.held,[{from:pt(-18/zoom,30/zoom),to:d,length:LASER_HOLD_PX}]);
    assert.deepEqual(tail.append([d,d],zoom),[]);
    assert.equal(tail.held[0].length,72);
  }
});

test("a coalesced laser burst releases the entire prefix and only splits the boundary sample",()=>{
  const points=Array.from({length:4097},(_,i)=>pt(i*5));
  const tail=new LaserTail(),fading=tail.append(points,1);
  assert.equal(fading.length,4082);
  assert.equal(fading.at(-1)?.length,3);
  assert.equal(tail.held.length,15);
  assert.deepEqual(fading.at(-1)?.to,tail.held[0].from);
  assert.equal(tail.held.reduce((sum,s)=>sum+s.length,0),LASER_HOLD_PX);
  assert.deepEqual(tail.held.at(-1)?.to,points.at(-1));
});

test("laser gestures have no ink draft or commit and resume after a pan without bridging the gap",()=>{
  const input=new InkInput(),mouse={...touch(2),device:"mouse" as const,at:pt(20)};
  assert.deepEqual(input.down({...touch(1),device:"pen"},options),[{kind:"laser-start"}]);
  assert.equal(input.preview,undefined);
  assert.deepEqual(input.move(1,[{at:pt(80)},{at:pt(100)}]),[{kind:"laser-motion",points:[pt(10),pt(20),pt(30)]}]);
  assert.deepEqual(input.laserTip,pt(100));
  input.beginPan(mouse);assert.equal(input.laserTip,undefined);
  input.endPan(mouse,{...options,camera:{zoom:2,offset:pt(80)}});
  assert.deepEqual(input.up(1,pt(120)),[{kind:"laser-motion",points:[pt(10),pt(20)]},{kind:"laser-end"}]);
  assert(!input.drawing);assert.equal(input.laserTip,undefined);
});

test("laser accepts one finger, yields to a pinch, and gives hardware erasing priority",()=>{
  const input=new InkInput();
  assert.equal(input.down(touch(1),options)[0].kind,"laser-start");
  assert.deepEqual(input.down(touch(2),options).map(a=>a.kind),["laser-cancel","nav","nav"]);
  assert.equal(input.laserTip,undefined);
  input.interrupt(true);
  input.down(touch(3),options);
  const actions=input.down({...touch(4),device:"pen"},{...options,eraserDiameterCss:100});
  assert.deepEqual(actions.map(a=>a.kind),["laser-cancel","stroke-start","erase-sweep"]);
  assert(input.erasing);
  input.interrupt(true);input.down(touch(5),options);
  assert.deepEqual(input.cancel(5),[{kind:"laser-cancel"}]);
});
