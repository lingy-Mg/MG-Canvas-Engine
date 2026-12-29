import type {BoardDocument,BoardObject,MindMap} from "../core/document.ts";
import type {ChangeSet} from "../core/history.ts";
import type {ChangeOrigin} from "../session/editor.ts";
import type {SoundCue,SoundPlayer} from "./sound-effects.ts";

function topicChange(before:MindMap,after:MindMap):SoundCue{
  if(before.topics===after.topics)return before.origin!==after.origin?"move":"adjust";
  const ids=Object.keys(after.topics),count=Object.keys(before.topics).length;
  if(ids.length<count)return "remove";
  if(ids.length>count)return "child";
  for(const id of ids){
    const a=before.topics[id],b=after.topics[id];
    if(!a||a===b)continue;
    if(a.collapsed!==b.collapsed)return b.collapsed?"fold":"unfold";
    if(!!a.completed!==!!b.completed)return b.completed?"complete":"cancel";
    if(a.text!==b.text||a.note!==b.note)return "finish";
    if(a.childIds.length!==b.childIds.length||a.childIds.some((key,i)=>key!==b.childIds[i]))return "move";
  }
  return "adjust";
}

function objectChange(a:BoardObject,b:BoardObject):SoundCue{
  if(a.kind==="mindmap"&&b.kind==="mindmap")return topicChange(a,b);
  if("label" in a&&"label" in b&&a.label!==b.label)return "finish";
  if(a.kind==="calendar"&&b.kind==="calendar"&&a.entries!==b.entries)return "finish";
  if(a.kind==="table"&&b.kind==="table"){
    const delta=b.cells.length-a.cells.length||b.cells[0].length-a.cells[0].length;
    if(delta)return delta>0?"place":"remove";
  }
  if(a.kind==="gantt"&&b.kind==="gantt"){
    if(b.tasks.length!==a.tasks.length)return b.tasks.length>a.tasks.length?"place":"remove";
    if(a.title!==b.title||a.tasks!==b.tasks)return "finish";
  }
  if(a.kind==="path"&&b.kind==="path"&&b.vertices.length!==a.vertices.length)
    return b.vertices.length>a.vertices.length?"place":"remove";
  return geometryChange(a,b);
}

function geometryChange(a:BoardObject,b:BoardObject):SoundCue{
  if("width" in a&&"width" in b&&(a.width!==b.width||a.height!==b.height||a.rotation!==b.rotation))return "resize";
  if("at" in a&&"at" in b&&(a.at.x!==b.at.x||a.at.y!==b.at.y))return "move";
  return "adjust";
}

/** A completed transaction makes one sound, regardless of selection size.
 * Never infer intent from localized history labels or from individual key presses. */
export function changeSound(before:BoardDocument,after:BoardDocument,change:ChangeSet,origin?:ChangeOrigin):SoundCue|undefined{
  if(origin==="undo"||origin==="redo")return origin;
  if(origin)return; // Collaboration, tool batches and live property samples.
  if(change.removed.length)return "remove";
  if(change.added.length){
    // Pasting or duplicating only strokes has no ordinary object to place.
    for(const id of change.added){
      const item=after.objects[id];
      if(item.kind!=="ink")return item.kind==="connector"?"connect":"place";
    }
    return;
  }
  if(change.locksChanged)return (after.layerLocks?.ids.length??0)>(before.layerLocks?.ids.length??0)?"lock":"unlock";
  if(change.groupsChanged)return Object.keys(after.flowGroups?.members??{}).length>Object.keys(before.flowGroups?.members??{}).length?"group":"ungroup";
  const id=change.updated[0];
  if(id)return objectChange(before.objects[id],after.objects[id]);
  if(change.orderChanged)return "move";
}

// A single action can both commit and open an editor (Tab, quick-add, paste).
// Prefer the most specific feedback before the browser handles the next input.
function priority(cue:SoundCue){
  switch(cue){
    case "child":case "sibling":case "undo":case "redo":case "remove":return 4;
    case "place":case "connect":case "complete":return 3;
    case "finish":case "cancel":return 2;
    case "edit":return 0;
    default:return 1;
  }
}
export function editorSounds(player:Pick<SoundPlayer,"enabled"|"play">,ready:()=>boolean){
  let pending:SoundCue|undefined;
  const enabled=()=>player.enabled&&ready();
  function cue(next:SoundCue){
    if(!enabled())return;
    if(!pending)queueMicrotask(()=>{
      if(pending&&enabled())player.play(pending);
      pending=undefined;
    });
    if(!pending||priority(next)>=priority(pending))pending=next;
  }
  function changed(before:BoardDocument,after:BoardDocument,change:ChangeSet,origin?:ChangeOrigin){
    if(!enabled())return;
    const next=changeSound(before,after,change,origin);
    if(next)cue(next);
  }
  return {cue,changed};
}

// Property fields publish intermediate samples. Only signal the boundaries
// of a field edit, never the individual input/IME events.
export function bindFieldSounds(signal:AbortSignal,cue:(event:SoundCue)=>void){
  const panels=".object-properties,#text-format-bar,#format-options,#component-properties,.mc-widget,.mi-panel,"+
    "#calendar-editor,#gantt-cell-editor,.gantt-task,#mind-timeline-dialog,#task-connections";
  const editable=(field:EventTarget|null)=>field instanceof HTMLElement&&
    field.matches("textarea:read-write,input:read-write:not([type=search]),[contenteditable=true]")&&field.closest(panels);
  document.addEventListener("focusin",e=>{if(editable(e.target))cue("edit");},{signal});
  document.addEventListener("focusout",e=>{
    if(editable(e.target)&&document.hasFocus())cue("finish");
  },{signal});
}
