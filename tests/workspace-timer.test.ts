import assert from "node:assert/strict";
import {test} from "node:test";
import {canAdjust,clockText,countdownFields,maxCountdown,minute,parseCountdown,reading,startRound,stepCountdown,updateRound} from "../app/workspace-timer.ts";

test("pasted countdowns accept localized numbers without truncating invalid times",()=>{
  assert.deepEqual(parseCountdown(" ０３：０８ "),{minutes:"03",seconds:"08"});
  assert.deepEqual(parseCountdown("5:9"),{minutes:"05",seconds:"09"});
  assert.deepEqual(parseCountdown("60:00"),{minutes:"60",seconds:"00"});
  assert.deepEqual(parseCountdown("99:59"),countdownFields(maxCountdown));
  for(const text of ["100:00","-5:20","0:60","9:005","03:30:10","10分","5",""])
    assert.equal(parseCountdown(text),null);
});

test("key steps carry seconds across minutes and respect countdown limits",()=>{
  assert.deepEqual(stepCountdown("59","59","seconds",1),countdownFields(60*minute));
  assert.deepEqual(stepCountdown("01","00","seconds",-1),{minutes:"00",seconds:"59"});
  assert.deepEqual(stepCountdown("99","59","seconds",1),countdownFields(maxCountdown));
  assert.deepEqual(stepCountdown("00","00","seconds",-1),countdownFields(0));
  assert.deepEqual(stepCountdown("00","45","minutes",-1),{minutes:"00",seconds:"45"});
  assert.deepEqual(stepCountdown("98","12","minutes",1),{minutes:"99",seconds:"12"});
});

test("countdown recovers missed ticks and finishes only at its deadline",()=>{
  const start=startRound(10*minute,100);
  assert.equal(reading(start),"10:00");
  assert.equal(reading(updateRound(start,"tick",156_100)),"07:24");
  assert.equal(reading(updateRound(start,"tick",600_099)),"00:01");
  const expired=updateRound(start,"tick",2_000_000);
  assert.deepEqual(expired,{phase:"finished",elapsed:600_000,duration:600_000,deadline:600_100});
  assert.equal(reading(expired),"00:00");
  for(const action of ["pause","more","tick","stop"] as const){
    assert.deepEqual(updateRound(start,action,600_100),expired);
    assert.equal(updateRound(expired,action,3_000_000),expired);
  }
});

test("stopwatch ignores paused intervals, keeps fractions and supports hours",()=>{
  const start=startRound(null,720);
  const paused=updateRound(start,"pause",1719);
  assert.equal(reading(paused),"00:00");
  assert.equal(reading(updateRound(paused,"tick",60_000)),"00:00");
  const resumed=updateRound(paused,"resume",70_000);
  assert.equal(reading(updateRound(resumed,"tick",70_001)),"00:01");
  assert.equal(reading(updateRound(resumed,"tick",70_000+3_599_001)),"01:00:00");
  assert.equal(clockText(100*3600+75),"100:01:15");
  assert.equal(canAdjust(paused,"more"),false);
  assert.equal(canAdjust(resumed,"less"),false);
});

test("canceling stop restores only a previously running timer",()=>{
  const start=startRound(5*minute,0);
  const confirming=updateRound(start,"stop",75_350);
  assert.equal(reading(confirming),"03:45");
  assert.equal(updateRound(confirming,"tick",500_000),confirming);
  const resumed=updateRound(confirming,"cancel",600_000);
  assert.equal(reading(updateRound(resumed,"tick",600_650)),"03:44");
  const paused=updateRound(start,"pause",75_350);
  const fromPaused=updateRound(paused,"stop",600_000);
  assert.deepEqual(updateRound(fromPaused,"cancel",660_000),paused);
});

test("minute adjustments preserve elapsed time and never pass zero or the entry limit",()=>{
  const start=startRound(2*minute,1000);
  const added=updateRound(start,"more",15_567);
  assert.equal(added.duration,3*minute);
  assert.equal(added.elapsed,14_567);
  assert.equal(reading(added),"02:46");
  const paused=updateRound(added,"pause",61_000);
  const less=updateRound(paused,"less",81_000);
  assert.equal(less.phase,"paused");
  assert.equal(reading(less),"01:00");
  assert.equal(canAdjust(less,"less"),false);
  assert.equal(reading(updateRound(less,"less",105_000)),"01:00");
  assert.equal(reading(updateRound(start,"less",61_000)),"01:00");
  const limit=startRound(maxCountdown,0);
  assert.equal(updateRound(limit,"more",0).duration,maxCountdown);
  assert.equal(canAdjust(limit,"more"),false);
});

test("independent rounds never modify one another",()=>{
  const first=startRound(null,200),second=startRound(minute,200);
  const ended=updateRound(second,"tick",60_200);
  assert.equal(ended.phase,"finished");
  assert.equal(first.elapsed,0);
  assert.equal(reading(updateRound(first,"tick",70_200)),"01:10");
  assert.equal(reading(second),"01:00");
});
