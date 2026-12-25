import {test} from "node:test";
import assert from "node:assert/strict";
import {bindSounds} from "../app/canvas-preferences.ts";
import {editorSounds,changeSound} from "../app/editor-sounds.ts";
import {paperSounds} from "../scripts/paper-sounds.mjs";
import {inkDrive,PaperMotion,paperTexture,WritingActivity} from "../app/ink-sound.ts";
import {CueDynamics,defaultSounds,matchingPreset,parseSoundSettings,soundCues,soundPatterns,soundPresetIds,soundPresets,soundStyles,synthesizeSound,type SoundCue} from "../app/sound-effects.ts";
import {WorkspaceUI} from "../app/react/workspace-ui.ts";
import {EditorSession} from "../session/editor.ts";
import {deleteTopic,foldTopic,setTopicCompletion} from "../features/mindmap.ts";
import {boardPreferences} from "../platform/obsidian/board-preferences.ts";
import {INK_BRUSH_VERSION} from "../features/ink.ts";
import type {InkObject} from "../core/document.ts";
import {mixed} from "./fixtures/mixed.ts";

test("each richer level retains every previous action, from placement and removal to all sounds",()=>{
  assert.deepEqual(soundPresets.basic,["place","remove"]);
  assert.deepEqual(soundPresetIds,["basic","light","rich","all"]);
  const selected=new Set<SoundCue>();
  for(const id of soundPresetIds){
    const cues:readonly SoundCue[]=soundPresets[id];
    assert(cues.length>selected.size);
    for(const cue of selected)assert(cues.includes(cue));
    for(const cue of cues)selected.add(cue);
    assert.equal(selected.size,cues.length);
    assert.equal(matchingPreset([...cues].reverse()),id);
  }
  assert.deepEqual(selected,new Set(soundCues));
  assert.equal(matchingPreset(["place","child"]),"custom");
  assert.equal(matchingPreset([]),"custom");
});

test("previous preferences keep their switch, style and volume with only placement and removal enabled",()=>{
  const old={enabled:true,style:"water",volume:67};
  assert.deepEqual(parseSoundSettings(JSON.stringify(old)),{...old,paperVolume:40,cues:["place","remove"]});
  assert.deepEqual(parseSoundSettings('{"cues":[]}').cues,[]);
  assert.deepEqual(parseSoundSettings('{"cues":["child","child","bad",false,"remove"]}').cues,["remove","child"]);
  assert.deepEqual(parseSoundSettings('{"cues":"wrong"}').cues,["place","remove"]);
});

test("existing levels include the eraser, custom lists and explicit opt-outs retain their choices",()=>{
  for(const id of soundPresetIds){
    const cues=soundPresets[id].filter(cue=>cue!=="erase");
    assert.equal(matchingPreset(parseSoundSettings(JSON.stringify({cues})).cues),id);
    assert.deepEqual(new Set(parseSoundSettings(JSON.stringify({version:2,cues})).cues),new Set(cues));
  }
  assert.deepEqual(parseSoundSettings('{"cues":["ink"]}').cues,["ink"]);
  assert.deepEqual(parseSoundSettings('{"cues":["erase"]}').cues,["erase"]);
});

