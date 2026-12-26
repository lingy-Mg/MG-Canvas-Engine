import {test} from "node:test";
import assert from "node:assert/strict";
import {InkInput} from "../features/ink-input.ts";
import {LaserTail,LASER_RELEASE_MS} from "../features/laser-trail.ts";

const pt=(x:number,y=0)=>({x,y});
const options={camera:{zoom:2,offset:pt(40)},brush:{color:"#123456",baseWidth:4},laser:true,fingerInk:false};
const touch=(id:number)=>({id,device:"touch" as const,at:pt(60),primaryTip:true});

const camera={zoom:1,offset:pt(0)};
const sample=(x:number,timeStamp:number)=>({...pt(x),timeStamp});

test("the tail follows velocity and clips inside sparse samples, with a fine tail and a round 4px tip",()=>{
  for(const speed of [.25,1,2]){
    const tail=new LaserTail();
    tail.append([sample(0,0),sample(100*speed,100)],100);
    tail.append([sample(100*speed,100),sample(200*speed,200)],200);
    const line=tail.frame(camera);
    assert.equal(line[0].x,40*speed);
    assert.equal(line[0].radius,0);
    assert.deepEqual(line.at(-1),{...pt(200*speed),radius:2});
    assert(line.some(p=>p.radius>.5&&p.radius<1.5));
    assert(line.every((p,i)=>!i||p.radius>=line[i-1].radius));
    for(const zoom of [.25,8]){
      const view=tail.frame({zoom,offset:pt(-35,7)});
      assert.deepEqual(view.at(-1),{...pt(200*speed*zoom-35,7),radius:2});
      assert.deepEqual(view.map(p=>p.radius),line.map(p=>p.radius));
    }
  }
});

test("a released trail holds briefly, thins from the back and disappears without another stroke",()=>{
  const tail=new LaserTail();
  tail.append([sample(0,0),sample(160,160)],160);
  const initial=tail.frame(camera),held=tail.frame(camera,300),leaving=tail.frame(camera,850);
  assert(held.at(-1)!.radius>1.98);
  assert(leaving.length<initial.length);
  assert.deepEqual(leaving.slice(1).map(({x,y})=>pt(x,y)),initial.slice(1-leaving.length).map(({x,y})=>pt(x,y)));
  assert.equal(leaving[0].x,30);
  assert.equal(leaving[0].radius,0);
  assert(leaving.at(-1)!.radius>0&&leaving.at(-1)!.radius<1.1);
  assert.deepEqual(tail.frame(camera,LASER_RELEASE_MS),[]);
});

test("coalesced pen readings include contact and lift times and behave like separate moves",()=>{
  const input=new InkInput(),tail=new LaserTail(),batched=new LaserTail();
  input.down({...touch(1),device:"pen",timeStamp:10},options);
  const [move]=input.move(1,[{at:pt(80),timeStamp:50},{at:pt(100),timeStamp:150}]);
  const [lift]=input.up(1,pt(120),190);
  assert(move.kind==="laser-motion"&&lift.kind==="laser-motion");
  assert.deepEqual(move.points,[sample(10,10),sample(20,50),sample(30,150)]);
  assert.deepEqual(lift.points,[sample(30,150),sample(40,190)]);
  batched.append([...move.points,...lift.points],300);
  tail.append(move.points,160);tail.append(lift.points,200);
  assert.deepEqual(tail.frame(camera),batched.frame(camera));
});

test("a burst of same-tick positions is bounded and preserves the latest tip",()=>{
  const tail=new LaserTail();
  tail.append(Array.from({length:4097},(_,i)=>pt(i)),10);
  const line=tail.frame(camera);
  assert(line.length<600);
  assert.deepEqual(line.at(-1),{...pt(4096),radius:2});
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
