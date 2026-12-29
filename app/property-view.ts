import type {EditorSession} from "../session/editor.ts";
import type {TextFamily} from "../core/text-style.ts";

export type PropertyWidget=
  | {kind:"actions";actions:readonly {label:string;disabled?:boolean;destructive?:boolean;run:()=>void}[]}
  | {kind:"number";name:string;caption:string;value?:number;min?:number;max?:number;increment?:number;symbol?:string}
  | {kind:"faces"}
  | {kind:"radio";name:string;caption:string;values:readonly (readonly [string,string])[];initial:string;change:(el:HTMLInputElement)=>void}
  | {kind:"color";name:string;caption:string;placeholder?:string;allowTransparent?:boolean}
  | {kind:"paint-presets";paint:"fill"|"stroke"|"text";caption:string;prefix:string;colors:readonly (readonly [string,string])[]}
  | {kind:"font";initial:TextFamily}
  | {kind:"switch";name:string;caption:string}
  | {kind:"input";name:string;label:string;caption?:string;placeholder?:string;className?:string;inputMode?:"numeric";type?:"range"|"date"|"month";min?:number|string;max?:number|string}
  | {kind:"select";name:string;caption:string;values:readonly (readonly [string,string])[]}
  | {kind:"textarea";name:string;caption:string;maxLength?:number}
  | {kind:"mind-adjustment";name:string;caption:string;slider:string;min:number;max:number;percent:boolean}
  | {kind:"topic-measure";name:string;caption:string;min:number;max:number;presets:readonly number[];sample:"columns"|"width"|"stroke"}
  | {kind:"mind-choice";name:string;caption:string;values:Record<string,string>}
  | {kind:"mind-glyph";layout:string}
  | {kind:"action";label:string;glyph?:string;disabled?:boolean;className?:string;title?:string;run?:()=>void};

export type PropertyOutlet={widget:(form:HTMLElement,parent:HTMLElement,spec:PropertyWidget)=>HTMLElement;release:(form:HTMLElement)=>void};
const editors=new WeakMap<EditorSession,PropertyOutlet>(),forms=new WeakMap<HTMLElement,PropertyOutlet>();
export function bindPropertyEditor(editor:EditorSession,outlet:PropertyOutlet){editors.set(editor,outlet);}
export function bindPropertyForm(editor:EditorSession,form:HTMLElement){
  const outlet=editors.get(editor);
  if(!outlet)return ()=>{};
  forms.set(form,outlet);
  return ()=>{forms.delete(form);outlet.release(form);};
}
export function propertyWidget(parent:HTMLElement,spec:PropertyWidget,form:HTMLElement|null=parent.closest("form")){
  const outlet=form&&forms.get(form);
  if(!form||!outlet)throw new Error("Property controls require the current editor's property form.");
  return outlet.widget(form,parent,spec);
}
