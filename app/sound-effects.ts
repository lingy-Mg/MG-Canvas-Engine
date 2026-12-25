import type {InkSample} from "../features/ink.ts";
import {fadeVoice,InkSound,type PaperTool,type SoundVoice} from "./ink-sound.ts";

export const soundStyles=["wood","water","chime","pixel"] as const;
export type SoundStyle=typeof soundStyles[number];

// Each gesture keeps its contour and timing when the material changes.
// Frequency (Hz), duration (ms), strength, onset (ms), final pitch ratio.
type Hit=readonly [number,number,number,number?,number?];
export const soundPatterns={
  place:   [[460,100,.9,0,.78]],
  remove:  [[415,130,.76,0,.39],[215,65,.38,65,.65]],
  child:   [[420,65,.62],[740,110,.85,48]],
  sibling: [[555,68,.63],[575,90,.8,53]],
  edit:    [[575,58,.53,0,1.35]],
  finish:  [[660,72,.62],[495,115,.77,42]],
  cancel:  [[335,70,.44,0,.74]],
  connect: [[360,62,.7,0,1.25],[805,76,.78,35]],
  move:    [[310,62,.5,0,.83]],
  resize:  [[355,82,.53,0,1.38]],
  adjust:  [[510,56,.48]],
  fold:    [[575,55,.59],[320,76,.68,36]],
  unfold:  [[320,55,.59],[575,76,.68,36]],
  complete:[[535,84,.68],[825,153,.87,58,1.06]],
  group:   [[350,55,.5],[480,65,.56,27],[645,87,.72,54]],
  ungroup: [[645,55,.5],[480,65,.56,27],[350,87,.72,54]],
  lock:    [[550,40,.53],[270,75,.82,31]],
  unlock:  [[270,40,.6],[610,75,.68,31]],
  undo:    [[600,109,.73,0,.48]],
  redo:    [[288,109,.73,0,2.08]],
  copy:    [[630,55,.51],[630,55,.63,38]],
  save:    [[430,85,.55],[645,145,.72,72]],
} as const satisfies Record<string,readonly Hit[]>;
export type SoundCue=keyof typeof soundPatterns|"ink"|"erase";
export const soundCues=[...Object.keys(soundPatterns),"ink","erase"] as SoundCue[];
// Increasing the level never turns off a sound from the previous level.
const basic=["place","remove"] as const;
const light=[...basic,"connect","ink","erase","child","sibling"] as const;
const rich=[...light,"edit","finish","fold","unfold","complete","undo","redo"] as const;
export const soundPresets={basic,light,rich,all:soundCues} as const satisfies Record<string,readonly SoundCue[]>;
export type SoundPreset=keyof typeof soundPresets;
export const soundPresetIds=Object.keys(soundPresets) as SoundPreset[];
export function matchingPreset(cues:readonly SoundCue[]){
  return soundPresetIds.find(id=>{
    const preset=soundPresets[id];
    return preset.length===cues.length&&preset.every(cue=>cues.includes(cue));
  })??"custom";
}
export type SoundSettings=Readonly<{enabled:boolean;style:SoundStyle;volume:number;paperVolume:number;cues:readonly SoundCue[]}>;
export const defaultSounds:SoundSettings={enabled:false,style:"wood",volume:40,paperVolume:40,cues:basic};

function volumePercent(value:number,fallback:number){
  return Number.isFinite(value)?Math.min(100,Math.max(0,Math.round(value))):fallback;
}

export function parseSoundSettings(raw:string|null):SoundSettings{
  try{
    const value=raw&&JSON.parse(raw);
    if(value&&typeof value==="object"){
      // Older workspaces have no cue list. An explicit empty list means silence.
      let cues:readonly SoundCue[]=Array.isArray(value.cues)?soundCues.filter(cue=>value.cues.includes(cue)):basic;
      // Only upgrade exact matches for the original presets. Versioned selections
      // keep an explicitly muted eraser muted on the next load.
      if(value.version===undefined&&!cues.includes("erase")){
        const preset=matchingPreset([...cues,"erase"]);
        if(preset!=="custom")cues=soundPresets[preset];
      }
      return {
        enabled:value.enabled===true,
        style:soundStyles.includes(value.style)?value.style:defaultSounds.style,
        volume:volumePercent(value.volume,defaultSounds.volume),
        paperVolume:volumePercent(value.paperVolume,defaultSounds.paperVolume),
        cues,
      };
    }
  }catch{/* A damaged preference must not turn audio on. */}
  return defaultSounds;
}

