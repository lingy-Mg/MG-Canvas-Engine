import {cardHints} from "./chrome-text.ts";
import {CalculatorEditor} from "./calculator-editor.ts";
import {formatCalculationLine} from "../features/calculator.ts";
import {calculatorRows} from "../features/calculator-layout.ts";
import {language,tr} from "./i18n.ts";
import type {CardLinks} from "./atomic-markdown.ts";
import {objectEditingView} from "./object-editing-view.ts";
import type {ObjectEditingView} from "./object-editing-view.ts";
import {bindMedia,mediaSize} from "../features/markdown-media.ts";
import {formatMarkdown} from "../features/markdown-format.ts";
import type {MarkdownAction} from "../features/markdown-format.ts";
import {MAX_CARD_TEXT} from "../core/card.ts";
import type {CardObject} from "../core/document.ts";
import {boxBounds,worldToScreen} from "../core/geometry.ts";
import type {Box,Camera} from "../core/geometry.ts";
import {cardBlocks,formulaFor,formulaGap,formulaRange,cardInk,cardLineHeight,cardOffsetAt,cardPadding,cardPlaceholderInk,fittedCard,isPlainSticky,stickyRowTop,withCardPaper} from "../features/card-content.ts";
import {boundedTextEdit,normalizeBreaks} from "../features/text-layout.ts";
import {editKey} from "../features/plain-text.ts";
import {formulasActive} from "../platform/formulas.ts";
import {codeCopyButton} from "./code-copy-button.ts";
import type {CopyCode} from "./code-copy-button.ts";
import {fontChoice} from "../platform/text-metrics.ts";
import {labelSurface} from "../platform/theme.ts";
import type {WorkspaceTheme} from "../platform/theme.ts";
import type {DrawingPalette} from "../renderers/drawing-palette.ts";
import type {FormatCapability,FormatChange,FormatGesture,ScreenArea} from "./text-format-bar.ts";

