import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {assertDocument,type BoardDocument} from "../core/document.ts";
import {isValidatedHistoryDocument,withTimerProgress} from "../core/history.ts";
import {localToWorld} from "../core/geometry.ts";
import {timerDefaults,type TimerObject} from "../core/timer.ts";
import {captureClipboard,decodeClipboard,encodeClipboard,pasteClipboard} from "../features/clipboard.ts";
import {captureStyle,styleKey} from "../features/creation-styles.ts";
import {deleteBoardSelection} from "../features/flow.ts";
import {AssetVault} from "../features/image-assets.ts";
import {hasFont} from "../features/object-font.ts";
import {minimumTimerBox} from "../features/placement.ts";
import {encodeBoardMarkdown} from "../platform/board-markdown.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {encodeProjectArchive,readProjectArchive} from "../platform/project-archive.ts";
import {checkedHead} from "../platform/workspace-store.ts";
import {buildScene} from "../scene/board.ts";
import {SceneProjection} from "../scene/projector.ts";
import {timerFace,timerHit} from "../scene/timer-layout.ts";
import {EditorSession} from "../session/editor.ts";
import {resizeObject} from "../session/resize.ts";
import {canAdjust,clockText,countdownFields,maxCountdown,minute,nextRoundAt,parseCountdown,reading,restoreRound,snapshotTimers,
  splitRows,startRound,stepCountdown,timerNote,timerProgress,updateRound} from "../features/timer.ts";

const card:TimerObject={...timerDefaults,id:"time",kind:"timer",at:{x:-80,y:60},audible:false,seconds:215};
const board:BoardDocument={id:"board",theme:"paper",schemaVersion:14,order:[card.id],objects:{time:card},assets:{}};
const camera={zoom:1.5,offset:{x:30,y:80}},vault=new AssetVault();

test("timer faces can move independently or cover an object without disabling its drag cache",()=>{
  const other={...card,id:"front",at:{x:40,y:80}};
  const scene=new SceneProjection({...board,objects:{time:card,front:other},order:["time","front"]});
  const lower=scene.translationLayer({movers:[card],connectors:[]});
  assert.deepEqual([...lower!.foreground],["front"]);
  const both=scene.translationLayer({movers:[card,other],connectors:[]});
  assert.deepEqual([...both!.ids],["time","front"]);
});

test("only visible running clocks need per-second wake-ups, without losing the deadline",()=>{
  const watch=startRound(null,200),timer=startRound(2*minute,200);
  assert.equal(nextRoundAt(watch,false),Infinity);
  assert.equal(nextRoundAt(timer,false),120200);
  for(const round of [watch,timer]){
    assert.equal(nextRoundAt(round,true),1200);
    const returned=updateRound(round,"tick",69349);
    assert.equal(nextRoundAt(returned,true),70200);
    assert.equal(reading(returned),round.duration===null?"01:09":"00:51");
    for(const action of ["pause","stop"] as const){
      const stopped=updateRound(round,action,500);
      assert.equal(nextRoundAt(stopped,false),Infinity);
      assert.equal(nextRoundAt(stopped,true),Infinity);
    }
  }
  const expired=updateRound(timer,"tick",120201);
  assert.equal(nextRoundAt(expired,true),121200);
  assert.equal(nextRoundAt(expired,false),Infinity);
});

test("legacy timer boards without checkpoints still reject scripts, task links and live state",async()=>{
  assertDocument(board);
  assert.equal(hasFont(card),false);
  assert.equal(styleKey(card),undefined);assert.deepEqual(captureStyle(card),{});
  for(const fields of [{phase:"running"},{elapsed:42},{origin:99},{interaction:{}},{taskLinks:[]},
    {mode:"clock"},{seconds:0},{seconds:6000},{seconds:1.2},{audible:"true"}]){
    assert.throws(()=>assertDocument({...board,objects:{time:{...card,...fields}}}));
  }
  assert.throws(()=>assertDocument({...board,schemaVersion:13}));
  assert.throws(()=>assertDocument({...board,objects:{},order:[]}));
  for(const encoding of ["legacy","editable"] as const)
    assert.deepEqual(decodeProject(encodeProject(board,vault,{},encoding)).document,board);
  assert.deepEqual((await readProjectArchive(await encodeProjectArchive(board,vault))).document,board);
  assert.equal(checkedHead({version:1,token:"token",camera,lineage:14}).lineage,14);
  assert.match(encodeBoardMarkdown(board,"读书会"),/倒计时 215 秒/);
  assert(buildScene(board)[0].items.some(p=>p.kind==="text"&&p.text==="03:35"));
});