// Render short mono samples on first use. No downloads, decoder or audio worklet
// are needed in the single-file editor. The last few ms fade to zero.
export function synthesizeSound(style:SoundStyle,cue:keyof typeof soundPatterns,rate:number){
  const hits:readonly Hit[]=soundPatterns[cue];
  const stretch=style==="chime"?1.65:style==="pixel"?0.78:1;
  const length=Math.max(...hits.map(([,duration,,at=0])=>at+duration*stretch));
  const samples=new Float32Array(Math.ceil(rate*length/1000));
  const tau=2*Math.PI;
  for(const [hz,ms,level,at=0,ratio=1] of hits){
    const start=Math.round(rate*at/1000),size=Math.floor(rate*ms*stretch/1000);
    let phase=0,seed=12345;
    for(let i=0;i<size;i++){
      const u=i/size,t=i/rate;
      const pitch=hz*(1+(ratio-1)*(style==="pixel"?Math.floor(u*5)/4:u));
      let wave:number;
      if(style==="wood"){
        // Hollow resonances and a brief, deterministic strike.
        phase+=tau*pitch*(.88+.23*Math.exp(-t*230))/rate;
        seed=Math.imul(1664525,seed)+1013904223|0;
        wave=(Math.sin(phase)+.48*Math.sin(2.72*phase)*Math.exp(-85*t)+
          .64*(seed/2147483648)*Math.exp(-380*t))*Math.exp(-4.7*u);
      }else if(style==="water"){
        phase+=tau*pitch*(.56+.95*(1-Math.exp(-6*u)))/rate;
        wave=(Math.sin(phase)+.13*Math.sin(phase*2))*Math.min(1,t*210)*Math.exp(-3.7*u);
      }else if(style==="chime"){
        phase+=tau*pitch*1.36/rate;
        wave=(.65*Math.sin(phase)+.26*Math.sin(2.56*phase)*Math.exp(-18*t)+
          .12*Math.sin(4.13*phase)*Math.exp(-40*t))*Math.min(1,t*270)*Math.exp(-4.4*u);
      }else{
        // A stepped pitch with a few odd harmonics, softer than a raw square.
        phase+=tau*pitch*.8/rate;
        wave=(Math.sin(phase)+Math.sin(phase*3)/3+Math.sin(phase*5)/5)*(.65-.46*u);
      }
      samples[start+i]+=.36*level*wave*Math.min(1,t*1000,(size-1-i)/(rate*.006));
    }
  }
  return samples;
}

// Count accepted actions across cue types. Rapid undo/redo and quick topic
// entry should ease off even when two different cues alternate.
export class CueDynamics{
  private last?:{cue:SoundCue;time:number};
  private density=0;
  next(cue:SoundCue,time:number){
    const gap=this.last?time-this.last.time:Infinity;
    if(this.last?.cue===cue&&gap<(cue==="move"||cue==="adjust"?95:35))return 0;
    this.last={cue,time};
    this.density=Math.min(1,(this.density+.5)*Math.max(0,1-gap/300));
    return 1-.52*this.density;
  }
  reset(){this.last=undefined;this.density=0;}
}

