import {EditorSelection,EditorState,Prec,StateEffect,StateField} from "@codemirror/state";
import {Decoration,EditorView,WidgetType,dropCursor,keymap,placeholder,type DecorationSet} from "@codemirror/view";
import {syntaxTree} from "@codemirror/language";
import {defaultKeymap,indentWithTab} from "@codemirror/commands";
import {markdown,markdownLanguage,markdownKeymap} from "@codemirror/lang-markdown";
import {atomicEditorTheme,atomicMarkdownSyntax,highlightMarkdown,imageBlocks,inlinePreview,tables,wikiLinks} from "@atomic-editor/editor";
import type {BoundRef} from "../features/markdown-media.ts";
import type {CardMedia} from "../core/card.ts";
import type {Formula} from "../platform/formulas.ts";
import type {CardBlock} from "../features/card-content.ts";
export {mountPlainText} from "./plain-text.ts";

declare const __ATOMIC_CSS__:string;
type Range={start:number;end:number};
export type CardLinks={open?:(url:string)=>void;wiki?:(target:string)=>void;
  blob?:(id:string)=>Blob|undefined;download?:(media:CardMedia)=>void;
  insert?:(files:File[],at?:number)=>void};
type Options={
  label:string;hint:string;limit:number;
  embedded?:(text:string)=>BoundRef[];
  mathEnabled:()=>boolean;
  blocks:(text:string)=>CardBlock[];
  typeset:(text:string,display:boolean)=>Formula|null;
  mathRange:(text:string)=>Range;
  formulaGap:(display:boolean)=>number;
  copyButton:(text:string)=>HTMLButtonElement;
  links:CardLinks;
  resize:()=>void;
  change:(text:string|undefined,range:Range)=>void;
  paste:(data:DataTransfer)=>string;
};

function preview(f:Formula,display:boolean,formulaGap:Options["formulaGap"]){
  const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg");
  svg.setAttribute("viewBox",[0,f.top,f.width,f.height].join(" "));
  svg.setAttribute("aria-hidden","true");
  svg.style.width=f.width/1000+"em";
  const gap=formulaGap(display);
  svg.style.marginBlock=gap+"em";
  svg.style.verticalAlign=(-(f.top+f.height)/1000-gap)+"em";
  for(const shape of f.shapes){
    const el=document.createElementNS(ns,"d" in shape?"path":"text");
    const rotate=shape.rotation?" rotate("+shape.rotation.join(" ")+")":"";
    el.setAttribute("transform","translate("+shape.x+" "+shape.y+") scale("+shape.sx+" "+shape.sy+")"+rotate);
    if(shape.color)el.setAttribute("fill",shape.color);
    if("d" in shape){
      el.setAttribute("d",shape.d);
      if(shape.stroke){
        el.setAttribute("stroke",shape.color??"currentColor");el.setAttribute("stroke-width",String(shape.stroke));el.setAttribute("fill","none");
      }
    }else{
      el.setAttribute("font-size",String(shape.size));el.setAttribute("font-family","serif");el.textContent=shape.text;
    }
    if(shape.clip){
      const viewport=document.createElementNS(ns,"svg");
      for(const [i,key] of ["x","y","width","height"].entries())viewport.setAttribute(key,String(shape.clip[i]));
      viewport.setAttribute("viewBox",shape.clip.join(" "));viewport.setAttribute("overflow","hidden");
      viewport.append(el);svg.append(viewport);
    }else svg.append(el);
  }
  return svg;
}

// CM creates DOM only for the viewport. Share one Blob URL per live asset,
// releasing it when the last visible copy leaves the view.
const visibleFiles=new Map<string,{url:string;count:number}>();
class EmbeddedFile extends WidgetType{
  ref:BoundRef;links:CardLinks;
  constructor(ref:BoundRef,links:CardLinks){super();this.ref=ref;this.links=links;}
  eq(other:EmbeddedFile){
    const r=other.ref;
    return this.ref.media===r.media&&this.ref.from===r.from&&this.ref.width===r.width&&this.ref.height===r.height&&this.ref.embed===r.embed;
  }
  get estimatedHeight(){return this.ref.height??36;}
  toDOM(view:EditorView){
    const {media,embed,width}=this.ref,wrap=document.createElement("div");
    wrap.className="mg-document-file";
    if(this.ref.remote){
      const img=document.createElement("img");img.loading="lazy";img.referrerPolicy="no-referrer";
      img.src=this.ref.remote;if(width)img.width=width;
      wrap.append(img);return wrap;
    }
    if(embed&&media.width){
      const id=media.assetId;
      let shared=visibleFiles.get(id);
      if(!shared){
        const blob=this.links.blob?.(id);
        if(blob){shared={url:URL.createObjectURL(blob),count:0};visibleFiles.set(id,shared);}
      }
      if(shared){
        shared.count++;wrap.dataset.asset=id;
        const img=document.createElement("img");img.alt=media.name;img.loading="lazy";
        img.src=shared.url;img.width=Math.round(width??media.width);
        img.style.aspectRatio=media.width+"/"+media.height;
        img.addEventListener("mousedown",e=>{
          e.preventDefault();view.dispatch({selection:{anchor:this.ref.from+1},scrollIntoView:true});view.focus();
        });
        wrap.append(img);return wrap;
      }
    }
    const button=document.createElement("button");button.type="button";button.textContent="↓ "+media.name;
    button.addEventListener("mousedown",e=>e.preventDefault());
    button.addEventListener("click",()=>this.links.download?.(media));
    wrap.append(button);return wrap;
  }
  destroy(el:HTMLElement){
    const id=el.dataset.asset,shared=id&&visibleFiles.get(id);
    if(id&&shared){
      shared.count--;
      if(!shared.count){URL.revokeObjectURL(shared.url);visibleFiles.delete(id);}
    }
  }
}
function embeddedFiles(o:Options){
  function widgets(state:EditorState){
    const refs=o.embedded!(state.doc.toString());
    return Decoration.set(refs.map(ref=>Decoration.widget({widget:new EmbeddedFile(ref,o.links),side:1,block:true})
      .range(state.doc.lineAt(ref.from).to)),true);
  }
  return StateField.define<DecorationSet>({create:widgets,update:(set,tr)=>tr.docChanged?widgets(tr.state):set,
    provide:field=>EditorView.decorations.from(field)});
}

