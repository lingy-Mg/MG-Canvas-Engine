import {objectEditingView} from "./object-editing-view.ts";
import type {ObjectEditingView} from "./object-editing-view.ts";
import {formatMarkdown} from "../features/markdown-format.ts";
import type {MarkdownAction} from "../features/markdown-format.ts";
import {MAX_CARD_TEXT} from "../core/card.ts";
import type {CardObject} from "../core/document.ts";
import {boxBounds,worldToScreen} from "../core/geometry.ts";
import type {Camera} from "../core/geometry.ts";
import {cardInk,cardLineHeight,cardOffsetAt,cardPadding,cardPlaceholderInk,fittedCard,isPlainSticky,stickyRowTop,withCardPaper} from "../features/card-content.ts";
import {boundedTextEdit,normalizeBreaks} from "../features/text-layout.ts";
import {editKey} from "../features/plain-text.ts";
import {MarkdownField} from "./markdown-field.ts";
import type {SourceRange} from "./markdown-field.ts";
import type {CopyCode} from "./code-copy-button.ts";
import {fontChoice} from "../platform/text-metrics.ts";
import {labelSurface} from "../platform/theme.ts";
import type {WorkspaceTheme} from "../platform/theme.ts";
import type {DrawingPalette} from "../renderers/drawing-palette.ts";
import type {FormatCapability,FormatChange,FormatGesture,ScreenArea} from "./text-format-bar.ts";

