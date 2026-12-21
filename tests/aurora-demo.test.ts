import test from "node:test";
import assert from "node:assert/strict";
import {clock,mission,telemetry,phases,launch,split,landed,down,stop} from "../scripts/aurora-demo/timeline.mjs";

test("exhibit uses a single clock for countdown, split, touchdown and replay",()=>{
  assert.equal(clock(0,true),"T−00:06.0");
  assert.equal(clock(launch),"T+00:00");
  assert.equal(clock(stop),"T+00:42");
  assert.equal(mission(-1).t,0);
  assert.equal(mission(100).t,stop);
  for(const [time,label] of phases)assert.equal(mission(time).title,label);
  for(const t of [launch,9,split]){
    const [a,b]=telemetry(t);
    assert.equal(a.h,b.h);
    assert.equal(a.v,b.v);
  }
  assert.ok(telemetry(split+1)[1].h>telemetry(split+1)[0].h);
  assert.equal(mission(landed).stage,0);
  assert.equal(mission(landed).focus.h,0);
  assert.ok(mission(landed,"standard","1").focus.h>0);
  assert.equal(mission(down).stage,1);
  assert.deepEqual(telemetry(stop).map(p=>[p.h,p.v,p.fuel]),[[0,0,12],[0,0,15]]);
});

test("both stages stay in bounds and spend fuel monotonically in all three scenarios",()=>{
  for(const scenario of ["standard","reserve","outage"]){
    let prev=[100,100];
    for(let k=0;k<=stop*50;k++){
      const t=k/50;
      const parts=telemetry(t,scenario);
      for(const [idx,p] of parts.entries()){
        assert.ok(p.fuel>0&&p.fuel<=prev[idx]);
        assert.ok(p.h>=0&&p.thrust>=0&&p.thrust<=1);
        if(t>=launch&&t<(idx?25:20))assert.ok(p.v>=0);
        else assert.ok(p.v<=0);
        if(t>=(idx?down:landed))assert.deepEqual([p.h,p.v,p.thrust],[0,0,0]);
      }
      prev=parts.map(p=>p.fuel);
    }
  }
  assert.equal(mission(40,"reserve").parts[0].fuel,2);
  assert.ok(mission(25,"reserve").focus.h<mission(25).focus.h);
});

test("an outage only affects data visibility, and seeking reconstructs both views",()=>{
  const prior=mission(21,"outage");
  assert.ok(prior.lost);
  assert.equal(mission(24,"outage").lost,false);
  assert.equal(mission(21).lost,false);
  assert.deepEqual(mission(21,"outage","0").parts,prior.parts);
  assert.deepEqual(mission(21,"outage"),prior);
  assert.equal(mission(16,"standard","0").focus.status,"滑行");
  assert.equal(mission(16,"standard","1").focus.status,"爬升");
});