test("timer copies retain settings but no progress and coexist with Gantt tasks, grouping, delete and undo",()=>{
  const source={...board,objects:{time:{...card,title:"问答",progress:{durationSeconds:180,elapsedMs:3500}}}};
  const data=decodeClipboard(encodeClipboard(captureClipboard(source,[card.id],vault)!))!;
  for(const name of ["M5X-Flow-Groups","Canvas-Gantt"]){
    const start=decodeProject(readFileSync(new URL("../docs/fixtures/"+name+".mgcanvas",import.meta.url),"utf8")).document;
    const editor=new EditorSession(start,camera);
    assert(pasteClipboard(editor,vault,data));
    const copy=editor.doc.objects[editor.selection!];
    assert(copy.kind==="timer"&&copy.id!==card.id);
    assert.equal(copy.seconds,215);assert.equal(copy.audible,false);
    assert.equal(copy.title,"问答");assert.equal(copy.progress,undefined);
    assert.equal(editor.doc.schemaVersion,14);
    if(start.flowGroups)assert.equal(editor.doc.flowGroups!.baseVersion,14);
    assertDocument(editor.doc);
    assert(deleteBoardSelection(editor));assert.equal(editor.doc.schemaVersion,start.schemaVersion);
    editor.undo();assert.equal(editor.doc.schemaVersion,14);assertDocument(editor.doc);
    editor.redo();assert.equal(editor.doc.schemaVersion,start.schemaVersion);
  }
});

test("timer controls use the painted geometry at every size and round phase",()=>{
  const running=startRound(215000,0);
  const small=resizeObject(card,"se",{x:-500,y:-500},false)!;assert(small.kind==="timer");
  assert.equal(small.width,minimumTimerBox.width);assert.equal(small.height,minimumTimerBox.height);
  for(const item of [card,{...card,...minimumTimerBox,rotation:Math.PI/5},{...card,width:675,height:320}]){
    for(const round of [undefined,running,updateRound(running,"pause",1000),updateRound(running,"stop",1000),updateRound(running,"tick",215000)]){
      const {controls}=timerFace(item,round);
      for(const c of controls){
        const point=localToWorld({x:c.x+c.width/2,y:c.y+c.height/2},item);
        assert.equal(timerHit(item,point,round),c.command);
      }
      assert.equal(timerHit(item,localToWorld({x:10,y:12},item),round),undefined);
    }
  }
});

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
  assert.deepEqual(expired,{phase:"finished",elapsed:1_999_900,duration:600_000,deadline:600_100});
  assert.equal(reading(expired),"+23:19");
  for(const action of ["pause","more","tick","stop"] as const){
    assert.equal(reading(updateRound(start,action,600_100)),"00:00");
    assert.equal(reading(updateRound(expired,action,3_000_000)),"+39:59");
  }
});

test("running and adjusted clocks reopen paused with exact fractions in every project encoding",async()=>{
  const watch={...card,id:"watch",mode:"stopwatch" as const,title:"讨论"};
  const doc={...board,objects:{time:card,watch},order:[card.id,watch.id]};
  const timer=updateRound(startRound(215000,100),"more",300);
  const split=updateRound(startRound(null,100),"split",3700);
  const saved=snapshotTimers(doc,new Map([[card.id,{item:card,round:timer}],["watch",{item:watch,round:split}]]),new Set(),10555);
  assert.equal(card.progress,undefined);
  const archive=await readProjectArchive(await encodeProjectArchive(saved,vault));
  for(const project of [archive,...(["legacy","editable"] as const).map(enc=>decodeProject(encodeProject(saved,vault,{},enc)))]){
    const {time,watch}=project.document.objects;
    assert(time.kind==="timer"&&watch.kind==="timer");
    assert.deepEqual(time.progress,{durationSeconds:275,elapsedMs:10455});
    assert.deepEqual(watch.progress,{elapsedMs:10455,splitsMs:[3600]});
    const paused=restoreRound(time.progress!),readingBefore=reading(paused);
    assert.equal(readingBefore,"04:25");
    assert.equal(nextRoundAt(paused,true),Infinity);
    assert.equal(updateRound(paused,"tick",9e8),paused);
    assert.equal(reading(updateRound(updateRound(paused,"resume",9e8),"tick",9e8+545)),"04:24");
    const cleared=snapshotTimers(project.document,new Map(),new Set(["watch"]),1);
    assert.deepEqual(cleared.objects.watch,{...card,id:"watch",mode:"stopwatch",title:"讨论"});
    assert.equal(cleared.objects.time,time);
  }
});

