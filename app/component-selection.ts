import {isComponent} from "../features/components.ts";
import type {EditorSession} from "../session/editor.ts";

/** The canvas inspector and the deferred component workbench must agree on
 * ownership before either mounts a property form. A locked selection stays
 * with the canvas inspector so that it can still be unlocked. */
export function componentSelection(editor:EditorSession):readonly string[]|undefined{
  const {selectedIds:selection,doc}=editor;
  if(!selection.length||selection.length>1000||editor.selectionLocked)return;
  if(selection.length===1)
    return isComponent(doc.objects[selection[0]])&&!editor.isHidden(selection[0])?selection:undefined;
  const controls=selection.filter(id=>isComponent(doc.objects[id]));
  if(!controls.length||controls.length>100)return;
  if(controls.length===selection.length)return controls;
  // Include labels and lines in the same group, but leave unrelated mixed
  // selections on the common inspector.
  const groups=new Set(controls.map(id=>editor.groupAt(id)).filter(Boolean));
  if(selection.every(id=>isComponent(doc.objects[id])||groups.has(editor.groupAt(id))))return controls;
}

export type ComponentInspector={
  root:HTMLElement;
  visible:()=>boolean;
  open:(focusTitle?:boolean)=>void;
  close:()=>void;
  reset:()=>void;
};
