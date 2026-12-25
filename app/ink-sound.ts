import type {InkSample} from "../features/ink.ts";

// Excite the paper, nib and fine surface grain with the same irregular impacts.
// The broad felt tip has less high-frequency scratch than the pen.
export function paperTexture(rate:number,marker:boolean,seconds=1.1){
  const data=new Float32Array(Math.ceil(rate*seconds));
  function resonance(hz:number,q:number){
    const angle=2*Math.PI*Math.min(.43,hz/rate),a=Math.sin(angle)/(2*q);
    const b=a/(1+a),c=2*Math.cos(angle)/(1+a),d=(a-1)/(1+a);
    let prior=0,older=0;
    return (delta:number)=>{
      const y=b*delta+c*prior+d*older;
      older=prior;prior=y;
      return y;
    };
  }
  const body=resonance(marker?540:940,1.6),nib=resonance(marker?1390:2690,2.1);
  const grain=resonance(marker?2680:5130,1.4);
  let seed=1732,one=0,two=0,roughness=0;
  const noise=()=>(seed=Math.imul(1664525,seed)+1013904223|0)/2147483648;
  for(let i=0;i<data.length;i++){
    roughness+=(noise()-roughness)*340/rate;
    const hit=noise()*(noise()>.91?2.4:.62),delta=hit-two;
    two=one;one=hit;
    const wave=body(delta)*.65+nib(delta)+grain(delta)*(marker ? .28 : .62);
    // Taper both ends so a long stroke can cross the loop boundary quietly.
    const edge=Math.min(1,i/(rate*.002),(data.length-1-i)/(rate*.002));
    data[i]=Math.tanh(wave*(marker ? .55 : .4)*Math.max(.25,1+roughness*5))*.78*edge;
  }
  return data;
}

export function inkDrive(speed:number,pressure:number){
  const motion=Math.sqrt(Math.min(1,Math.max(0,speed)/1.4));
  return {gain:(.16+.65*motion)*(.44+.68*pressure),rate:.74+.55*motion};
}

// The settings preview uses two brief passes over the same paper as live input.
export function inkPreview(rate:number){
  const samples=paperTexture(rate,false,.25);
  for(let i=0;i<samples.length;i++){
    const t=i/rate,phase=t<.115?t/.1:(t-.115)/.135;
    const weight=phase>=1?0:Math.sin(Math.PI*phase);
    samples[i]*=weight*inkDrive(weight,.65).gain;
  }
  return samples;
}

type Contact={source:AudioBufferSourceNode;gain:GainNode;last:InkSample;time:number};
export class InkSound{
  private readonly textures=new Map<boolean,AudioBuffer>();
  private contact?:Contact;
  private readonly ctx:AudioContext;
  private readonly output:GainNode;
  constructor(ctx:AudioContext,output:GainNode){this.ctx=ctx;this.output=output;}
  write(sample:InkSample,zoom:number,marker:boolean){
    const ctx=this.ctx,time=performance.now();
    const starting=!this.contact;
    let contact=this.contact;
    if(!contact){
      let buffer=this.textures.get(marker);
      if(!buffer){
        const samples=paperTexture(ctx.sampleRate,marker);
        buffer=ctx.createBuffer(1,samples.length,ctx.sampleRate);
        buffer.getChannelData(0).set(samples);
        this.textures.set(marker,buffer);
      }
      const source=ctx.createBufferSource(),gain=ctx.createGain();
      source.buffer=buffer;source.loop=true;
      gain.gain.value=0;
      source.connect(gain);gain.connect(this.output);
      source.onended=()=>{source.disconnect();gain.disconnect();};
      source.start(0,Math.random()*buffer.duration);
      this.contact=contact={source,gain,last:sample,time};
    }
    const dt=time-contact.time,previous=contact.last;
    const distance=Math.hypot(sample[0]-previous[0],sample[1]-previous[1])*zoom;
    if(!starting&&(dt<6||distance<.05))return;
    contact.time=time;contact.last=sample;
    const drive=inkDrive(distance/Math.max(dt,6),sample[2]);
    const now=ctx.currentTime,volume=contact.gain.gain;
    // A stationary tip fades even when no further pointer events arrive.
    volume.cancelScheduledValues(now);
    volume.setTargetAtTime(drive.gain,now,.005);
    volume.setTargetAtTime(0,now+(distance ? .032 : .012),.012);
    contact.source.playbackRate.setTargetAtTime(drive.rate,now,.018);
  }
  lift(){
    const contact=this.contact;
    if(!contact)return;
    this.contact=undefined;
    const now=this.ctx.currentTime;
    contact.gain.gain.cancelScheduledValues(now);
    contact.gain.gain.setTargetAtTime(0,now,.004);
    contact.source.stop(now+.024);
  }
}
