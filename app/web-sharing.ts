import {chacha20poly1305} from "@noble/ciphers/chacha.js";
import {hkdf} from "@noble/hashes/hkdf.js";
import {sha256} from "@noble/hashes/sha2.js";
import {withinInboxLimit} from "../platform/share-stream.ts";

// Browser counterpart of collaboration/wire.rs. HTTP on a LAN does not provide
// SubtleCrypto. Use the same authenticated records over binary WebSocket messages.
const encoder=new TextEncoder(),decoder=new TextDecoder("utf-8",{fatal:true});
const protocol=encoder.encode("MGCanvas/1"),extensions=encoder.encode("MGC/rt01");
const limit=1024*1024;
function direction(token:Uint8Array,challenge:Uint8Array,label:"host"|"guest"){
  const key=hkdf(sha256,token,challenge,encoder.encode("MGCanvas/1"+label),32);
  let seq=0n;
  return ()=>{
    if(seq>=(1n<<64n))throw Error();
    const nonce=new Uint8Array(12);
    new DataView(nonce.buffer).setBigUint64(4,seq++);
    return chacha20poly1305(key,nonce,protocol);
  };
}
type Direction=ReturnType<typeof direction>;
type Event={kind:"connected";peer:0;realtime:true}|{kind:"data"|"preview"|"view";peer:0;data:string};

export function webToken(value:string){
  // 32 bytes in canonical unpadded base64url, including the final two zero bits.
  if(!/^[\w-]{42}[AEIMQUYcgkosw048]$/.test(value))return;
  return Uint8Array.from(atob(value.replaceAll("-","+").replaceAll("_","/")),c=>c.charCodeAt(0));
}

export class WebPeer {
  private socket:WebSocket;
  private closed=false;
  private incoming:Event[]=[];
  private size=0;
  private wake?:()=>void;
  private rx?:Direction;
  private tx?:Direction;
  private authenticated=false;
  private heartbeat?:number;
  private lastRead=0;
  private lastWrite=0;
  private outstanding:number[]=[];
  private samples=new Map<"view"|"preview",string>();

  constructor(token:Uint8Array){
    const socket=this.socket=new WebSocket("ws://"+location.host+"/socket");
    socket.binaryType="arraybuffer";
    const challenge=crypto.getRandomValues(new Uint8Array(64));
    challenge.set(extensions);
    socket.onopen=()=>socket.send(new Uint8Array([...protocol,...challenge.subarray(0,32)]));
    socket.onclose=socket.onerror=()=>this.close();
    socket.onmessage=event=>{
      if(this.closed)return;
      try{
        if(!(event.data instanceof ArrayBuffer))throw Error();
        const frame=new Uint8Array(event.data);
        if(!this.rx){
          if(frame.length!==32||!extensions.every((v,i)=>frame[i]===v))throw Error();
          challenge.set(frame,32);
          this.rx=direction(token,challenge,"host");
          this.tx=direction(token,challenge,"guest");
          token.fill(0);
          return;
        }
        if(frame.length<20||frame.length>limit+20||new DataView(frame.buffer).getUint32(0)!==frame.length-20)throw Error();
        const data=decoder.decode(this.rx().decrypt(frame.subarray(4)));
        this.lastRead=performance.now();
        if(!this.authenticated){
          if(data)throw Error();
          this.write("");
          this.authenticated=true;
          this.heartbeat=window.setInterval(()=>{
            if(performance.now()-this.lastRead>35000)return this.close();
            try{this.keepAlive();}catch{this.close();}
          },10000);
          this.push({kind:"connected",peer:0,realtime:true});
        }else if(data.startsWith("~")){
          const credit=data.charCodeAt(1)-48;
          if(!Number.isInteger(credit)||credit<0||credit>this.outstanding.length||!credit&&data.length===2)throw Error();
          this.outstanding.splice(0,credit);
          if(data.length>2){
            const view=data[2]==="V";
            this.push({kind:view?"view":"preview",peer:0,data:data.slice(view?3:2)});
          }
          this.flush(data.length>2?1:0);
        }else if(data)this.push({kind:"data",peer:0,data});
        // Timers can be throttled in a background tab. The host also sends
        // empty records on idle connections, so reply from the read path.
        this.keepAlive();
      }catch{this.close();}
    };
  }
  private keepAlive(){
    if(performance.now()-this.lastWrite>=9000)this.write("");
  }
  private push(event:Event){
    if(event.kind!=="connected")this.size+=event.data.length;
    if(!withinInboxLimit(this.incoming.length+1,this.size))throw Error();
    this.incoming.push(event);
    this.wake?.();
  }
  async receive(){
    if(!this.closed&&!this.incoming.length)await new Promise<void>(resolve=>{this.wake=resolve;});
    this.wake=undefined;
    if(this.closed)throw Error();
    this.size=0;
    return this.incoming.splice(0);
  }
  private write(text:string){
    if(this.closed||!this.tx||this.socket.readyState!==WebSocket.OPEN||this.socket.bufferedAmount>2*limit)throw Error();
    const bytes=encoder.encode(text);
    if(bytes.length>limit)throw Error();
    const frame=new Uint8Array(bytes.length+20);
    new DataView(frame.buffer).setUint32(0,bytes.length);
    frame.set(this.tx().encrypt(bytes),4);
    this.socket.send(frame);
    this.lastWrite=performance.now();
  }
  async send(data:string){
    while(!this.closed&&this.socket.bufferedAmount>256*1024)await new Promise(resolve=>setTimeout(resolve,10));
    this.write(data);
  }
  sample(kind:"preview"|"view",data:string){
    this.samples.set(kind,data);
    this.flush(0);
  }
  // Match the host preview credit window. Only the newest sample of each
  // kind needs to survive while the host is catching up.
  private flush(credit:number){
    for(const [kind,data] of this.samples){
      if(this.outstanding.length>=6||this.outstanding.reduce((a,b)=>a+b,0)>=32768)break;
      const frame="~"+credit+(kind==="view"?"V":"")+"["+data+"]";
      this.write(frame);
      credit=0;
      this.samples.delete(kind);
      this.outstanding.push(frame.length);
    }
    if(credit)this.write("~"+credit);
  }
  close(){
    if(this.closed)return;
    this.closed=true;
    clearInterval(this.heartbeat);
    this.socket.onmessage=null;
    this.rx=this.tx=undefined;
    this.socket.close();
    this.incoming.length=0;
    this.wake?.();
  }
}