class CodeButton extends WidgetType{
  constructor(readonly text:string,readonly options:Options){super();}
  eq(other:CodeButton){return other.text===this.text;}
  toDOM(){return this.options.copyButton(this.text);}
}
class MathPreview extends WidgetType{
  constructor(readonly text:string,readonly display:boolean,readonly formula:Formula,readonly options:Options){super();}
  eq(other:MathPreview){return other.formula===this.formula&&other.display===this.display&&other.text===this.text;}
  toDOM(view:EditorView){
    const el=document.createElement("span");el.className="markdown-math";
    if(this.display)el.dataset.block="math";
    el.append(preview(this.formula,this.display,this.options.formulaGap));
    el.addEventListener("mousedown",e=>{
      e.preventDefault();
      const at=view.posAtDOM(el),r=this.options.mathRange(this.text);
      view.dispatch({selection:{anchor:at+r.start,head:at+r.end}});view.focus();
    });
    return el;
  }
}

const refresh=StateEffect.define<null>();
// Only the live view owns DOM widgets. The host provides its existing MathJax
// instance, source offsets, translated copy button and clipboard implementation.
function supplements(o:Options){
  function build(state:EditorState){
    const text=state.doc.toString(),ranges=[];
    // Skip the host's formula and copy-button projection for ordinary prose,
    // including documents with many inline code spans.
    const math=o.mathEnabled();
    if(!/^ {0,3}(?:\x60{3}|~{3})/m.test(text)&&!(math&&/[$\\]/.test(text)))return Decoration.none;
    const {from,to}=state.selection.main;
    for(const b of o.blocks(text)){
      if(b.kind==="code"){
        const line=state.doc.lineAt(b.start);
        ranges.push(Decoration.line({class:"mg-code-start"}).range(line.from));
        ranges.push(Decoration.widget({widget:new CodeButton(text.slice(b.bodyStart,b.bodyEnd),o),side:-1}).range(line.from));
      }
      for(const r of b.runs){
        if(!r.math||r.at===undefined||!math)continue;
        const at=r.at,end=at+r.text.length,display=b.kind==="math",formula=o.typeset(r.text,display);
        if(!formula){ranges.push(Decoration.mark({class:"math-error"}).range(at,end));continue;}
        const widget=new MathPreview(r.text,display,formula,o);
        if(from>at&&to<end){
          ranges.push(Decoration.widget({widget,side:-1}).range(at));
          ranges.push(Decoration.mark({class:"math-source"}).range(at,end));
        }else ranges.push(Decoration.replace({widget}).range(at,end));
      }
    }
    return Decoration.set(ranges,true);
  }
  return StateField.define<DecorationSet>({
    create:build,
    update(value,tr){
      if(tr.docChanged||tr.effects.some(e=>e.is(refresh))||tr.selection&&value.size&&tr.state.doc.length&&
        (valueHasMath(value,tr.startState.selection.main.from)||valueHasMath(value,tr.selection.main.from)))return build(tr.state);
      return value;
    },
    provide:field=>EditorView.decorations.from(field)
  });
}
function valueHasMath(value:DecorationSet,pos:number){
  let found=false;
  value.between(pos,pos,(_a,_b,d)=>{if(d.spec.widget instanceof MathPreview||d.spec.class==="math-source")found=true;});
  return found;
}

