import type {InkSample} from "../features/ink.ts";

export type PaperTool="pen"|"marker"|"eraser";
declare const __PEN_PCM__:string,__MARKER_PCM__:string,__ERASER_PCM__:string;
const paperRate=24000;

export function paperTexture(tool:PaperTool){
  const bytes=atob(tool==="eraser"?__ERASER_PCM__:tool==="marker"?__MARKER_PCM__:__PEN_PCM__);
  const samples=new Float32Array(bytes.length/2);
  for(let i=0;i<samples.length;i++){
    const pcm=bytes.charCodeAt(i*2)|(bytes.charCodeAt(i*2+1)<<8);
    samples[i]=(pcm>=32768?pcm-65536:pcm)/32768;
  }
  return samples;
}

export function inkDrive(speed:number,pressure:number,tool:PaperTool,ink=0){
  const velocity=Math.max(0,speed);
  const motion=Math.sqrt(velocity/(velocity+.42));
  // Faster movement brings the individual grains closer together. Pressure
  // brings out the body of the nib without transposing the paper sound.
  if(tool==="eraser"){
    // More contact area makes the rubber sound thicker. Crossing a stroke
    // adds a little drag to the same loop, even if a sweep erased many lines.
    return {
      gain:.85*motion*motion*(.68+.32*pressure)*(.86+.14*ink),
      rate:.77+.32*motion-.07*ink,
      body:4-3*motion+5*(pressure-.5)+2.5*ink,
    };
  }
  const marker=tool==="marker";
  return {
    gain:motion*(.45+.4*pressure),
    rate:marker ? .68+.4*motion : .63+.54*motion,
    body:marker ? -6+10*pressure : -8+12*pressure,
  };
}

export type SoundVoice={source:AudioBufferSourceNode;volume:AudioParam;start:number};
type Voice=SoundVoice&{body:AudioParam;tool:PaperTool};

export function fadeVoice({source,volume,start}:SoundVoice,now:number,release=.005){
  if(start>=now){source.stop(now);return;}
  volume.cancelScheduledValues(now);
  volume.setTargetAtTime(0,now,release);
  source.stop(now+6*release);
}

// Use device sample time for motion and the audio clock only for playback.
// Accumulate tiny movements until they leave the resting tip's dead zone.
export class PaperMotion{
  private last:InkSample;
  private time:number;
  private dx=0;
  private dy=0;
  private speed=0;
  private inkAt=-Infinity;
  constructor(sample:InkSample,time:number,hit=false){
    this.last=sample;this.time=time;
    if(hit)this.inkAt=time;
  }
  move(sample:InkSample,zoom:number,time:number,hit=false){
    const dt=time-this.time;
    if(dt<0)return;
    if(hit)this.inkAt=time;
    const dx=(sample[0]-this.last[0])*zoom,dy=(sample[1]-this.last[1])*zoom;
    const distance=Math.hypot(dx,dy);
    if(distance<.4||dt<4&&distance<4)return;
    const reverse=dt<90&&dx*this.dx+dy*this.dy<-.4*distance*Math.hypot(this.dx,this.dy);
    const elapsed=Math.max(4,Math.min(dt,64));
    const speed=Math.min(4,distance/elapsed);
    // Smooth short timing irregularities without carrying momentum across turns.
    const keep=reverse||dt>=64||!this.speed?0:Math.exp(-elapsed/18);
    this.speed=keep*this.speed+(1-keep)*speed;
    this.dx=dx;this.dy=dy;this.time=time;this.last=sample;
    return {speed:this.speed,reverse,ink:Math.max(0,1-(time-this.inkAt)/140)};
  }
}

// Brief lifts between letters are still part of the same run. Count elapsed
// time instead of events so high-rate pens don't become quieter than a mouse.
export class WritingActivity{
  private last=-Infinity;
  private amount=0;
  gain(now:number){
    const gap=Math.max(0,now-this.last);
    this.last=now;
    if(gap<=.18)this.amount=Math.min(1,this.amount+gap/1.25);
    else this.amount=Math.max(0,this.amount-(gap-.18)/1.4);
    return 1-.48*this.amount;
  }
}

function drive(voice:Voice,time:number,speed:number,pressure:number,gain:number,reverse=false,ink=0){
  const values=inkDrive(speed,pressure,voice.tool,ink);
  // A direction change briefly unloads the rubber, even between two fast samples.
  if(reverse)voice.volume.setTargetAtTime(0,time,.003);
  voice.volume.setTargetAtTime(values.gain*gain,time+(reverse ? .012 : 0),.014);
  voice.source.playbackRate.setTargetAtTime(values.rate,time,.018);
  voice.body.setTargetAtTime(values.body,time,.012);
}

