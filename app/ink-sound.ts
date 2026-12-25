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

export function inkDrive(speed:number,pressure:number,tool:PaperTool){
  const velocity=Math.max(0,speed);
  const motion=Math.sqrt(velocity/(velocity+.42));
  // Faster movement brings the individual grains closer together. Pressure
  // brings out the body of the nib without transposing the paper sound.
  if(tool==="eraser"){
    // The soft rubber grips at low speed, then slides more freely.
    return {gain:.85*motion*motion,rate:.77+.32*motion,body:4-3*motion};
  }
  const marker=tool==="marker";
  return {
    gain:motion*(.45+.4*pressure),
    rate:marker ? .68+.4*motion : .63+.54*motion,
    body:marker ? -6+10*pressure : -8+12*pressure,
  };
}

type Voice={source:AudioBufferSourceNode;volume:AudioParam;body:AudioParam;tool:PaperTool};
type Contact=Voice&{last:InkSample;time:number;dx:number;dy:number};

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

function drive(voice:Voice,time:number,speed:number,pressure:number,gain=1,reverse=false){
  const values=inkDrive(speed,pressure,voice.tool);
  // A direction change briefly unloads the rubber, even between two fast samples.
  if(reverse)voice.volume.setTargetAtTime(0,time,.003);
  voice.volume.setTargetAtTime(values.gain*gain,time+(reverse ? .012 : 0),.014);
  voice.source.playbackRate.setTargetAtTime(values.rate,time,.018);
  voice.body.setTargetAtTime(values.body,time,.012);
}

export class InkSound{
  private readonly textures=new Map<PaperTool,AudioBuffer>();
  private contact?:Contact;
  private readonly ctx:AudioContext;
  private readonly level:GainNode;
  private readonly tips:BiquadFilterNode;
  private readonly activity=new WritingActivity();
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
    return {source,volume:gain.gain,body:body.gain,tool};
  }
  // Use the live signal path for a light, slow stroke and a firmer quick one.
  preview(cue:"ink"|"erase",when:number){
    const tools:PaperTool[]=cue==="ink"?["pen","marker"]:["eraser"];
    const sources=tools.map((tool,index)=>{
      const start=when+index*1.2,voice=this.start(tool,start,false);
      const activity=new WritingActivity();
      for(let i=0;i<=60;i++){
        const t=i/60;
        if(tool==="eraser"){
          const speed=Math.sin(4*Math.PI*t)**2;
          drive(voice,start+t,speed,.5,1,i>0&&i%15===0);
        }else{
          const light=t<.6,phase=light?t/.56:(t-.65)/.35;
          const speed=Math.max(0,Math.sin(Math.PI*phase))*(light ? .28 : 1.3);
          drive(voice,start+t,speed,light ? .28 : .88,activity.gain(t));
        }
      }
      voice.source.stop(start+1.08);
      return voice.source;
    });
    return {sources,duration:tools.length*1.2};
  }
  write(sample:InkSample,zoom:number,tool:PaperTool){
    const ctx=this.ctx,time=performance.now();
    const contact=this.contact;
    if(!contact){
      this.contact={...this.start(tool,ctx.currentTime,true),last:sample,time,dx:0,dy:0};
      return;
    }
    const dt=time-contact.time,previous=contact.last;
    const dx=(sample[0]-previous[0])*zoom,dy=(sample[1]-previous[1])*zoom;
    const distance=Math.hypot(dx,dy);
    if(distance<.05||(dt<6&&distance<4))return;
    const erasing=tool==="eraser";
    const reverse=erasing&&dt<100&&dx*contact.dx+dy*contact.dy<-.4*distance*Math.hypot(contact.dx,contact.dy);
    contact.dx=dx;contact.dy=dy;
    contact.time=time;contact.last=sample;
    const now=ctx.currentTime;
    // A stationary tip fades even when no further pointer events arrive.
    contact.volume.cancelScheduledValues(now);
    const speed=distance/Math.max(4,Math.min(dt,48));
    drive(contact,now,speed,sample[2],erasing?1:this.activity.gain(time/1000),reverse);
    contact.volume.setTargetAtTime(0,now+.032,.017);
  }
  lift(){
    const contact=this.contact;
    if(!contact)return;
    this.contact=undefined;
    const now=this.ctx.currentTime;
    contact.volume.cancelScheduledValues(now);
    contact.volume.setTargetAtTime(0,now,.007);
    contact.source.stop(now+.042);
  }
}