// When a long document is open, let CodeMirror virtualize. Only lay out
// every glyph for the static canvas on commit, never on every caret move.
const largeMarkdown=(item:CardObject)=>item.content.kind==="markdown"&&item.label.length>4096;
export const cardCapabilities:readonly FormatCapability[]=["background","ink","family","size","bold","italic","strike","underline","align","list","link"];
export const stickyCapabilities:readonly FormatCapability[]=["size","background","bold","align"];
/** Move the view just enough to show the paper. For oversized cards keep the part already in view. */
export function cardEditPan(item:CardObject,camera:Camera,area:ScreenArea){
  return editBoxPan(largeMarkdown(item)?item:fittedCard(item),camera,area);
}
export function editBoxPan(box:Box,camera:Camera,area:ScreenArea,marginPx=6){
  if(area.right<=area.left||area.bottom<=area.top)return;
  const bounds=boxBounds(box),a=worldToScreen(bounds.min,camera),b=worldToScreen(bounds.max,camera);
  const shift=(start:number,end:number,low:number,high:number)=>{
    const margin=Math.max(0,Math.min(marginPx,(high-low-(end-start))/2));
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
type SourceRange={start:number;end:number};
type AtomicModule=typeof import("./atomic-markdown.ts");
let atomic:AtomicModule|undefined,loading:Promise<AtomicModule>|undefined;
function loadAtomic(){
  return loading??=import("./atomic-markdown.ts").then(module=>atomic=module).catch(error=>{loading=undefined;throw error;});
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
  calculator?:CalculatorEditor;
  private rich?:ReturnType<AtomicModule["mountMarkdown"]>;
  private disposed=false;
  private imeEdited=false;
  private copy:CopyCode;
  private links:CardLinks;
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
  onPreedit?:(active:boolean)=>void;
  item:CardObject;
  private changed:()=>void;
  private commit:(outside:boolean)=>void;
  // A source textarea accepts the very first keystroke even during a cold
  // module load. Never replace an active IME session or revive a closed card.
  private mountRich(){
    const parent=this.view.rich;
    if(!atomic||this.disposed||this.rich||!parent||this.sourceMode||this.composing)return;
    const pos=this.selection(),focus=document.activeElement===this.plain;
    this.rich=atomic.mountMarkdown(parent,this.item.label,pos,{
      label:parent.getAttribute("aria-label")!,hint:cardHints.markdown,limit:MAX_CARD_TEXT,
      embedded:this.item.content.media?text=>bindMedia(text,cardBlocks(text),this.item.content.media,true).map(ref=>
        ref.embed&&ref.media.width?{...ref,...mediaSize(ref,Infinity)}:ref):undefined,
      blocks:cardBlocks,typeset:formulaFor,mathRange:formulaRange,formulaGap,mathEnabled:formulasActive,
      copyButton:text=>codeCopyButton(()=>this.copy(text)),links:this.links,
      paste:data=>normalizeBreaks(data.getData("text/markdown")||clipboardText(data)),
      resize:()=>{if(this.formatted&&!this.disposed)this.changed();},
      change:(text,range)=>{
        if(!this.formatted||this.disposed)return;
        if(text!==undefined&&text!==this.item.label){
          const composing=this.composing&&this.imeEdited;
          if(!composing)this.record({...this.item,label:text},range);
          else this.item={...this.item,label:text};
          if(this.composing)this.imeEdited=true;
        }
        this.last={item:this.item,...range};
        this.changed();
      }
    });
    this.view.mode(false);
    this.revealField=true;
    if(focus)this.rich.input.focus({preventScroll:true});
    this.changed();
  }
  constructor(mount:HTMLElement,item:CardObject,changed:()=>void,commit:(outside:boolean)=>void,copy:CopyCode,at=0,links:CardLinks={}){
    this.copy=copy;this.links=links;
    this.item=item;this.last={item,start:at,end:at};this.changed=changed;this.commit=commit;
    const host=objectEditingView(mount);
    this.view=host.card({kind:item.content.kind,changeMode:()=>{
      if(this.composing)return;
      const pos=this.selection();this.sourceMode=!this.sourceMode;this.render(pos.start,pos.end);if(!this.sourceMode&&!this.rich)this.requestRich();this.changed();
    }});
    const {frame,plain}=this.view;
    this.frame=frame;this.plain=plain;this.sheet=this.view.sheet;
    plain.style.lineHeight=String(cardLineHeight);
    if(item.content.kind==="calculator"){
      this.calculator=new CalculatorEditor(frame,this.sheet,plain,{
        copy,
        title:title=>{
          if((this.item.content.title??"")===title)return;
          this.record({...this.item,content:{...this.item.content,title}},this.selection());this.changed();
        },
        example:()=>{
          if(this.item.label||this.composing)return;
          const english=language()==="en";
          const label=english?"people = 30   # Includes 2 hosts\nmeal = 50\nvenue = 800\n\nfood = people × meal\ntotal = food + venue\neach = total ÷ people":
            "人数 = 30    # 含 2 位领读人\n每人餐费 = 50\n场地费 = 800\n\n餐费 = 人数 × 每人餐费\n合计 = 餐费 + 场地费\n人均 = 合计 ÷ 人数";
          const title=this.item.content.title||tr("活动预算（元）"),at=label.indexOf("30")+2;
          this.record({...this.item,label,content:{...this.item.content,title}},{start:at,end:at});
          this.render(at);this.changed();
        },
      });
    }
    if(item.content.kind==="markdown"&&links.insert){
      const insert=(event:ClipboardEvent|DragEvent)=>{
        const files=Array.from((event instanceof DragEvent?event.dataTransfer:event.clipboardData)?.files??[]);
        if(!files.length)return;
        event.preventDefault();event.stopPropagation();
        if(!this.composing)links.insert!(files,event instanceof DragEvent&&this.formatted?
          this.rich!.at(event.clientX,event.clientY):undefined);
      };
      frame.addEventListener("paste",insert,true);
      frame.addEventListener("drop",insert,true);
    }
    frame.addEventListener("pointerdown",event=>{
      if(event.button!==0||event.target!==frame&&(event.target!==this.sheet||event.offsetX>=this.sheet.clientWidth))return;
      // Padding belongs to the paper. Keep the real selection inside the editable field.
      event.preventDefault();
      if(this.composing)return;
      const paper={...this.item,width:this.fieldSize?.width??this.item.width};
      const scroll=this.formatted?this.rich!.scrollTop():plain.scrollTop;
      const top=this.calculator&&event.target===this.sheet?this.sheet.offsetTop:0;
      const offset=this.sourceMode?plain.value.length:cardOffsetAt(paper,{x:event.offsetX,y:event.offsetY+scroll+top})??0;
      this.input.focus({preventScroll:true});
      if(this.formatted)this.rich!.set(this.item.label,offset,offset,true);
      else plain.setSelectionRange(offset,offset);
      this.revealField=true;this.changed();
    });
    for(const field of [plain,this.view.rich]){
      if(!field)continue;
      field.addEventListener("beforeinput",event=>{
        const e=event as InputEvent;
        if(this.composing||e.isComposing)return;
        if(e.inputType==="historyUndo"||e.inputType==="historyRedo"){
          e.preventDefault();this.history(e.inputType==="historyRedo");return;
        }
        if(field!==plain)return;
        // A collapsed caret move need not fire "select" before the next edit.
        this.last={item:this.item,...this.selection()};
      });
      field.addEventListener("compositionstart",()=>{this.last={item:this.item,...this.selection()};this.composing=true;frame.dataset.composing="true";});
      field.addEventListener("compositionend",()=>{
        this.composing=false;delete frame.dataset.composing;this.endedAt=performance.now();this.imeEdited=false;
        if(field===plain){this.sync();this.mountRich();this.onPreedit?.(false);}
        else this.changed();
        if(this.pendingFormulaRefresh)this.refreshFormulas();
      });
      if(field===plain)field.addEventListener("input",event=>{
        const e=event as InputEvent;
        if(this.composing)this.onPreedit?.(true);
        if(this.composing||e.isComposing)return;
        if(this.calculator&&(e.inputType==="insertLineBreak"||e.inputType==="insertParagraph"))this.formatCompletedLine();
        this.sync();
      });
    }
    plain.addEventListener("select",()=>{
      if(this.composing||this.formatted)return;
      const pos=this.selection();if(pos.start!==this.last.start||pos.end!==this.last.end){this.last={item:this.item,...pos};this.changed();}
    });
    plain.addEventListener("paste",e=>{
      if(this.item.content.kind==="markdown"||this.composing||!e.clipboardData)return;
      e.preventDefault();const value=clipboardText(e.clipboardData);if(!value)return;
      this.last={item:this.item,...this.selection()};
      plain.setRangeText(value,plain.selectionStart,plain.selectionEnd,"end");this.sync();
    });
    frame.addEventListener("keydown",e=>{
      if(this.formatted&&(e.key==="Escape"||e.key==="Enter"&&(e.ctrlKey||e.metaKey)|| (e.ctrlKey||e.metaKey)&&/^[zy]$/i.test(e.key)))this.key(e);
    },true);
    frame.addEventListener("keydown",e=>this.key(e));this.render(at);
    if(this.view.rich)this.requestRich();
  }
  private requestRich(){
    if(atomic)this.mountRich();
    else void loadAtomic().then(()=>this.mountRich()).catch(error=>{
      if(this.disposed)return;
      console.error("Markdown editor unavailable",error);
      this.sourceMode=true;this.view.mode(true);
    });
  }
  private get formatted(){return !!this.rich&&!this.sourceMode;}
  get input(){return this.formatted?this.rich!.input:this.plain;}
  get editingSource(){return this.sourceMode;}
  selection():SourceRange{
    return this.formatted?this.rich!.selection():{start:this.plain.selectionStart,end:this.plain.selectionEnd};
  }
  get snapshot():Snapshot{return this.composing?this.last:{item:this.item,...this.selection()};}
  get localSnapshot():Snapshot{
    if(!this.composing||this.formatted||this.plain.value.length>MAX_CARD_TEXT)return this.snapshot;
    return {item:{...this.item,label:this.plain.value},...this.selection()};
  }
  private record(item:CardObject,range:SourceRange,gesture?:FormatGesture){
    if(!gesture||this.gesture!==gesture)this.past.push(this.last);
    this.gesture=gesture;if(this.past.length>80)this.past.shift();this.future=[];
    this.item=item;this.last={item,...range};
  }
  // Let the native field insert the break first. Keep it and the formatting in
  // one undo step, without intercepting Enter during IME candidate selection.
  private formatCompletedLine(){
    const {plain,item}=this,at=plain.selectionStart-1;
    if(plain.value.length!==item.label.length+1||plain.value[at]!=="\n"||
      at<0||at<item.label.length&&item.label[at]!=="\n")return;
    const row=calculatorRows(item).findLast(r=>r.start<=at);
    if(!row)return;
    const formatted=formatCalculationLine(row);
    if(formatted===row.text||plain.value.length-row.text.length+formatted.length>MAX_CARD_TEXT)return;
    plain.setRangeText(formatted,row.start,at,"preserve");
    this.revealField=true;
  }
  private sync(){
    const data={source:this.plain.value,selection:this.selection()};
    const text=boundedTextEdit(this.item.label,data.source,MAX_CARD_TEXT);
    if(text===this.item.label&&text===data.source)return;
    const start=Math.min(data.selection.start,text.length),end=Math.min(data.selection.end,text.length);
    this.record({...this.item,label:text},{start,end});
    if(text!==data.source)this.render(start,end);
    this.changed();
  }
  private edit(from:number,to:number,insert:string,start:number,end=start){
    const label=boundedTextEdit(this.item.label,this.item.label.slice(0,from)+insert+this.item.label.slice(to),MAX_CARD_TEXT);
    if(label!==this.item.label)this.record({...this.item,label},{start,end});
    this.render(Math.min(start,label.length),Math.min(end,label.length));this.changed();
  }
  focus(){
    if(document.activeElement===this.input)return;
    const {start,end}=this.last;
    this.input.focus({preventScroll:true});
    if(this.formatted)this.rich!.set(this.item.label,start,end,true);else this.plain.setSelectionRange(start,end);
  }
  refreshFormulas(){
    if(!this.formatted)return;
    if(this.composing){this.pendingFormulaRefresh=true;return;}
    const {start,end}=this.selection();this.pendingFormulaRefresh=false;
    this.rich!.set(this.item.label,start,end,false,true);
    this.changed();
  }
  private render(start:number,end=start,takeFocus=true){
    this.revealField=true;
    const {item,plain}=this;
    this.view.mode(item.content.kind==="markdown"&&!this.formatted);
    if(this.formatted){
      this.rich!.set(item.label,start,end,takeFocus);
    }else{
      plain.value=item.label;plain.style.fontSize=item.content.fontSize+"px";if(takeFocus)plain.focus({preventScroll:true});
      plain.setSelectionRange(start,end);
    }
    this.last={item,start,end};
  }
  restore(text:string,start:number,end:number,sourceMode=false){
    this.item={...this.item,label:text};this.sourceMode=sourceMode;this.render(start,end);this.mountRich();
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
  dispose(){this.disposed=true;this.rich?.destroy();this.view.close();}
  private layoutPaper(camera:Camera,area:ScreenArea){
    const large=largeMarkdown(this.item);
    const item=large?this.item:fittedCard(this.item),p=worldToScreen(item.at,camera),z=camera.zoom;
    const readable=Math.min(1,14/item.content.fontSize);
    // Only a paper wider than the whole viewport needs the compact editor. Keep its wrap width if legible.
    const rotated=item.rotation?boxBounds(item):undefined;
    const fits=rotated?(rotated.max.x-rotated.min.x)*z<=area.right-area.left&&(rotated.max.y-rotated.min.y)*z<=area.bottom-area.top:
      item.width*z<=area.right-area.left;
    const anchored=fits&&(!this.sourceMode&&!this.calculator||z>=readable);
    const scale=anchored?z:Math.max(readable,Math.min(z,(area.right-area.left-12)/item.width));
    const w=anchored?item.width:Math.max(1,Math.min(item.width,(area.right-area.left-12)/scale));
    const paper=w<item.width&&!large?fittedCard({...item,width:w}):item;
    const h=this.formatted?Math.max(paper.height,Math.ceil(this.rich!.height())+2*cardPadding("markdown",w,item.content.fontSize)):
      large?Math.max(paper.height,this.plain.scrollHeight):paper.height;
    const clip=anchored&&!item.rotation?Math.max(0,(area.top-p.y)/scale):0;
    const visibleH=anchored?(item.rotation?h:Math.max(1,Math.min(h-clip,(area.bottom-Math.max(p.y,area.top))/scale))):
      Math.max(1,Math.min(h,(area.bottom-area.top-24)/scale));
    const x=anchored?p.x:Math.max(area.left+4,Math.min(p.x,area.right-w*scale-4));
    const y=anchored?p.y+clip*scale:Math.max(area.top+4,Math.min(p.y,area.bottom-visibleH*scale-4));
    return {item,paper,x,y,w,h,visibleH,anchored,clip,scale};
  }
  private paintPaper(item:CardObject,anchored:boolean,theme:WorkspaceTheme,backdrop?:string,palette?:DrawingPalette){
    const {frame,sheet}=this;
    const fill=palette?(item.content.kind==="sticky"?palette.note:palette.card):labelSurface(item.fill,theme);
    frame.style.color=palette?.ink??cardInk(item,theme,backdrop);
    frame.style.backgroundColor=item.fill==="transparent"&&anchored?"transparent":fill;
    frame.style.setProperty("--card-placeholder-ink",palette?.muted??cardPlaceholderInk(item,theme,backdrop));
    frame.style.fontFamily=fontChoice(item.content.fontFamily).stack;frame.style.fontStyle=item.content.italic?"italic":"normal";
    frame.style.fontWeight=String(item.content.fontWeight??400);frame.style.fontSize=item.content.fontSize+"px";
    if(this.view.rich)frame.style.setProperty("--mg-card-font",frame.style.fontFamily);
    frame.style.textAlign=item.content.align??"left";sheet.style.textDecoration=[item.content.strike?"line-through":"",item.content.underline?"underline":""].filter(Boolean).join(" ");
  }
  place(camera:Camera,area:ScreenArea,theme:WorkspaceTheme,backdrop?:string,palette?:DrawingPalette){
    const {frame,sheet}=this;
    const {item,paper,x,y,w,h,visibleH,anchored,clip,scale}=this.layoutPaper(camera,area);
    frame.style.left=x+"px";frame.style.top=y+"px";frame.style.width=w+"px";frame.style.height=visibleH+"px";
    frame.style.transform="scale("+scale+")";
    if(item.rotation&&anchored)frame.style.transform+=" translate("+w/2+"px,"+h/2+"px) rotate("+item.rotation+"rad) translate("+(-w/2)+"px,"+(-h/2)+"px)";
    this.paintPaper(item,anchored,theme,backdrop,palette);
    if(this.calculator){
      const resized=this.fieldSize?.width!==w||this.fieldSize.height!==visibleH;
      this.fieldSize={width:w,height:visibleH};
      this.calculator.place(item,w,!this.composing&&(this.revealField||resized));
      this.revealField=false;
      return;
    }
    const padding=cardPadding(item.content.kind,w,item.content.fontSize);
    // Reserve the switch's part of the paper margin outside the scrollport.
    // It must not cover the last visible line while scrolling or using Ctrl+End.
    const footer=item.content.kind==="markdown"?Math.min(padding,26):0;
    frame.style.paddingBottom=footer+"px";
    const inset=padding+"px "+padding+"px "+(padding-footer)+"px";
    sheet.style.padding=this.sourceMode?"0":inset;
    this.plain.style.padding=this.sourceMode?inset:"0";
    const resized=this.fieldSize?.width!==w||this.fieldSize.height!==visibleH;
    this.fieldSize={width:w,height:visibleH};
    const reveal=!this.composing&&(this.revealField||resized||this.formatted&&clip!==this.clippedTop);
    this.revealField=false;
    if(!this.formatted){
      const el=this.plain;
      if(reveal&&el.scrollHeight>el.clientHeight){
        const at=el.selectionDirection==="backward"?el.selectionStart:el.selectionEnd;
        const top=this.view.rich?sourceCaretTop(el,at,padding):stickyRowTop(paper,at);
        const bottom=top+item.content.fontSize*cardLineHeight+(this.sourceMode?padding-footer:0);
        const start=top-(this.sourceMode?padding:0);
        if(resized&&!this.sourceMode)el.scrollTop=clip;
        if(start<el.scrollTop)el.scrollTop=Math.floor(start);
        else if(bottom>el.scrollTop+el.clientHeight)el.scrollTop=Math.ceil(bottom-el.clientHeight);
      }
      return;
    }
    if(reveal)this.rich!.place(clip-this.clippedTop);
    this.clippedTop=clip;
  }
  outside(target:EventTarget|null){
    // The paste is still in progress while the user decides whether to add the files.
    if(target instanceof Element&&target.closest("dialog[data-large-asset-prompt]"))return false;
    if(target instanceof Node&&this.frame.contains(target))return false;
    if(this.composing)this.input.blur();
    this.commit(true);return true;
  }
  result(original:CardObject){
    const {item}=this;
    // Normalize the edited sheet once on commit, including pasted rows and the last line.
    // A title change alone must leave a previously saved calculation untouched.
    if(this.calculator&&item.label!==original.label){
      const label=calculatorRows(item).map(formatCalculationLine).join("\n");
      if(label!==item.label&&label.length<=MAX_CARD_TEXT)return fittedCard({...item,label});
    }
    return fittedCard(item);
  }
}