// Preserve the surrounding emphasis/link when splitting a formatted item.
// All other Enter presses go through Atomic's list and Markdown commands.
function splitFormatted(view:EditorView,options:Options){
  const {state}=view,{from,empty}=state.selection.main;
  if(!empty||view.composing)return false;
  let node=syntaxTree(state).resolveInner(from,-1);
  const marks:{open:string;close:string}[]=[];
  for(;node.parent;node=node.parent){
    if(node.name==="FencedCode"||node.name==="InlineCode")return false;
    if(!["StrongEmphasis","Emphasis","Strikethrough","Highlight","Link"].includes(node.name))continue;
    const left=node.firstChild,right=node.name==="Link"?node.getChildren("LinkMark")[1]:node.lastChild;
    if(!left||!right||from<=left.to||from>=right.from)continue;
    marks.push({open:state.sliceDoc(node.from,left.to),close:state.sliceDoc(right.from,node.to)});
  }
  if(!marks.length)return false;
  const line=state.doc.lineAt(from),b=options.blocks(line.text)[0];
  const prefix=b.kind==="list"||b.kind==="quote"?line.text.slice(0,b.bodyStart).replace(/\d+(?=[.)]\s)/,n=>String(Number(n)+1)):"";
  const insert=marks.map(m=>m.close).join("")+"\n"+prefix+marks.reverse().map(m=>m.open).join("");
  view.dispatch({...state.replaceSelection(insert),scrollIntoView:true,userEvent:"input.type"});
  return true;
}

export function mountMarkdown(parent:HTMLElement,text:string,range:Range,o:Options){
  let style=document.querySelector<HTMLStyleElement>("style#mg-atomic-styles");
  if(!style){
    style=document.createElement("style");style.id="mg-atomic-styles";document.head.append(style);
  }
  if(!style.textContent)style.textContent=__ATOMIC_CSS__;
  let syncing=false,measure=0,reveal=0;
  const links={onLinkClick:o.links.open};
  const view=new EditorView({parent,state:EditorState.create({
    doc:text,selection:{anchor:range.start,head:range.end},extensions:[
      EditorView.contentAttributes.of({class:"markdown-field","aria-label":o.label,"aria-multiline":"true",spellcheck:"false"}),
      EditorView.cspNonce.of(style.nonce),EditorView.lineWrapping,dropCursor(),placeholder(o.hint),
      // A line of dashes in existing cards is always a separator, even after prose.
      markdown({base:markdownLanguage,extensions:[highlightMarkdown,{remove:["SetextHeading"]}]}),
      Prec.highest(keymap.of([{key:"Enter",run:view=>splitFormatted(view,o)}])),
      atomicMarkdownSyntax,atomicEditorTheme,inlinePreview(links),o.embedded?embeddedFiles(o):imageBlocks(),tables(links),
      wikiLinks({onOpen:o.links.wiki,openOnClick:false}),
      supplements(o),keymap.of([...markdownKeymap,indentWithTab,...defaultKeymap]),
      EditorState.transactionFilter.of(tr=>tr.docChanged&&tr.newDoc.length>o.limit?[]:tr),
      EditorView.domEventHandlers({
        paste(e,v){
          if(!e.clipboardData||v.composing||e.clipboardData.files.length)return false;
          const value=o.paste(e.clipboardData);if(!value)return false;
          v.dispatch({...v.state.replaceSelection(value),scrollIntoView:true,userEvent:"input.paste"});return true;
        }
      }),
      EditorView.updateListener.of(update=>{
        // Line wrapping, widgets and late-loading images can change paper height.
        // Run layout after the CM measurement cycle to avoid nested updates.
        if(update.geometryChanged&&!measure)measure=requestAnimationFrame(()=>{measure=0;o.resize();});
        if(syncing||!update.docChanged&&!update.selectionSet)return;
        const {from:start,to:end}=update.state.selection.main;
        o.change(update.docChanged?update.state.doc.toString():undefined,{start,end});
      }),
    ]
  })});
  view.dispatch({effects:EditorView.scrollIntoView(range.end)});
  return {
    input:view.contentDOM,at:(x:number,y:number)=>view.posAtCoords({x,y})??undefined,
    height:()=>view.contentHeight/view.scaleY,scrollTop:()=>view.scrollDOM.scrollTop,
    selection(){const {from:start,to:end}=view.state.selection.main;return {start,end};},
    set(text:string,start:number,end:number,focus:boolean,updateMath=false){
      syncing=true;
      try{
        const doc=view.state.doc;
        view.dispatch({changes:text===doc.toString()?undefined:{from:0,to:doc.length,insert:text},
          selection:EditorSelection.single(start,end),scrollIntoView:focus,effects:updateMath?refresh.of(null):undefined});
        if(focus)view.focus();
      }finally{syncing=false;}
    },
    place(clip:number){
      if(clip)view.scrollDOM.scrollTop+=clip;
      view.requestMeasure();
      // Re-evaluate the caret after the paper resizes (IME or source switch).
      // Preserve user scrolling when no layout change was requested.
      if(!reveal)reveal=requestAnimationFrame(()=>{
        reveal=0;
        if(view.hasFocus&&!view.composing)
          view.dispatch({effects:EditorView.scrollIntoView(view.state.selection.main.head,{y:"nearest",yMargin:6})});
      });
    },
    destroy(){cancelAnimationFrame(reveal);cancelAnimationFrame(measure);view.destroy();}
  };
}
