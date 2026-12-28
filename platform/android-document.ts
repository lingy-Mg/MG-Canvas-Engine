// Kept only in device recovery metadata. Never serialize an Android grant into a project.
export type AndroidOrigin=Readonly<{key:string;hash:string;dirty:boolean}>;
export type DocumentAccess=Readonly<{key:string;hash:string;writable:boolean;persisted:boolean;backup?:boolean;previous?:boolean}>;
export type DocumentProblem="conflict"|"readonly"|"unavailable"|"backup"|"failed"|"copy";
export type DocumentState=DocumentProblem|"checking"|"linked"|"pending"|"writing"|"saved";
export const validDigest=(value:unknown):value is string=>typeof value==="string"&&/^[a-f0-9]{64}$/.test(value);
export function validOrigin(value:unknown):value is AndroidOrigin {
  if(!value||typeof value!=="object")return false;
  const {key,hash,dirty}=value as AndroidOrigin;
  return validDigest(key)&&validDigest(hash)&&typeof dirty==="boolean";
}

type Operations={
  probe:(key:string)=>Promise<DocumentAccess>;
  changed?:(key:string)=>Promise<boolean>;
  write:(origin:AndroidOrigin,signal:AbortSignal)=>Promise<string>;
  notify:(checkpoint:boolean)=>void;
};

// One session per adopted board. Bind only after validating its entire contents.
// The digest advances only on a native read-back receipt for our own snapshot.
export class AndroidDocument {
  origin:AndroidOrigin;
  state:DocumentState="checking";
  persisted=false;
  previous=false;
  private revision=0;
  private firstEdit=0;
  private timer?:ReturnType<typeof setTimeout>;
  private operation?:Promise<void>;
  private polling=false;
  private controller=new AbortController();
  private ops:Operations;
  constructor(origin:AndroidOrigin,ops:Operations,access?:DocumentAccess){
    this.origin=origin;
    this.ops=ops;
    if(access)this.accept(access);
  }
  get blocked(){
    return this.state==="readonly"||this.state==="conflict"||this.state==="backup"||
      this.state==="unavailable"||this.state==="failed"||this.state==="copy";
  }
  private get disposed(){return this.controller.signal.aborted;}
  dispose(){clearTimeout(this.timer);this.controller.abort();}
  private accept(data:DocumentAccess){
    this.persisted=data.persisted;
    this.previous=!!data.previous;
    this.state=data.backup?"backup":data.key!==this.origin.key||data.hash!==this.origin.hash?"conflict":
      !data.writable?"readonly":this.origin.dirty?"pending":this.state==="saved"?"saved":"linked";
  }
  private schedule(){
    clearTimeout(this.timer);
    if(this.disposed||this.blocked||!this.origin.dirty||this.operation)return;
    this.firstEdit||=Date.now();
    this.timer=setTimeout(()=>void this.flush(),Math.max(0,Math.min(850,this.firstEdit+5000-Date.now())));
  }
  changed(){
    if(this.disposed)return;
    this.revision++;
    if(!this.origin.dirty)this.origin={...this.origin,dirty:true};
    if(!this.blocked&&!this.operation&&this.state!=="checking")this.state="pending";
    this.schedule();
    this.ops.notify(false);
  }
  private run(action:()=>Promise<void>){
    this.operation=Promise.resolve().then(action).finally(()=>{
      this.operation=undefined;
      if(!this.disposed){this.schedule();this.ops.notify(false);}
    });
    return this.operation;
  }
  async poll(){
    // Idle metadata never advances the digest, authorizes a write or unblocks a conflict.
    if(this.disposed||this.polling||this.operation||!this.ops.changed||this.origin.dirty||
      this.state!=="linked"&&this.state!=="saved")return;
    this.polling=true;
    const origin=this.origin;
    try{
      const changed=await this.ops.changed(origin.key).catch(()=>true);
      if(changed&&this.origin===origin&&!this.blocked)await this.check();
    }finally{this.polling=false;}
  }
  check(retry=false){
    if(this.disposed||this.operation||!retry&&(this.state==="failed"||this.state==="backup"||this.state==="copy"))return this.operation;
    return this.run(async()=>{
      try{
        const data=await this.ops.probe(this.origin.key);
        if(!this.disposed)this.accept(data);
      }catch{if(!this.disposed)this.state="unavailable";}
    });
  }
  async flush(){
    clearTimeout(this.timer);
    if(this.operation)await this.operation;
    if(this.disposed||this.operation||this.blocked||!this.origin.dirty||this.state==="checking")return;
    await this.run(async()=>{
      if(this.disposed)return;
      const revision=this.revision;
      this.firstEdit=0;
      this.state="writing";this.ops.notify(false);
      try{
        const receipt=await this.ops.write(this.origin,this.controller.signal);
        if(this.disposed)return;
        if(validDigest(receipt)){
          const dirty=this.revision!==revision;
          if(receipt!==this.origin.hash)this.previous=true;
          this.origin={...this.origin,hash:receipt,dirty};
          this.state=dirty?"pending":"saved";
          this.ops.notify(true);
        }else this.state=receipt==="conflict"||receipt==="readonly"||receipt==="backup"||receipt==="copy"?receipt:"failed";
      }catch{if(!this.disposed)this.state="failed";}
    });
  }
}
