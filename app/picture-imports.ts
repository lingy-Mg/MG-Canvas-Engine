import {MAX_IMAGE_BYTES} from "../features/image-assets.ts";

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
