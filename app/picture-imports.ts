import {AssetCapacityError,MAX_IMAGE_BYTES,type AssetVault} from "../features/image-assets.ts";

type ConfirmLarge=(reason:AssetCapacityError["reason"],signal:AbortSignal)=>Promise<boolean>;

/** One decision covers file size, decoded dimensions and combined storage.
 * Retry only operations that have not committed anything. Never retry after a board switch. */
export class LargeAssetImports{
  private readonly vault:AssetVault;
  private readonly ask:ConfirmLarge;
  private controller=new AbortController();
  private pending?:Promise<boolean>;
  constructor(vault:AssetVault,ask:ConfirmLarge){this.vault=vault;this.ask=ask;}
  cancel(){
    this.controller.abort();
    this.controller=new AbortController();
    this.pending=undefined;
  }
  async run<T>(current:()=>boolean,attempt:()=>T|Promise<T>,warning?:AssetCapacityError["reason"]):Promise<T|undefined>{
    const {signal}=this.controller;
    if(signal.aborted||!current())return;
    if(this.vault.largeAssets)return attempt();
    if(!warning){
      try{return await attempt();}
      catch(error){
        if(!(error instanceof AssetCapacityError))throw error;
        warning=error.reason;
      }
    }
    if(signal.aborted||!current())return;
    if(!this.vault.largeAssets){
      const accepted=await (this.pending??=this.ask(warning,signal).then(ok=>{
        if(ok&&!signal.aborted)this.vault.allowLargeAssets();
        return ok;
      }).finally(()=>{if(!signal.aborted)this.pending=undefined;}));
      if(!accepted||signal.aborted||!current())return;
    }
    return attempt();
  }
}

const MAX_INPUTS=4;
const MAX_INPUT_BYTES=2*MAX_IMAGE_BYTES;
type Input={bytes:number;read:(signal:AbortSignal)=>Promise<void>};
type Active={input:Input;controller:AbortController};

/** Read one file at a time. Waiting inputs keep their File handles and original order. */
export class PictureImports{
  private waiting:Input[]=[];
  private active?:Active;
  private readonly held:()=>boolean;
  private readonly settled:()=>void;
  constructor(held:()=>boolean,settled:()=>void){this.held=held;this.settled=settled;}

  private get current(){
    return this.active&&!this.active.controller.signal.aborted?this.active:undefined;
  }
  get busy():boolean{return Boolean(this.current||this.waiting.length);}

  enqueue(bytes:number,read:Input["read"],limit=MAX_INPUT_BYTES):boolean{
    const active=this.current;
    if(this.waiting.length+Number(Boolean(active))>=MAX_INPUTS)return false;
    const reserved=this.waiting.reduce((total,input)=>total+input.bytes,active?.input.bytes??0);
    if(reserved+bytes>limit)return false;
    this.waiting.push({bytes,read});
    this.resume();
    return true;
  }
  cancel(){
    this.waiting=[];
    this.active?.controller.abort();
  }
  resume(){
    if(this.active||this.held())return;
    const input=this.waiting.shift();if(!input)return;
    const active={input,controller:new AbortController()};
    this.active=active;
    void this.run(active);
  }
  private async run({input,controller}:Active){
    try{await input.read(controller.signal);}
    finally{
      this.active=undefined;
      this.resume();
      this.settled();
    }
  }
}
