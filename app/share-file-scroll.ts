import {isId} from "../core/document.ts";
import type {BoardDocument,Id} from "../core/document.ts";
import type {ShareStream} from "../platform/share-stream.ts";
import type {FilePosition,FilePreviews} from "./file-previews.ts";

type Channel=Pick<ShareStream,"send">;
type Files=Pick<FilePreviews,"onScroll"|"snapshot"|"receive">;
type Message=Record<string,unknown>;

/** Reliable, room-only state. The host orders simultaneous scrolls, including the sender's echo. */
export class ShareFileScroll{
  private peers=new Map<number,Channel>();
  private pending=new Map<Id,FilePosition>();
  private sent=new Map<Id,number>();
  private ticket=0;
  private timer?:ReturnType<typeof setTimeout>;
  private files:Files;
  constructor(files:Files,signal:AbortSignal){
    this.files=files;
    files.onScroll=value=>{
      if(!this.peers.size)return;
      this.pending.set(value.id,value);
      this.timer??=setTimeout(()=>this.flush(),32);
    };
    signal.addEventListener("abort",()=>{
      clearTimeout(this.timer);files.onScroll=undefined;
      this.pending.clear();this.sent.clear();this.peers.clear();
    },{once:true});
  }
  enable(peer:number,stream:Channel,doc:BoardDocument){
    if(this.peers.has(peer))return;
    this.peers.set(peer,stream);
    if(peer){
      // Reconcile the welcome snapshot after transfer, even if every file is now at the top.
      stream.send({kind:"fileScroll",initial:this.files.snapshot(doc)});
    }
  }
  leave(peer:number){this.peers.delete(peer);}
  enabled(peer:number){return this.peers.has(peer);}
  private flush(){
    this.timer=undefined;
    for(const value of this.pending.values()){
      const host=this.peers.get(0);
      if(host){
        const ticket=++this.ticket;
        this.sent.set(value.id,ticket);
        host.send({kind:"fileScroll",value,ticket},value.id);
      }else this.publish(value);
    }
    this.pending.clear();
  }
  private publish(value:FilePosition,author?:number,ticket?:number){
    for(const [peer,stream] of this.peers){
      stream.send({kind:"fileScroll",value,echo:peer===author?ticket:undefined},value.id);
    }
  }
  receive(peer:number,doc:BoardDocument,message:Message){
    if(!this.peers.has(peer))return;
    if(peer===0&&Array.isArray(message.initial)){
      const remaining=new Map(this.files.snapshot(doc).map(item=>[item.id,item]));
      for(const item of message.initial){
        if(item&&isId(item.id)&&!this.pending.has(item.id)&&!this.sent.has(item.id)&&this.files.receive(doc,item))
          remaining.delete(item.id);
      }
      for(const item of remaining.values()){
        if(!this.pending.has(item.id)&&!this.sent.has(item.id))this.files.receive(doc,{...item,position:0});
      }
      return;
    }
    const point=message.value as FilePosition|undefined;
    if(!point||!isId(point.id)||!isId(point.assetId))return;
    const {id,assetId,position}=point,value={id,assetId,position};
    if(peer===0){
      // A slow acknowledgement must not rewind a newer local gesture.
      if(this.pending.has(id)||message.echo!==undefined&&message.echo!==this.sent.get(id))return;
      if(message.echo!==undefined)this.sent.delete(id);
      this.files.receive(doc,value);
    }else{
      const ticket=message.ticket;
      if(typeof ticket!=="number"||!Number.isSafeInteger(ticket)||ticket<=0||!this.files.receive(doc,value))return;
      this.pending.delete(id);
      this.publish(value,peer,ticket);
    }
  }
}