test("sound settings are opt-in, bounded and shared between workspace modes, not documents",()=>{
  for(const raw of [null,"","bad JSON","null","false","[]",'{"enabled":"yes","style":"unknown","volume":"loud"}'])
    assert.deepEqual(parseSoundSettings(raw),defaultSounds);
  assert.equal(parseSoundSettings('{"volume":130}').volume,100);
  assert.equal(parseSoundSettings('{"volume":-1}').volume,0);
  assert.equal(parseSoundSettings('{"paperVolume":112}').paperVolume,100);
  assert.equal(parseSoundSettings('{"paperVolume":-4}').paperVolume,0);
  assert.equal(parseSoundSettings('{"paperVolume":null}').paperVolume,40);
  const writes:string[]=[],{storage:localStorage}=boardPreferences(null,m=>writes.push(m.value!));
  const host=Object.assign(new EventTarget(),{localStorage});
  const lifetime=new AbortController(),key="mg-canvas:workspace-sounds";
  Object.defineProperty(globalThis,"window",{configurable:true,value:host});
  try{
    const ui=new WorkspaceUI(),player=bindSounds(ui,lifetime.signal);
    assert(!player.enabled);assert.deepEqual(writes,[]);
    ui.dispatch("canvas-sounds","click",new Event("click"));
    assert(player.enabled);
    ui.dispatch("sound-chime","change",new Event("change"));
    ui.mode.set("pro");
    assert.deepEqual(JSON.parse(localStorage.getItem(key)!),{enabled:true,style:"chime",volume:40,paperVolume:40,cues:["place","remove"],version:2});
    ui.dispatch("sound-preset-rich","change",new Event("change"));
    assert(ui.control("sound-cue-child").read().checked);
    assert(player.inkEnabled&&player.eraserEnabled);
    assert(!ui.control("sound-preview-erase").read().disabled);
    assert(!ui.control("sound-cue-save").read().checked);
    ui.dispatch("sound-clear","click",new Event("click"));
    assert(!player.enabled);
    assert(ui.control("sound-preview-ink").read().disabled);
    assert(ui.control("sound-preview-erase").read().disabled);
    assert.deepEqual(JSON.parse(localStorage.getItem(key)!).cues,[]);
    const sync=(raw:string|null)=>host.dispatchEvent(Object.assign(new Event("storage"),{key,storageArea:localStorage,newValue:raw}));
    sync('{"enabled":true,"paperVolume":0,"volume":70,"cues":["ink","erase","place"]}');
    assert(player.enabled&&!player.inkEnabled&&!player.eraserEnabled);
    assert.equal(ui.control("sound-paper-volume").read().value,"0");
    assert.equal(ui.control("sound-volume").read().value,"70");
    assert(!ui.control("sound-paper-volume").read().disabled);
    sync('{"enabled":true,"paperVolume":0,"cues":["ink","erase"]}');
    assert(!player.enabled&&ui.control("sound-preview").read().disabled);
    sync('{"enabled":true,"cues":["erase"]}');
    assert(!player.inkEnabled&&player.eraserEnabled);
    sync('{"enabled":true,"cues":["ink"]}');
    assert(player.inkEnabled&&!player.eraserEnabled);
    sync('{"enabled":true,"cues":["finish"]}');
    assert(player.enabled);
    assert(ui.control("sound-cue-finish").read().checked);
    assert(!ui.control("sound-cue-place").read().checked);
    assert.equal(ui.control("sound-preset").read().value,"custom");
    sync('{"enabled":true,"style":"pixel","volume":0}');
    assert(!player.enabled);assert(ui.control("sound-preview").read().disabled);
    assert(ui.control("sound-preset-basic").read().checked);
    assert(ui.control("sound-pixel").read().checked);
    sync(null);assert(!ui.control("canvas-sounds").read()["aria-checked"]);
    assert.equal(writes.length,4);
    lifetime.abort();sync('{"enabled":true}');assert(!player.enabled);
  }finally{
    lifetime.abort();Reflect.deleteProperty(globalThis,"window");
  }
});

test("alternating actions ease off together, skipped repeats do not affect the next cue",()=>{
  const dynamics=new CueDynamics();
  assert.equal(dynamics.next("undo",0),1);
  assert.equal(dynamics.next("undo",20),0);
  const levels=Array.from({length:12},(_,i)=>dynamics.next(i%2?"undo":"redo",50*(i+1)));
  assert(levels.every((v,i)=>v>=.45&&v<1&&v<=(levels[i-1]??1)));
  assert(levels.at(-1)!<.55);
  assert.equal(dynamics.next("adjust",940),1);
  assert.equal(dynamics.next("adjust",1020),0);
  assert(dynamics.next("adjust",1040)>0);
  dynamics.reset();
  assert.equal(dynamics.next("adjust",1041),1);
});

