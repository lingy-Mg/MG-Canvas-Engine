import type {BoardDocument} from "../core/document.ts";
import type {ChangeSet} from "../core/history.ts";

/** Only membership and paint order are cached. Geometry, links and task
 * values are always read from the live document by the overlay. */
export class TaskOverlayIndex{
  private doc?:BoardDocument;
  private entries={charts:[] as string[],linked:[] as string[],hasCalendar:false};

  changed(before:BoardDocument,after:BoardDocument,change?:ChangeSet){
    if(this.doc!==before)return;
    this.doc=undefined;
    if(!change||change.orderChanged||change.added.length||change.removed.length)return;
    for(const id of change.updated){
      const old=before.objects[id],next=after.objects[id];
      if(!old||!next||old.kind!==next.kind||!!old.taskLinks!==!!next.taskLinks)return;
    }
    this.doc=after;
  }

  read(doc:BoardDocument){
    if(this.doc!==doc){
      const charts:string[]=[],linked:string[]=[];
      let hasCalendar=false;
      for(const id of doc.order){
        const item=doc.objects[id];
        if(item.kind==="calendar")hasCalendar=true;
        if(item.kind==="calendar"||item.kind==="gantt")charts.push(id);
        if(item.taskLinks)linked.push(id);
      }
      this.entries={charts,linked,hasCalendar};
      this.doc=doc;
    }
    return this.entries;
  }
}