test("stopwatch keeps splits through pause, stop, continue and posting a note",()=>{
  const watch={...card,mode:"stopwatch" as const,title:"阅读"};
  const first=updateRound(startRound(null,0),"split",5150);
  const paused=updateRound(first,"pause",7050);
  const resumed=updateRound(restoreRound(timerProgress(paused,100000)),"resume",200000);
  const next=updateRound(resumed,"split",203000);
  const stop=updateRound(next,"stop",205000);
  assert.equal(stop.phase,"result");
  assert.equal(nextRoundAt(stop,true),Infinity);
  assert.deepEqual(splitRows(stop).map(row=>row.time),["00:05","00:05","00:02"]);
  assert.equal(timerNote(watch,stop),"阅读　00:12\n第 1 段　00:05\n第 2 段　00:05\n第 3 段　00:02");
  assert.equal(updateRound(stop,"resume",700000).elapsed,12050);
  assert.equal(restoreRound(timerProgress(stop,1500000)).phase,"paused");
  assert.deepEqual(timerFace(watch,stop).controls.map(c=>c.command),["clear","resume","details","note","start"]);
  assert.deepEqual(timerFace({...watch,...minimumTimerBox},first).controls.map(c=>c.command),["pause"]);
});

test("only validated timer checkpoints can use the worker save path, without changing history",()=>{
  const editor=new EditorSession(board,camera);
  const history=editor.history;
  const times={durationSeconds:215,elapsedMs:5123};
  const doc=withTimerProgress(editor.doc,new Map([[card.id,times]]));
  times.elapsedMs++;
  assert(isValidatedHistoryDocument(doc));
  assert(doc.objects.time.kind==="timer"&&doc.objects.time.progress?.elapsedMs===5123);
  assert(Object.isFrozen(doc.objects.time.progress));
  assert.equal(editor.history,history);
  assert.equal(editor.doc.objects.time.kind==="timer"&&editor.doc.objects.time.progress,undefined);
  assert.throws(()=>withTimerProgress(doc,new Map([["unknown",times]])));
  assert.throws(()=>withTimerProgress(doc,new Map([[card.id,{...times,durationSeconds:0}]])));
  assert(!isValidatedHistoryDocument(withTimerProgress(board,new Map([[card.id,times]]))));
});

test("expired checkpoints never rearm, and invalid checkpoints cannot inject live state",()=>{
  const saved=timerProgress(startRound(10000,200),15250);
  const over=restoreRound(saved);
  assert.equal(reading(over),"+00:05");
  assert.equal(nextRoundAt(over,true),Infinity);
  assert.equal(updateRound(over,"resume",1e6).phase,"finished");
  for(const changes of [{title:"  "},{title:"x".repeat(41)},{progress:{elapsedMs:0}},{progress:{...saved,deadline:1}},
    {progress:{...saved,elapsedMs:-1}},{progress:{...saved,durationSeconds:0}},{progress:{...saved,splitsMs:[500]}},
    {mode:"stopwatch",progress:saved},{mode:"stopwatch",progress:{elapsedMs:5000,splitsMs:[2000,2000]}},
    {mode:"stopwatch",progress:{elapsedMs:5000,splitsMs:[5001]}}])
    assert.throws(()=>assertDocument({...board,objects:{time:{...card,...changes}}}));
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