test("paper speed follows screen distance and sample time, ignoring resting jitter and stale packets",()=>{
  for(const zoom of [.2,1,5])for(const hz of [60,120,240]){
    const motion=new PaperMotion([0,0,.2],0);
    for(let i=1;i<=hz;i++){
      const ms=1000*i/hz;
      const next=motion.move([ms*.75/zoom,0,.7],zoom,ms)!;
      assert(Math.abs(next.speed-.75)<1e-6);
      assert(!next.reverse);
    }
  }
  const motion=new PaperMotion([0,0,.1],0);
  for(let i=1;i<30;i++)assert.equal(motion.move([i%2 ? .2 : -.15,.1,.8],1,i*8),undefined);
  const slow=motion.move([.5,0,.5],1,240)!;
  assert(slow.speed>0&&slow.speed<.03);
  assert.equal(motion.move([800,0,.5],1,239),undefined);
  const burst=motion.move([8.5,0,.5],1,248)!;
  assert(burst.speed>slow.speed&&burst.speed<1);
});

test("ink briefly adds drag to one eraser pass and a pause resets its direction",()=>{
  const motion=new PaperMotion([0,0,.5],0);
  assert.equal(motion.move([8,0,.5],1,10)!.ink,0);
  const loaded=motion.move([16,0,.5],1,20,true)!;
  assert.equal(loaded.ink,1);
  const back=motion.move([0,0,.5],1,90)!;
  assert(back.reverse&&back.ink>0&&back.ink<1);
  const resumed=motion.move([16,0,.5],1,300)!;
  assert(!resumed.reverse&&!resumed.ink);
});

test("continuous writing eases off across brief lifts and recovers during a real pause",()=>{
  const activity=new WritingActivity();
  assert.equal(activity.gain(0),1);
  const gains=Array.from({length:20},(_,i)=>activity.gain((i+1)*.1));
  assert(gains.every((value,i)=>value>=.5&&value<=(gains[i-1]??1)));
  assert(gains.at(-1)!<.55);
  const resting=activity.gain(2.7);
  assert(resting>.55&&resting<1);
  assert.equal(activity.gain(4.4),1);
  const fine=new WritingActivity();
  for(let i=0;i<=240;i++)fine.gain(i/240);
  assert(Math.abs(fine.gain(1)-gains[9])<1e-6);
});

test("pen, highlighter and eraser use distinct paper loops independent of the UI sound style",async()=>{
  for(const cue of ["ink","erase"] as const){
    assert(!defaultSounds.cues.includes(cue));
    assert(soundPresets.light.includes(cue));
  }
  const checkLevels=(wave:Float32Array)=>{
    const rms=Math.sqrt(wave.reduce((sum,x)=>sum+x*x,0)/wave.length);
    assert(rms>.01&&rms<.2);
    assert(wave.every(x=>Math.abs(x)<.95));
  };
  const paper=await paperSounds();
  Object.assign(globalThis,paper);
  try{
    const textures=new Set<string>();
    for(const tool of ["pen","marker","eraser"] as const){
      const loop=paperTexture(tool);
      checkLevels(loop);
      assert(loop.length>=24000);
      textures.add(Buffer.from(loop.buffer).toString("base64"));
      const soft=inkDrive(.5,.1,tool),firm=inkDrive(.5,.95,tool),fast=inkDrive(1.4,.95,tool);
      assert.equal(inkDrive(0,1,tool).gain,0);
      assert(firm.gain<fast.gain&&fast.gain<1);
      assert(fast.rate>firm.rate&&fast.rate-firm.rate<.2);
      assert.equal(soft.rate,firm.rate);
      if(tool==="eraser"){
        const loaded=inkDrive(.5,.95,tool,1);
        assert(soft.gain<firm.gain&&soft.body<firm.body);
        assert(loaded.rate<firm.rate&&loaded.body>firm.body&&loaded.gain>firm.gain);
        assert(inkDrive(10,1,tool,1).gain<.85);
        assert(fast.body<firm.body);
      }else{
        assert.equal(firm.body,fast.body);
        assert(soft.gain<firm.gain&&firm.body-soft.body>=8);
        assert(inkDrive(.08,.5,tool).rate+.15<inkDrive(1.8,.5,tool).rate);
      }
    }
    assert.equal(textures.size,3);
  }finally{for(const key of Object.keys(paper))Reflect.deleteProperty(globalThis,key);}
});

