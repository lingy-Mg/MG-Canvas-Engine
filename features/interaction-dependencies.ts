import type {Id} from "../core/document.ts";
import type {Field,Interaction,Reference} from "../core/interactions.ts";
import {controlField,gateValue,readField} from "./interaction-values.ts";
import {boardSchedule} from "./task-view.ts";
import type {Lookup} from "./interaction-values.ts";

export const referenceKey=(r:Reference)=>JSON.stringify([r.id,r.topicId,r.row,r.col]);
type Source=Field|"gate"|"window";
type Bucket<T>={ref:Reference;field:Source;readers:Set<T>};

function value(get:Lookup,r:Reference,field:Source){
  if(field==="window")return get(r.id);
  if(field==="gate")return gateValue(get,r);
  return readField(get,r,field);
}

/** A field is compared once even if thousands of readers share it. Only an
 * explicit Gantt range depends on the full tree, including its structure. */
export class Dependencies<T>{
  private sources=new Map<Id,Map<string,Bucket<T>>>();
  readonly boardSchedules=new Set<T>();
  windowsFor(id:Id){return this.sources.get(id)?.get("window")?.readers;}
  private grids?:Map<Id,Map<number,Map<number,Bucket<T>[]>>>;
  has(id:Id){return this.sources.has(id)||!!this.grids?.has(id);}
  get size(){return this.sources.size+(this.grids?.size??0)+this.boardSchedules.size;}
  track(reader:T,ref:Reference|undefined,field:Source,remove=false){
    if(!ref||ref.lost)return;
    if(ref.row!==undefined&&field!=="window"){
      const {id,row,col}=ref;
      let grid=this.grids?.get(id),line=grid?.get(row),cell=line?.get(col!);
      let bucket=cell?.find(b=>b.field===field);
      if(remove){
        if(!bucket?.readers.delete(reader)||bucket.readers.size)return;
        cell!.splice(cell!.indexOf(bucket),1);
        if(!cell!.length)line!.delete(col!);
        if(!line!.size)grid!.delete(row);
        if(!grid!.size)this.grids!.delete(id);
        if(!this.grids!.size)this.grids=undefined;
        return;
      }
      if(!grid)(this.grids??=new Map()).set(id,grid=new Map());
      if(!line)grid.set(row,line=new Map());
      if(!cell)line.set(col!,cell=[]);
      if(!bucket)cell.push(bucket={ref,field,readers:new Set()});
      bucket.readers.add(reader);
      return;
    }
    const key=field==="window"?"window":referenceKey(ref)+"/"+field;
    let rows=this.sources.get(ref.id);
    if(remove){
      const bucket=rows?.get(key);
      if(bucket?.readers.delete(reader)&&!bucket.readers.size)rows!.delete(key);
      if(!rows?.size)this.sources.delete(ref.id);
      return;
    }
    if(!rows)this.sources.set(ref.id,rows=new Map());
    let bucket=rows.get(key);
    if(!bucket)rows.set(key,bucket={ref,field,readers:new Set()});
    bucket.readers.add(reader);
  }
  changes(id:Id,base:Lookup,get:Lookup,visit:(reader:T)=>void){
    const rows=this.sources.get(id),grid=this.grids?.get(id);
    if(!rows&&!grid)return;
    const before=base(id),after=get(id);
    if(before===after)return;
    if(grid)visitCells(grid);
    if(!rows)return;
    const maps=before?.kind==="mindmap"&&after?.kind==="mindmap";
    for(const {ref,field,readers} of rows.values()){
      const topic=ref.topicId;
      if(maps&&topic&&field!=="window"&&(before.topics===after.topics||
        before.topics[topic]===after.topics[topic]&&!before.topics[topic]?.childIds.length))continue;
      if(value(base,ref,field)!==value(get,ref,field))for(const reader of readers)visit(reader);
    }

    function visitCells(grid:Map<number,Map<number,Bucket<T>[]>>){
      const a=before?.kind==="table"?before:undefined,b=after?.kind==="table"?after:undefined;
      const stable=a&&b&&a.style===b.style&&a.bindingKeys?.cols===b.bindingKeys?.cols;
      if(!stable||a.cells!==b.cells||a.bindingKeys?.rows!==b.bindingKeys?.rows){
        for(const [r,cols] of grid){
          const left=stable?a.cells[a.bindingKeys?.rows.indexOf(r)??r]:undefined;
          const right=stable?b.cells[b.bindingKeys?.rows.indexOf(r)??r]:undefined;
          if(stable&&left===right)continue;
          for(const [col,buckets] of cols){
            if(stable&&left&&right){
              const c=a.bindingKeys?.cols.indexOf(col)??col;
              if(left[c]===right[c])continue;
            }
            for(const {ref,field,readers} of buckets)
              if(value(base,ref,field)!==value(get,ref,field))for(const reader of readers)visit(reader);
          }
        }
      }
    }
  }
  display(reader:T,c:Interaction,remove=false){
    const f=controlField(c),ref=c.target;
    if(c.kind==="gantt"){
      if(boardSchedule(c)){
        if(remove)this.boardSchedules.delete(reader);else this.boardSchedules.add(reader);
      }
      this.track(reader,ref,"window",remove);
      for(const r of Object.values(c.aliases??{}))this.track(reader,r,"window",remove);
    }else if(c.kind!=="hotspot"){
      this.track(reader,ref,f,remove);
      if(c.kind==="dates")this.track(reader,ref,"endDate",remove);
      if(f==="completed"&&["checkbox","task","switch"].includes(c.kind))this.track(reader,ref,"count",remove);
      if(c.kind==="display"&&c.settings?.format){
        for(const [,name,key] of c.settings.format.matchAll(/\{(\w+)\.(\w+)\}/g))
          this.track(reader,name==="target"?ref:c.aliases?.[name],key as Field,remove);
      }
    }
    if(c.settings?.accent){
      if(c.aliases?.gate)this.track(reader,c.aliases.gate,"gate",remove);
      else if(c.kind==="hotspot")this.track(reader,ref,f,remove);
    }
  }
}