export class SoundPlayer{
  private settings=defaultSounds;
  private context?:AudioContext;
  private output?:GainNode;
  private writing?:InkSound;
  private buffers=new Map<SoundCue,AudioBuffer>();
  private active=new Set<SoundVoice>();
  private dynamics=new CueDynamics();
  private audible(cue:SoundCue){
    return this.settings.paperVolume>0||(cue!=="ink"&&cue!=="erase");
  }
  get enabled(){return this.settings.enabled&&this.settings.volume>0&&this.settings.cues.some(cue=>this.audible(cue));}
  get inkEnabled(){return this.enabled&&this.audible("ink")&&this.settings.cues.includes("ink");}
  get eraserEnabled(){return this.enabled&&this.audible("erase")&&this.settings.cues.includes("erase");}
  configure(settings:SoundSettings){
    if(this.settings.style!==settings.style){this.stop();this.buffers.clear();}
    else if(this.settings.cues!==settings.cues)this.stop();
    if(settings.paperVolume!==this.settings.paperVolume){
      this.writing?.setVolume(settings.paperVolume);
      if(!settings.paperVolume){
        this.liftPen();
        this.fadeCues(true);
      }
    }
    this.settings=settings;
    if(!this.enabled)this.dispose();
    else if(this.output)this.output.gain.setTargetAtTime(settings.volume/100,this.output.context.currentTime,.012);
  }
  private track(voice:SoundVoice){
    this.active.add(voice);
    voice.source.addEventListener("ended",()=>this.active.delete(voice),{once:true});
  }
  private fadeCues(paperOnly=false){
    if(!this.context)return;
    for(const voice of this.active){
      if(paperOnly&&!("tool" in voice))continue;
      fadeVoice(voice,this.context.currentTime);
      this.active.delete(voice);
    }
  }
  stop(){
    this.liftPen();this.fadeCues();this.dynamics.reset();
  }
  dispose(){
    this.stop();this.buffers.clear();
    if(this.context)void this.context.close().catch(()=>{});
    this.context=undefined;this.output=undefined;this.writing=undefined;
  }
  private audio(){
    const ctx=this.context??=new AudioContext();
    if(!this.output){
      this.output=ctx.createGain();this.output.gain.value=this.settings.volume/100;
      this.output.connect(ctx.destination);
    }
    if(ctx.state!=="running")void ctx.resume().catch(()=>{});
    return ctx;
  }
  private paper(ctx:AudioContext){
    return this.writing??=new InkSound(ctx,this.output!,this.settings.paperVolume);
  }
  write(sample:InkSample,zoom:number,tool:PaperTool,time?:number,hit=false){
    const enabled=tool==="eraser"?this.eraserEnabled:this.inkEnabled;
    if(!enabled||typeof AudioContext==="undefined"||document.hidden)return;
    try{
      if(this.active.size)this.stop();
      const ctx=this.audio();
      this.paper(ctx).write(sample,zoom,tool,time,hit);
    }catch{/* A missing device must not interrupt the pen. */}
  }
  liftPen(){
    this.writing?.lift();
  }
  play(cue:SoundCue){
    // Resolve compound gestures first so muting placement cannot reveal the
    // automatically opened text editor's sound instead.
    if(this.settings.cues.includes(cue)&&this.audible(cue))this.playSequence([cue],false);
  }
  previewPaper(cue:"ink"|"erase"){
    if(this.settings.cues.includes(cue)&&this.audible(cue))this.playSequence([cue],true);
  }
  preview(single=false){
    const order:SoundCue[]=["place","child","remove",...this.settings.cues];
    const selected=[...new Set(order)].filter(key=>this.settings.cues.includes(key)&&this.audible(key));
    this.playSequence(selected.slice(0,single?1:3),true);
  }
  private playSequence(cues:readonly SoundCue[],preview:boolean){
    if(!cues.length||!this.enabled||typeof AudioContext==="undefined"||document.hidden)return;
    const level=preview?1:this.dynamics.next(cues[0],performance.now());
    if(!level)return;
    try{
      const ctx=this.audio();
      // A new gesture takes over immediately. Release the old tail smoothly
      // and cancel future preview notes before they have a chance to play.
      if(preview)this.stop();
      else this.fadeCues();
      const start=ctx.currentTime;
      let delay=0;
      for(const key of cues){
        if(key==="ink"||key==="erase"){
          const demo=this.paper(ctx).preview(key,start+delay);
          for(const voice of demo.voices)this.track(voice);
          delay+=demo.duration;
          continue;
        }
        let buffer=this.buffers.get(key);
        if(!buffer){
          const samples=synthesizeSound(this.settings.style,key,ctx.sampleRate);
          buffer=ctx.createBuffer(1,samples.length,ctx.sampleRate);
          buffer.getChannelData(0).set(samples);
          this.buffers.set(key,buffer);
        }
        const source=ctx.createBufferSource(),gain=ctx.createGain();
        gain.gain.value=level;
        source.buffer=buffer;source.connect(gain);gain.connect(this.output!);
        source.onended=()=>{source.disconnect();gain.disconnect();};
        source.start(start+delay);
        this.track({source,volume:gain.gain,start:start+delay});
        delay+=Math.max(.28,buffer.duration);
      }
    }catch{/* Missing audio hardware or a blocked context must never interrupt an edit. */}
  }
}
