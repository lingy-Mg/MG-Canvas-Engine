import {EditorState,StateField,type Text} from "@codemirror/state";
import {Decoration,EditorView,WidgetType,keymap,type DecorationSet} from "@codemirror/view";
import {history,historyKeymap,redo,standardKeymap} from "@codemirror/commands";

// Minified lines need their own height estimate. Averaging a megabyte-long
// line with adjacent short lines can leave the caret off screen on Ctrl+End.
// A zero-width inline widget gives CodeMirror a measurement point without
// inserting characters into the source, selections, clipboard or undo history.
const longLine=20000;
class LineAnchor extends WidgetType{
  get estimatedHeight(){return 16;}
  toDOM(){return document.createElement("span");}
}
const anchor=Decoration.widget({widget:new LineAnchor(),side:-1});
function anchors(doc:Text,from:number,to:number){
  const marks=[];
  // Skip short lines in bulk, including on a large paste.
  for(let pos=from+longLine;pos<=to;){
    const line=doc.lineAt(pos);
    if(line.length>=longLine)marks.push(anchor.range(line.from));
    pos=line.to+1+longLine;
  }
  return marks;
}
const lineAnchors=StateField.define<DecorationSet>({
  create:state=>Decoration.set(anchors(state.doc,0,state.doc.length)),
  update(value,tr){
    if(!tr.docChanged)return value;
    const doc=tr.newDoc;
    let next=value.map(tr.changes);
    tr.changes.iterChangedRanges((_a,_b,start,end)=>{
      const from=doc.lineAt(start).from,to=doc.lineAt(end).to;
      if(to-from<longLine&&!next.size)return;
      next=next.update({filterFrom:from,filterTo:to,filter:pos=>pos<from||pos>to,add:anchors(doc,from,to)});
    });
    return next;
  },
  provide:field=>EditorView.decorations.from(field),
});

// Reuse the deferred editor bundle without a parser, highlighting or a preview.
export function mountPlainText(parent:HTMLElement,text:string,label:string){
  const state=EditorState.create({doc:text,extensions:[
    EditorView.cspNonce.of(document.querySelector<HTMLStyleElement>("#mg-atomic-styles")?.nonce??""),
    EditorView.contentAttributes.of({"aria-label":label,"aria-multiline":"true",spellcheck:"false",
      autocorrect:"off",autocapitalize:"off",autocomplete:"off"}),
    EditorView.lineWrapping,lineAnchors,history(),
    keymap.of([...historyKeymap,{win:"Ctrl-Shift-z",run:redo,preventDefault:true},...standardKeymap]),
  ]});
  const view=new EditorView({parent,state});
  return {
    focus:()=>view.focus(),
    changed:()=>!view.state.doc.eq(state.doc),
    value:()=>view.state.doc.toString(),
    destroy:()=>view.destroy(),
  };
}
