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
  if(tool==="eraser")return {gain:.86*motion,rate:.77+.23*motion,body:0};
  const marker=tool==="marker";
  return {
    gain:motion*(.47+.5*pressure),
    rate:marker ? .68+.4*motion : .63+.54*motion,
    body:marker ? -6+10*pressure : -8+12*pressure,
  };
}

type Voice={source:AudioBufferSourceNode;volume:AudioParam;body:AudioParam;tool:PaperTool};
type Contact=Voice&{last:InkSample;time:number};

function drive(voice:Voice,time:number,speed:number,pressure:number){
  const values=inkDrive(speed,pressure,voice.tool);
  voice.volume.setTargetAtTime(values.gain,time,.008);
  voice.source.playbackRate.setTargetAtTime(values.rate,time,.018);
  voice.body.setTargetAtTime(values.body,time,.012);
}

export class InkSound{
  private readonly textures=new Map<PaperTool,AudioBuffer>();
  private contact?:Contact;
  private readonly ctx:AudioContext;
  private readonly output:GainNode;
  constructor(ctx:AudioContext,output:GainNode){this.ctx=ctx;this.output=output;}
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
    body.type="lowshelf";body.frequency.value=tool==="marker"?1250:1750;
    source.connect(gain);gain.connect(body);body.connect(this.output);
    source.onended=()=>{source.disconnect();gain.disconnect();body.disconnect();};
    source.start(when,live?Math.random()*buffer.duration:0);
    return {source,volume:gain.gain,body:body.gain,tool};
  }
  // Use the live signal path for a light, slow stroke and a firmer quick one.
  preview(cue:"ink"|"erase",when:number){
    const tools:PaperTool[]=cue==="ink"?["pen","marker"]:["eraser"];
    const sources=tools.map((tool,index)=>{
      const start=when+index*1.2,voice=this.start(tool,start,false);
      for(let i=0;i<=60;i++){
        const t=i/60;
        if(tool==="eraser"){
          drive(voice,start+t,Math.abs(Math.sin(4*Math.PI*t)),.5);
        }else{
          const light=t<.6,phase=light?t/.56:(t-.65)/.35;
          const speed=Math.max(0,Math.sin(Math.PI*phase))*(light ? .28 : 1.3);
          drive(voice,start+t,speed,light ? .28 : .88);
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
      this.contact={...this.start(tool,ctx.currentTime,true),last:sample,time};
      return;
    }
    const dt=time-contact.time,previous=contact.last;
    const distance=Math.hypot(sample[0]-previous[0],sample[1]-previous[1])*zoom;
    if(distance<.05||(dt<6&&distance<4))return;
    contact.time=time;contact.last=sample;
    const now=ctx.currentTime;
    // A stationary tip fades even when no further pointer events arrive.
    contact.volume.cancelScheduledValues(now);
    drive(contact,now,distance/Math.max(4,Math.min(dt,48)),sample[2]);
    contact.volume.setTargetAtTime(0,now+.032,.013);
  }
  lift(){
    const contact=this.contact;
    if(!contact)return;
    this.contact=undefined;
    const now=this.ctx.currentTime;
    contact.volume.cancelScheduledValues(now);
    contact.volume.setTargetAtTime(0,now,.004);
    contact.source.stop(now+.024);
  }
}