export class InkSound{
  private readonly textures=new Map<PaperTool,AudioBuffer>();
  private contact?:Voice&{motion:PaperMotion};
  private readonly ctx:AudioContext;
  private readonly level:GainNode;
  private readonly tips:BiquadFilterNode;
  private readonly activity=new WritingActivity();
  private readonly rubbing=new WritingActivity();
  constructor(ctx:AudioContext,output:GainNode,volume:number){
    this.ctx=ctx;
    this.level=ctx.createGain();
    this.level.gain.value=volume/100;
    this.level.connect(output);
    // Tame the bright edge of the nib without dulling ordinary UI cues.
    this.tips=ctx.createBiquadFilter();
    this.tips.type="highshelf";this.tips.frequency.value=2200;this.tips.gain.value=-6;
    this.tips.connect(this.level);
  }
  setVolume(volume:number){
    this.level.gain.setTargetAtTime(volume/100,this.ctx.currentTime,.012);
  }
  private start(tool:PaperTool,when:number,live:boolean):Voice{
    const ctx=this.ctx;
    let buffer=this.textures.get(tool);
    if(!buffer){
      const samples=paperTexture(tool);
      buffer=ctx.createBuffer(1,samples.length,paperRate);
      buffer.getChannelData(0).set(samples);
      this.textures.set(tool,buffer);
    }
    const source=ctx.createBufferSource(),gain=ctx.createGain(),body=ctx.createBiquadFilter();
    source.buffer=buffer;source.loop=live;
    gain.gain.value=0;
    body.type="lowshelf";body.frequency.value=tool==="eraser"?800:tool==="marker"?1250:1750;
    source.connect(gain);gain.connect(body);body.connect(tool==="eraser"?this.level:this.tips);
    source.onended=()=>{source.disconnect();gain.disconnect();body.disconnect();};
    source.start(when,live?Math.random()*buffer.duration:0);
    return {source,volume:gain.gain,body:body.gain,tool,start:when};
  }
  // Use the live signal path for a light, slow stroke and a firmer quick one.
  preview(cue:"ink"|"erase",when:number){
    const tools:PaperTool[]=cue==="ink"?["pen","marker"]:["eraser"];
    const voices=tools.map((tool,index)=>{
      const start=when+index*1.2,voice=this.start(tool,start,false);
      const activity=new WritingActivity();
      for(let i=0;i<=60;i++){
        const t=i/60;
        if(tool==="eraser"){
          const speed=Math.sin(4*Math.PI*t)**2;
          // A light pass on paper, then a firmer pass across two strokes.
          const ink=t<.5?0:Math.max(0,1-Math.abs(t%.25-.125)/.12);
          drive(voice,start+t,speed,t<.5 ? .27 : .82,(1+activity.gain(t))/2,i>0&&i%15===0,ink);
        }else{
          const light=t<.6,phase=light?t/.56:(t-.65)/.35;
          const speed=Math.max(0,Math.sin(Math.PI*phase))*(light ? .28 : 1.3);
          drive(voice,start+t,speed,light ? .28 : .88,activity.gain(t));
        }
      }
      voice.source.stop(start+1.08);
      return voice;
    });
    return {voices,duration:tools.length*1.2};
  }
  write(sample:InkSample,zoom:number,tool:PaperTool,time=performance.now(),hit=false){
    const ctx=this.ctx;
    if(this.contact&&this.contact.tool!==tool)this.lift();
    const contact=this.contact;
    if(!contact){
      this.contact={...this.start(tool,ctx.currentTime,true),motion:new PaperMotion(sample,time,hit)};
      return;
    }
    const motion=contact.motion.move(sample,zoom,time,hit);
    if(!motion)return;
    const erasing=tool==="eraser";
    const gain=erasing?(1+this.rubbing.gain(time/1000))/2:this.activity.gain(time/1000);
    const now=ctx.currentTime;
    // A stationary tip fades even when no further pointer events arrive.
    contact.volume.cancelScheduledValues(now);
    drive(contact,now,motion.speed,sample[2],gain,erasing&&motion.reverse,motion.ink);
    contact.volume.setTargetAtTime(0,now+.032,.017);
  }
  lift(){
    const contact=this.contact;
    if(!contact)return;
    this.contact=undefined;
    fadeVoice(contact,this.ctx.currentTime,.007);
  }
}