export const cardCapabilities:readonly FormatCapability[]=["background","ink","family","size","bold","italic","strike","underline","align","list","link"];
export const stickyCapabilities:readonly FormatCapability[]=["size","background","bold","align"];
/** Move the view just enough to show the paper. For oversized cards keep the part already in view. */
export function cardEditPan(item:CardObject,camera:Camera,area:ScreenArea){
  if(area.right<=area.left||area.bottom<=area.top)return;
  const bounds=boxBounds(fittedCard(item)),a=worldToScreen(bounds.min,camera),b=worldToScreen(bounds.max,camera);
  const shift=(start:number,end:number,low:number,high:number)=>{
    const margin=Math.max(0,Math.min(6,(high-low-(end-start))/2));
    const near=low+margin-start,far=high-margin-end;
    return Math.max(Math.min(near,far),Math.min(0,Math.max(near,far)));
  };
  const x=shift(a.x,b.x,area.left,area.right),y=shift(a.y,b.y,area.top,area.bottom);
  if(Math.abs(x)>.01||Math.abs(y)>.01)return {x,y};
}
export function styledCard(item:CardObject,change:FormatChange):CardObject{
  const {colorMode,background,list:_list,link:_link,...face}=change;
  const paper=background===undefined?item:withCardPaper(item,background);
  if(item.content.kind==="sticky"&&!isPlainSticky(paper))delete face.color;
  if(!colorMode&&!Object.keys(face).length)return paper;
  const content={...item.content,...face};
  if(colorMode==="auto")delete content.color;
  return {...paper,content};
}
type Snapshot={item:CardObject;start:number;end:number};
// A source selection is a UTF-16 offset, not a line of the formatted document.
// Use the browser's own wrapping on mode switches, including tabs and soft wraps.
function sourceCaretTop(field:HTMLTextAreaElement,at:number,padding:number){
  const mirror=document.createElement("div"),marker=document.createElement("span");
  mirror.style.cssText="position:absolute;visibility:hidden;white-space:pre-wrap;overflow-wrap:anywhere;inset:0 auto auto 0";
  mirror.style.width=Math.max(1,field.clientWidth-2*padding)+"px";
  marker.style.cssText="display:inline-block;vertical-align:top";
  const end=field.value.indexOf("\n",at);
  mirror.append(field.value.slice(0,at),marker,field.value.slice(at,end<0?undefined:end));
  field.parentElement!.append(mirror);
  const top=marker.offsetTop;
  mirror.remove();
  return padding+top;
}
/** Rich clipboard producers normally supply text/plain. Read HTML-only selections as inert text. */
function clipboardText(data:DataTransfer){
  const plain=data.getData("text/plain");
  if(plain||!data.types.includes("text/html"))return normalizeBreaks(plain);
  const html=data.getData("text/html");
  const template=document.createElement("template");template.innerHTML=html;
  const lines:string[]=[];let row="";
  const visit=(node:Node,pre=false)=>{
    if(node.nodeType===Node.TEXT_NODE){
      const text=node.textContent??"",value=pre?text:text.replace(/[\t\n\r\f ]+/g," ");
      row+=!pre&&(!row||row.endsWith(" "))?value.replace(/^ /,""):value;return;
    }
    if(!(node instanceof HTMLElement)||node.hidden||node.style.display==="none"||node.style.visibility==="hidden"||["SCRIPT","STYLE","TEMPLATE"].includes(node.tagName))return;
    if(node.tagName==="BR"){lines.push(row);row="";return;}
    const block=/^(DIV|P|LI|H[1-6]|BLOCKQUOTE|PRE|TR)$/.test(node.tagName);
    if(block&&row){lines.push(row);row="";}
    const before=lines.length;
    node.childNodes.forEach(child=>visit(child,pre||node.tagName==="PRE"));
    if(block&&(row||lines.length===before)){lines.push(row);row="";}
  };
  template.content.childNodes.forEach(child=>visit(child));if(row)lines.push(row);
  return normalizeBreaks(lines.join("\n"));
}
export class CardEditor{
  readonly frame:HTMLElement;
  private plain:HTMLTextAreaElement;
  private rich:MarkdownField;
  private sheet:HTMLElement;
  private view:ReturnType<ObjectEditingView["card"]>;
  private sourceMode=false;
  private pendingFormulaRefresh=false;
  private revealField=true;
  private clippedTop=0;
  private fieldSize?:{width:number;height:number};
  private past:Snapshot[]=[];private future:Snapshot[]=[];
  private last:Snapshot;
  private gesture?:FormatGesture;
  composing=false;private endedAt=-Infinity;
  item:CardObject;
  private changed:()=>void;
  private commit:(outside:boolean)=>void;
  private rememberSelection=()=>{
    if(!this.formatted||this.composing||!this.frame.isConnected)return;
    const pos=this.rich.selection();
    if(pos&&(pos.start!==this.last.start||pos.end!==this.last.end)){this.last={item:this.item,...pos};this.changed();}
  };
  constructor(mount:HTMLElement,item:CardObject,changed:()=>void,commit:(outside:boolean)=>void,copy:CopyCode,at=0){
    this.item=item;this.last={item,start:at,end:at};this.changed=changed;this.commit=commit;
    const host=objectEditingView(mount);
    this.view=host.card({kind:item.content.kind,changeMode:()=>{
      if(this.composing)return;
      const pos=this.selection();this.sourceMode=!this.sourceMode;this.render(pos.start,pos.end);this.changed();
    }});
    const {frame,plain}=this.view;
    this.frame=frame;this.plain=plain;this.sheet=this.view.sheet;this.rich=new MarkdownField(this.view.rich,this.view.codeCopies,copy);
    plain.style.lineHeight=String(cardLineHeight);
    frame.addEventListener("pointerdown",event=>{
      if(event.button!==0||event.target!==frame&&(event.target!==this.sheet||event.offsetX>=this.sheet.clientWidth))return;
      // Padding belongs to the paper. Keep the real selection inside the editable field.
      event.preventDefault();
      if(this.composing)return;
      const paper={...this.item,width:this.fieldSize?.width??this.item.width};
      const scroll=this.formatted?this.sheet.scrollTop:plain.scrollTop;
      const offset=this.sourceMode?plain.value.length:cardOffsetAt(paper,{x:event.offsetX,y:event.offsetY+scroll})??0;
      this.input.focus({preventScroll:true});
      if(this.formatted)this.rich.setRange(offset);
      else plain.setSelectionRange(offset,offset);
      this.revealField=true;this.changed();
    });
    for(const field of [plain,this.rich.root]){
      field.addEventListener("beforeinput",event=>{
        const e=event as InputEvent;
        if(this.composing||e.isComposing)return;
        if(e.inputType==="historyUndo"||e.inputType==="historyRedo"){
          e.preventDefault();this.history(e.inputType==="historyRedo");return;
        }
        // A collapsed caret move need not fire "select" before the next edit.
        this.last={item:this.item,...this.selection()};
      });
      field.addEventListener("compositionstart",()=>{this.last={item:this.item,...this.selection()};this.composing=true;frame.dataset.composing="true";});
      field.addEventListener("compositionend",()=>{
        this.composing=false;delete frame.dataset.composing;this.endedAt=performance.now();this.sync();
        if(this.pendingFormulaRefresh)this.refreshFormulas();
      });
      field.addEventListener("input",event=>{if(!this.composing&&!(event as InputEvent).isComposing)this.sync();});
    }
    plain.addEventListener("select",()=>{
      if(this.composing||this.formatted)return;
      const pos=this.selection();if(pos.start!==this.last.start||pos.end!==this.last.end){this.last={item:this.item,...pos};this.changed();}
    });
    plain.addEventListener("paste",e=>{
      if(this.item.content.kind!=="sticky"||this.composing||!e.clipboardData)return;
      e.preventDefault();const value=clipboardText(e.clipboardData);if(!value)return;
      this.last={item:this.item,...this.selection()};
      plain.setRangeText(value,plain.selectionStart,plain.selectionEnd,"end");this.sync();
    });
    this.rich.root.addEventListener("paste",e=>{
      if(this.composing||!e.clipboardData)return;
      const data=e.clipboardData;
      e.preventDefault();const value=normalizeBreaks((data.types.includes("text/markdown")&&data.getData("text/markdown"))||clipboardText(data));
      if(value)this.replaceRich(value);
    });
    this.rich.root.addEventListener("drop",e=>{
      if(!e.dataTransfer||e.dataTransfer.files.length)return;
      e.preventDefault();if(!this.composing)this.replaceRich(normalizeBreaks(e.dataTransfer.getData("text/plain")));
    });
    this.rich.root.addEventListener("beforeinput",event=>{
      const e=event as InputEvent;
      if(this.composing||e.isComposing)return;
      if(e.inputType.startsWith("delete")&&this.rich.selectsDocument()){
        e.preventDefault();this.edit(0,this.item.label.length,"",0);return;
      }
      if(e.inputType==="insertParagraph"||e.inputType==="insertLineBreak"){
        e.preventDefault();
        if(this.rich.selectsDocument()){this.edit(0,this.item.label.length,"\n",1);return;}
        const pos=this.selection();
        if(pos.start===pos.end){
          const next=this.rich.lineBreak(this.item.label,pos.start);
          this.edit(next.from,next.to,next.text,next.start);
        }else{
          // Removing a selection and splitting the remaining paragraph is a single undo step.
          this.rich.replaceVisible("");
          const {source,selection}=this.rich.read(),next=this.rich.lineBreak(source,selection.start);
          this.edit(0,this.item.label.length,source.slice(0,next.from)+next.text+source.slice(next.to),next.start);
        }
      }
    });
    document.addEventListener("selectionchange",this.rememberSelection,{signal:host.signal});
    frame.addEventListener("keydown",e=>this.key(e));this.render(at);
  }
  private get formatted(){return this.item.content.kind==="markdown"&&!this.sourceMode;}
  get input(){return this.formatted?this.rich.root:this.plain;}
  get editingSource(){return this.sourceMode;}
  selection():SourceRange{
    return this.formatted?this.rich.selection()??{start:this.last.start,end:this.last.end}:{start:this.plain.selectionStart,end:this.plain.selectionEnd};
  }
  get snapshot():Snapshot{return this.composing?this.last:{item:this.item,...this.selection()};}
  private record(item:CardObject,range:SourceRange,gesture?:FormatGesture){
    if(!gesture||this.gesture!==gesture)this.past.push(this.last);
    this.gesture=gesture;if(this.past.length>80)this.past.shift();this.future=[];
    this.item=item;this.last={item,...range};
  }
  private sync(){
    const data=this.formatted?this.rich.read():{source:this.plain.value,selection:this.selection()};
    const text=boundedTextEdit(this.item.label,data.source,MAX_CARD_TEXT);
    if(text===this.item.label&&text===data.source)return;
    const start=Math.min(data.selection.start,text.length),end=Math.min(data.selection.end,text.length);
    this.record({...this.item,label:text},{start,end});
    if(this.formatted||text!==data.source)this.render(start,end);
    this.changed();
  }
  private edit(from:number,to:number,insert:string,start:number,end=start){
    const label=boundedTextEdit(this.item.label,this.item.label.slice(0,from)+insert+this.item.label.slice(to),MAX_CARD_TEXT);
    if(label!==this.item.label)this.record({...this.item,label},{start,end});
    this.render(Math.min(start,label.length),Math.min(end,label.length));this.changed();
  }
  private replaceRich(value:string){
    const pos=this.selection(),text=this.item.label;
    this.last={item:this.item,...pos};
    if(!text||this.rich.selectsDocument()||pos.start===0&&pos.end===text.length){this.edit(0,text.length,value,value.length);return;}
    this.rich.replaceVisible(value);this.sync();
  }
  focus(){
    if(document.activeElement===this.input)return;
    const {start,end}=this.last;
    this.input.focus({preventScroll:true});
    if(this.formatted)this.rich.setRange(start,end);else this.plain.setSelectionRange(start,end);
  }
  refreshFormulas(){
    if(!this.formatted)return;
    if(this.composing){this.pendingFormulaRefresh=true;return;}
    const {start,end}=this.selection();
    this.render(start,end,document.activeElement===this.input);
    this.changed();
  }
  private render(start:number,end=start,takeFocus=true){
    this.pendingFormulaRefresh=false;
    this.revealField=true;
    const {item,plain}=this,field=this.input;
    this.view.mode(this.sourceMode);
    if(this.formatted){
      this.rich.render(item.label,item.content.fontSize);
      if(takeFocus){field.focus({preventScroll:true});this.rich.setRange(start,end);}
    }else{
      plain.value=item.label;plain.style.fontSize=item.content.fontSize+"px";if(takeFocus)field.focus({preventScroll:true});
      plain.setSelectionRange(start,end);
    }
    this.last={item,start,end};
  }
  restore(text:string,start:number,end:number,sourceMode=false){
    this.item={...this.item,label:text};this.sourceMode=sourceMode;this.render(start,end);
  }
  beginTyping(first?:string){
    if(first!==undefined)this.edit(0,this.item.label.length,first,first.length);
    else this.render(0,this.item.label.length);
    return true;
  }
  history(redo:boolean){
    const from=redo?this.future:this.past,to=redo?this.past:this.future;
    const last=from.pop();if(last){to.push(this.snapshot);this.item=last.item;this.render(last.start,last.end);this.changed();}
  }
  private key(e:KeyboardEvent){
    const cmd=e.ctrlKey||e.metaKey,key=e.key.toLowerCase();
    if(cmd&&key==="s")return;
    e.stopPropagation();
    if(editKey(e,this.composing,!cmd&&performance.now()-this.endedAt<45)==="commit"){
      e.preventDefault();this.commit(false);return;
    }
    if(this.composing||e.isComposing||e.keyCode===229)return;
    if(cmd&&(key==="z"||key==="y")){e.preventDefault();this.history(key==="y"||e.shiftKey);return;}
    // The workspace dispatches configured format commands in capture phase.
    // Keep the browser from applying an unbound rich-text shortcut to the DOM.
    if(cmd&&(key==="b"||key==="i"))e.preventDefault();
  }
  markdown(action:MarkdownAction){
    if(this.composing||this.item.content.kind!=="markdown")return;
    const next=formatMarkdown(this.item.label,this.selection(),action);
    if(!next||next.source===this.item.label||next.source.length>MAX_CARD_TEXT)return;
    this.edit(0,this.item.label.length,next.source,next.start,next.end);
  }
  apply(change:FormatChange,gesture?:FormatGesture){
    if(this.composing)return;
    const pos=this.selection();
    const next=styledCard(this.item,change);if(next===this.item)return;
    this.record(next,pos,gesture);this.render(pos.start,pos.end,!gesture);this.changed();
  }
  dispose(){document.removeEventListener("selectionchange",this.rememberSelection);this.view.close();}
  place(camera:Camera,area:ScreenArea,theme:WorkspaceTheme,backdrop?:string,palette?:DrawingPalette){
    const item=fittedCard(this.item),{frame,sheet}=this,p=worldToScreen(item.at,camera),z=camera.zoom;
    const readable=Math.min(1,14/item.content.fontSize);
    // Only a paper wider than the whole viewport needs the compact editor. Keep its wrap width if legible.
    const rotated=item.rotation?boxBounds(item):undefined;
    const fits=rotated?(rotated.max.x-rotated.min.x)*z<=area.right-area.left&&(rotated.max.y-rotated.min.y)*z<=area.bottom-area.top:
      item.width*z<=area.right-area.left;
    const anchored=fits&&(!this.sourceMode||z>=readable);
    const scale=anchored?z:Math.max(readable,Math.min(z,(area.right-area.left-12)/item.width));
    const w=anchored?item.width:Math.max(1,Math.min(item.width,(area.right-area.left-12)/scale));
    const paper=w<item.width?fittedCard({...item,width:w}):item;
    const h=paper.height;
    const clip=anchored&&!item.rotation?Math.max(0,(area.top-p.y)/scale):0;
    const visibleH=anchored?(item.rotation?h:Math.max(1,Math.min(h-clip,(area.bottom-Math.max(p.y,area.top))/scale))):
      Math.max(1,Math.min(h,(area.bottom-area.top-24)/scale));
    const x=anchored?p.x:Math.max(area.left+4,Math.min(p.x,area.right-w*scale-4));
    const y=anchored?p.y+clip*scale:Math.max(area.top+4,Math.min(p.y,area.bottom-visibleH*scale-4));
    frame.style.left=x+"px";frame.style.top=y+"px";frame.style.width=w+"px";frame.style.height=visibleH+"px";
    frame.style.transform="scale("+scale+")";
    if(item.rotation&&anchored)frame.style.transform+=" translate("+w/2+"px,"+h/2+"px) rotate("+item.rotation+"rad) translate("+(-w/2)+"px,"+(-h/2)+"px)";
    const fill=palette?(item.content.kind==="sticky"?palette.note:palette.card):labelSurface(item.fill,theme);
    frame.style.color=palette?.ink??cardInk(item,theme,backdrop);
    frame.style.backgroundColor=item.fill==="transparent"&&anchored?"transparent":fill;
    frame.style.setProperty("--card-placeholder-ink",palette?.muted??cardPlaceholderInk(item,theme,backdrop));
    frame.style.fontFamily=fontChoice(item.content.fontFamily).stack;frame.style.fontStyle=item.content.italic?"italic":"normal";
    frame.style.fontWeight=String(item.content.fontWeight??400);frame.style.fontSize=item.content.fontSize+"px";
    frame.style.textAlign=item.content.align??"left";sheet.style.textDecoration=[item.content.strike?"line-through":"",item.content.underline?"underline":""].filter(Boolean).join(" ");
    const padding=cardPadding(item.content.kind,w,item.content.fontSize);
    // Reserve the switch's part of the paper margin outside the scrollport.
    // It must not cover the last visible line while scrolling or using Ctrl+End.
    const footer=item.content.kind==="markdown"?Math.min(padding,26):0;
    frame.style.paddingBottom=footer+"px";
    const inset=padding+"px "+padding+"px "+(padding-footer)+"px";
    sheet.style.padding=this.sourceMode?"0":inset;
    if(this.sourceMode)this.plain.style.padding=inset;
    const resized=this.fieldSize?.width!==w||this.fieldSize.height!==visibleH;
    this.fieldSize={width:w,height:visibleH};
    const reveal=!this.composing&&(this.revealField||resized||this.formatted&&clip!==this.clippedTop);
    this.revealField=false;
    if(!this.formatted){
      const el=this.plain;
      if(reveal&&el.scrollHeight>el.clientHeight){
        const at=el.selectionDirection==="backward"?el.selectionStart:el.selectionEnd;
        const top=this.sourceMode?sourceCaretTop(el,at,padding):stickyRowTop(paper,at);
        const bottom=top+item.content.fontSize*cardLineHeight+(this.sourceMode?padding-footer:0);
        const start=top-(this.sourceMode?padding:0);
        if(resized&&!this.sourceMode)el.scrollTop=clip;
        if(start<el.scrollTop)el.scrollTop=Math.floor(start);
        else if(bottom>el.scrollTop+el.clientHeight)el.scrollTop=Math.ceil(bottom-el.clientHeight);
      }
      return;
    }
    this.rich.placeBlocks(padding,w-2*padding,item.content);
    if(clip!==this.clippedTop){sheet.scrollTop+=clip-this.clippedTop;this.clippedTop=clip;}
    if(!reveal)return;
    const selection=window.getSelection(),node=selection?.focusNode;
    if(!selection||!node||!this.input.contains(node))return;
    const range=document.createRange();range.setStart(node,selection.focusOffset);range.collapse(true);
    // A collapsed range in a blank paragraph has no rect. Reveal that paragraph,
    // not the entire document, which would jump back to its first line.
    const caret=range.getBoundingClientRect(),block=node instanceof Element?node:node.parentElement;
    const field=caret.height?caret:block?.closest(".card-block")?.getBoundingClientRect();
    if(!field)return;
    const paperRect=sheet.getBoundingClientRect();
    if(field.top<paperRect.top)sheet.scrollTop+=Math.floor((field.top-paperRect.top)/scale);
    else if(field.bottom>paperRect.bottom)sheet.scrollTop+=Math.ceil((field.bottom-paperRect.bottom)/scale);
  }
  outside(target:EventTarget|null){
    if(target instanceof Node&&this.frame.contains(target))return false;
    if(this.composing)this.input.blur();
    this.commit(true);return true;
  }
  result(){return fittedCard(this.item);}
}