test("every sound style has short, non-clipping, distinct cues with silent endpoints",()=>{
  assert(soundStyles.length>=4);
  const samples=new Set<string>();
  for(const cue of Object.keys(soundPatterns) as (keyof typeof soundPatterns)[])for(const style of soundStyles){
    const wave=synthesizeSound(style,cue,44100);
    assert(wave.length>0&&wave.length<44100*.35);
    assert.equal(wave[0],0);assert.equal(wave.at(-1),0);
    let peak=0;
    for(const value of wave)peak=Math.max(peak,Math.abs(value));
    assert(peak>.04&&peak<.95,style+" "+cue+" peak "+peak);
    const bytes=Buffer.from(wave.buffer).toString("base64");
    assert(!samples.has(bytes),style+" "+cue);
    samples.add(bytes);
  }
});

test("accepted editor actions produce one cue per operation and history replay has its own sound",()=>{
  const e=new EditorSession(mixed,{offset:{x:0,y:0},zoom:1});
  const heard:SoundCue[]=[];
  let before=e.doc;
  e.listen((change,origin)=>{
    const cue=change&&changeSound(before,e.doc,change,origin);
    if(cue)heard.push(cue);
    before=e.doc;
  });
  const root={mapId:"map-a",topicId:"root-a"},child={...root,topicId:"child-a"};
  e.select("note");e.pan({x:2,y:1});
  assert(e.moveSelection({x:5,y:0}));
  assert(e.setBoardLocks(["note"],true));
  assert(!e.moveSelection({x:1,y:0}));
  assert(e.setBoardLocks(["note"],false));
  assert(foldTopic(e,root));assert(foldTopic(e,root));
  assert(setTopicCompletion(e,child,true));assert(deleteTopic(e,child));
  e.undo();e.redo();
  const add={label:"arbitrary",patches:["a","b"].map(id=>({op:"putObject" as const,value:{...mixed.objects.note,id}}))};
  assert(e.commitEdit(add,e.generation));
  assert(e.commitEdit({label:"任意",patches:[{op:"removeObject",id:"a"},{op:"removeObject",id:"b"}]},e.generation));
  assert.equal(e.commitBatchEdit(add,e.generation,()=>{}),"committed");
  const edit={label:"typing",patches:[{op:"putObject" as const,value:{...mixed.objects.note,text:"editing"}}]};
  assert(e.commitEdit(edit,e.generation,undefined,undefined,{start:e.history,head:e.history}));
  e.open(mixed,true);
  assert.deepEqual(heard,["move","lock","unlock","fold","unfold","complete","remove","undo","redo","place","remove"]);
});

test("only ordinary objects in a mixed paste produce a placement cue",()=>{
  const editor=new EditorSession(mixed,{offset:{x:0,y:0},zoom:1});
  const heard:SoundCue[]=[];
  let before=editor.doc;
  editor.listen((change,origin)=>{
    const cue=change&&changeSound(before,editor.doc,change,origin);
    if(cue)heard.push(cue);
    before=editor.doc;
  });
  const ink:InkObject={kind:"ink",id:"ink-1",at:{x:20,y:30},brushVersion:INK_BRUSH_VERSION,
    color:"#334488",baseWidth:6,samples:[[0,0,.2],[5,7,.6],[10,9,1]]};
  assert(editor.commitEdit({label:"paste",patches:[{op:"putObject",value:ink}]},editor.generation));
  assert.deepEqual(heard,[]);
  assert(editor.commitEdit({label:"paste",patches:[
    {op:"putObject",value:{...ink,id:"ink-2"}},
    {op:"putObject",value:{...mixed.objects.note,id:"note-copy"}},
  ]},editor.generation));
  assert.deepEqual(heard,["place"]);
});

test("a single input committing one edit and opening another uses the most specific cue",async()=>{
  const heard:SoundCue[]=[];
  const player={enabled:true,play:(cue:SoundCue)=>heard.push(cue)};
  const feedback=editorSounds(player,()=>true);
  feedback.cue("place");feedback.cue("edit");
  await Promise.resolve();
  feedback.cue("finish");feedback.cue("child");
  await Promise.resolve();
  feedback.cue("sibling");feedback.cue("edit");
  await Promise.resolve();
  feedback.cue("finish");player.enabled=false;
  await Promise.resolve();
  assert.deepEqual(heard,["place","child","sibling"]);
});
