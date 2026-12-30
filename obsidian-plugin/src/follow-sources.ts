import type {CachedMetadata,TFile} from "obsidian";

type Indexed={source:string;cache:CachedMetadata};
export type SourceBatch={
  indexed?:Indexed;
  read?:Promise<string>;
  current:()=>boolean;
};
type Group<T>={rows:Set<T>;revision:number;timer?:ReturnType<typeof setTimeout>;indexed?:Indexed};

// One debounce and one optional in-flight file read per source. Keep the
// cache and its exact Markdown together, then drop both after this batch.
export class FollowSources<T extends {file:TFile}>{
  private readonly groups=new Map<TFile,Group<T>>();
  private readonly refresh:(row:T,batch:SourceBatch)=>void;

  constructor(refresh:(row:T,batch:SourceBatch)=>void){this.refresh=refresh;}

  add(row:T){
    let group=this.groups.get(row.file);
    if(!group)this.groups.set(row.file,group={rows:new Set(),revision:0});
    group.rows.add(row);
  }

  rows(file:TFile){return this.groups.get(file)?.rows;}

  remove(row:T){
    const group=this.groups.get(row.file);
    if(!group||!group.rows.delete(row)||group.rows.size)return;
    clearTimeout(group.timer);
    this.groups.delete(row.file);
  }

  schedule(file:TFile,indexed?:Indexed){
    const group=this.groups.get(file);
    if(!group)return;
    if(!indexed&&group.timer!==undefined)return;
    const revision=++group.revision;
    if(indexed)group.indexed=indexed;
    clearTimeout(group.timer);
    group.timer=setTimeout(()=>{
      const batch:SourceBatch={
        indexed:group.indexed,
        current:()=>this.groups.get(file)===group&&group.revision===revision,
      };
      group.indexed=undefined;
      group.timer=undefined;
      for(const row of group.rows)this.refresh(row,batch);
    },200);
  }

  clear(){
    for(const group of this.groups.values())clearTimeout(group.timer);
    this.groups.clear();
  }
}
