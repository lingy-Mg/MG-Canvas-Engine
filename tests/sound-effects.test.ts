import {test} from "node:test";
import assert from "node:assert/strict";
import {bindSounds} from "../app/canvas-preferences.ts";
import {editorSounds,changeSound} from "../app/editor-sounds.ts";
import {inkDrive,paperTexture} from "../app/ink-sound.ts";
import {defaultSounds,matchingPreset,parseSoundSettings,soundCues,soundPatterns,soundPresetIds,soundPresets,soundStyles,synthesizeSound,type SoundCue} from "../app/sound-effects.ts";
import {WorkspaceUI} from "../app/react/workspace-ui.ts";
import {EditorSession} from "../session/editor.ts";
import {deleteTopic,foldTopic,setTopicCompletion} from "../features/mindmap.ts";
import {boardPreferences} from "../platform/obsidian/board-preferences.ts";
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
  assert.deepEqual(parseSoundSettings(JSON.stringify(old)),{...old,cues:["place","remove"]});
  assert.deepEqual(parseSoundSettings('{"cues":[]}').cues,[]);
  assert.deepEqual(parseSoundSettings('{"cues":["child","child","bad",false,"remove"]}').cues,["remove","child"]);
  assert.deepEqual(parseSoundSettings('{"cues":"wrong"}').cues,["place","remove"]);
});

test("sound settings are opt-in, bounded and shared between workspace modes, not documents",()=>{
  for(const raw of [null,"","bad JSON","null","false","[]",'{"enabled":"yes","style":"unknown","volume":"loud"}'])
    assert.deepEqual(parseSoundSettings(raw),defaultSounds);
  assert.equal(parseSoundSettings('{"volume":130}').volume,100);
  assert.equal(parseSoundSettings('{"volume":-1}').volume,0);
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
    assert.deepEqual(JSON.parse(localStorage.getItem(key)!),{enabled:true,style:"chime",volume:40,cues:["place","remove"]});
    ui.dispatch("sound-preset-rich","change",new Event("change"));
    assert(ui.control("sound-cue-child").read().checked);
    assert(!ui.control("sound-cue-save").read().checked);
    ui.dispatch("sound-clear","click",new Event("click"));
    assert(!player.enabled);
    assert.deepEqual(JSON.parse(localStorage.getItem(key)!).cues,[]);
    const sync=(raw:string|null)=>host.dispatchEvent(Object.assign(new Event("storage"),{key,storageArea:localStorage,newValue:raw}));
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

test("handwriting uses its own paper texture, pressure and speed across all sound styles",()=>{
  assert(!defaultSounds.cues.includes("ink"));
  assert(soundPresets.light.includes("ink"));
  const soft=inkDrive(.5,.1),firm=inkDrive(.5,.95),fast=inkDrive(1.4,.95);
  assert(soft.gain<firm.gain&&firm.gain<fast.gain&&fast.gain<1);
  assert(fast.rate>firm.rate);
  for(const rate of [44100,48000,96000]){
    const pen=paperTexture(rate,false),marker=paperTexture(rate,true);
    assert.notDeepEqual(pen,marker);
    const preview=synthesizeSound("wood","ink",rate);
    for(const style of soundStyles)assert.deepEqual(synthesizeSound(style,"ink",rate),preview);
    for(const wave of [pen,marker,preview]){
      assert(wave[0]===0&&wave.at(-1)===0);
      const rms=Math.sqrt(wave.reduce((sum,x)=>sum+x*x,0)/wave.length);
      assert(rms>.01&&rms<.2);
      assert(wave.every(x=>Math.abs(x)<.95));
    }
  }
});

test("every sound style has short, non-clipping, distinct cues with silent endpoints",()=>{
  assert(soundStyles.length>=4);
  const samples=new Set<string>();
  for(const cue of Object.keys(soundPatterns) as SoundCue[])for(const style of soundStyles){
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
