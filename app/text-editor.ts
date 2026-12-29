import {objectEditingView} from "./object-editing-view.ts";
import type {MountedTextField} from "./object-editing-view.ts";
import { canvasThemes,diagramInk,labelSurface,standaloneInk } from "../platform/theme.ts";
import type { WorkspaceTheme } from "../platform/theme.ts";
import {textBackground,type DrawingPalette} from "../renderers/drawing-palette.ts";
import { nodeFont, standaloneFont } from "../platform/text-metrics.ts";
import { boxBounds,worldToScreen } from "../core/geometry.ts";
import type { Box,Camera } from "../core/geometry.ts";
import type { FlowNodeStyle,TextObject } from "../core/document.ts";
import type {CardObject} from "../core/document.ts";
import type {CardLinks} from "./atomic-markdown.ts";
import {CardEditor} from "./card-editor.ts";
import type {CopyCode} from "./code-copy-button.ts";
import type {DraftTarget,TextDraft} from "../platform/workspace-store.ts";
import {FLOW_LABEL_LINE_HEIGHT,overflowEdit} from "../features/text-layout.ts";
import { editKey, topicEditKey,textBoxWithSize,textHeight,MAX_LABEL_LENGTH,MAX_TOPIC_LENGTH,MAX_TEXT_LENGTH } from "../features/plain-text.ts";
type NodeStyle=Readonly<{fill:string;weight:number}&({kind:"label";multiline:boolean;singleLineLabel?:string;darkFill?:string;vertical?:boolean;nodeStyle?:FlowNodeStyle;backdrop?:()=>string|undefined}|{kind:"topic";darkFill:string;darkColor:string;layout:(value:string)=>Box;present?:()=>Box|undefined})>
  | Readonly<{kind:"cell";next?:(step:number)=>void}>;
type Follow="child"|"sibling";
type Finish=(text?:string,follow?:Follow,outside?:boolean)=>void;

/** Native maxlength can cut a paste before the rest of its grapheme reaches us. */
export function limitTextInput(input:HTMLInputElement|HTMLTextAreaElement,budget:number):()=>void{
  let composing=false,previous=input.value;
  const enforce=()=>{
    if(composing)return;
    const patch=overflowEdit(previous,input.value,budget);
    if(patch)input.setRangeText(patch.text,patch.start,patch.end,"preserve");
    previous=input.value;
  };
  input.addEventListener("compositionstart",()=>{composing=true;});
  input.addEventListener("compositionend",()=>{composing=false;enforce();});
  input.addEventListener("input",event=>{if(!(event as InputEvent).isComposing)enforce();});
  return enforce;
}

export class TextOverlay {
  private mount:HTMLElement;
  card?:CardEditor;
  private lastCardItem?:CardObject;
  private edited=false;
  private preediting=false;
  private budget=0;
  private endCard?:(save:boolean,outside:boolean)=>void;
  private session?:{item:TextObject;box:Box;layoutValue:string;node?:NodeStyle;frame:HTMLElement;actions?:HTMLElement;input:HTMLTextAreaElement;unmount:()=>void;finish:Finish;target?:DraftTarget;styled?:boolean;inline?:boolean};
  private composing=false;
  private beforeComposition={value:"",start:0,end:0};
  private endedAt=-Infinity;
  private reflow?:()=>void;
  private copyCode:CopyCode;
  private links:CardLinks;
  constructor(mount:HTMLElement,copyCode:CopyCode,reflow?:()=>void,links:CardLinks={}){this.mount=mount;this.copyCode=copyCode;this.reflow=reflow;this.links=links;}
  onDraftChange?:()=>void;
  onSubmitting?:(draft:TextDraft|undefined)=>void;
  onEditing?:(phase:"start"|"finish"|"cancel",target?:DraftTarget)=>void;
  private editDraft(){this.edited=true;this.onDraftChange?.();}
  private clearDraft(){
    if(this.edited||this.preediting){this.edited=this.preediting=false;this.onDraftChange?.();}
  }
  private preedit(active:boolean){
    if(active||this.preediting){this.preediting=active;this.onDraftChange?.();}
  }
  get recoverable(){return this.draft(false);}
  // Only the private recovery record may contain an unconfirmed IME candidate.
  get localDraft(){return this.draft(true);}
  private draft(local:boolean):TextDraft|undefined{
    if(!this.edited&&!(local&&this.preediting))return;
    if(this.card){
      const {item,start,end}=local?this.card.localSnapshot:this.card.snapshot;
      return {target:{kind:"card",id:item.id,at:item.at,content:item.content,fill:item.fill,sourceMode:this.card.editingSource},value:item.label,start,end};
    }
    const s=this.session;if(!s?.target)return;
    const previous=this.composing&&(!local||s.input.value.length>this.budget);
    const value=previous?this.beforeComposition.value:s.input.value;
    const {fontSize,align,color,colorMode,background,fontFamily,fontWeight,italic}=s.item;
    const style=s.styled&&s.target.kind==="text"?{fontSize,align,color,colorMode,background,fontFamily,fontWeight,italic}:undefined;
    return {target:s.target,value,start:previous?this.beforeComposition.start:s.input.selectionStart??value.length,
      end:previous?this.beforeComposition.end:s.input.selectionEnd??value.length,style};
  }
  restoreDraft(draft:TextDraft){
    if(this.card&&draft.target.kind==="card"){
      this.edited=true;this.card.restore(draft.value,draft.start,draft.end,draft.target.sourceMode);
      this.lastCardItem=this.card.item;this.reflow?.();return;
    }
    const input=this.session?.input;if(!input)return;
    this.edited=true;input.value=draft.value;this.refreshInput(input,false);input.setSelectionRange(draft.start,draft.end);
  }
  get active():boolean {return Boolean(this.session||this.card);}
  get singleLine(){const node=this.session?.node;return node?.kind==="label"&&!!node.singleLineLabel;}
  get nodeBox():Box|undefined {
    const s=this.session;
    if(s&&!s.inline&&(s.node?.kind==="topic"||s.node?.kind==="label"))return s.box;
  }
  get worldBox():Box|undefined {return this.card?.item??this.session?.box;}
  get id():string|undefined {return this.session?.item.id??this.card?.item.id;}
  get inComposition():boolean{return this.composing||Boolean(this.card?.composing);}
  get field(){return this.session?.input??this.card?.input;}
  showCard(item:CardObject,finish:(value:CardObject|undefined,outside:boolean)=>void,offset=0,creating=false,onFirstInput?:()=>void){
    this.close();
    const end=(save:boolean,outside:boolean)=>{
      const card=this.card;if(!card)return;
      if(save)this.onSubmitting?.(this.recoverable);
      this.card=undefined;this.lastCardItem=undefined;this.endCard=undefined;card.dispose();
      // Merely opening a document with different local LaTeX settings must
      // not write the projected height back to the project.
      const unchanged=card.item===item&&item.content.kind==="markdown";
      this.onEditing?.(save?"finish":"cancel");
      this.clearDraft();finish(save?(unchanged?item:card.result(item)):undefined,outside);
    };
    this.endCard=end;
    this.lastCardItem=item;
    this.card=new CardEditor(this.mount,item,()=>{
      this.reflow?.();
      const next=this.card?.item;
      if(next&&next!==this.lastCardItem){
        this.lastCardItem=next;
        if(onFirstInput){
          if(!next.label)return;
          const place=onFirstInput;onFirstInput=undefined;place();
        }
        this.editDraft();
      }
    },outside=>end(this.edited,outside),this.copyCode,offset,this.links);
    this.card.onPreedit=active=>this.preedit(active);
    this.onEditing?.("start");
    if(creating)this.editDraft();
  }
  restyle(item:TextObject,target?:DraftTarget){
    const current=this.session;if(!current||current.node&&current.node.kind!=="cell"||current.item.id!==item.id)return;
    current.item=item;current.box=item;current.styled=true;
    if(target)current.target=target;
    this.reflow?.();this.editDraft();
  }
  show(item:TextObject,finish:Finish,node?:NodeStyle,replaceAll=false,target?:DraftTarget,inline?:MountedTextField,
    draft?:Pick<TextDraft,"value"|"start"|"end">){
    this.close();
    const mode=node?.kind??"text";
    const addition=target?.kind==="child"||target?.kind==="sibling";
    const newTopic=addition||target?.kind==="map";
    let untouchedTopic=newTopic;
    const view=inline??objectEditingView(this.mount).text({mode,text:draft?.value??item.text,
      finish:save=>{if(this.session?.input===input){if(save)this.submit();else this.close();}}});
    const {frame,input}=view,actions=view.actions??undefined;
    if(draft&&inline)input.value=draft.value;
    const singleLine=node?.kind==="label"&&node.singleLineLabel;
    if(singleLine){
      frame.dataset.singleLine="";
      input.setAttribute("aria-label",singleLine);
      input.placeholder="";input.wrap="off";input.spellcheck=false;
    }
    const budget=mode==="topic"?MAX_TOPIC_LENGTH:mode==="label"&&!singleLine?MAX_LABEL_LENGTH:MAX_TEXT_LENGTH;
    this.budget=Math.max(item.text.length,budget);
    const limit=limitTextInput(input,this.budget);
    if(node&&!inline){frame.dataset.value=input.value;frame.style.color=item.color;}
    if((node?.kind==="topic"||node?.kind==="label")&&!inline)frame.style.textAlign=item.align;
    this.composing=false;this.endedAt=-Infinity;
    this.session={item,box:item,layoutValue:input.value,node,frame,actions,input,unmount:view.close,finish,target,inline:Boolean(inline)};
    if(node)input.addEventListener("beforeinput",event=>{
      // Some IMEs also send a textarea line break with the candidate-confirmation Enter.
      if(event.inputType!=="insertLineBreak"&&event.inputType!=="insertParagraph")return;
      if(this.composing||event.isComposing||performance.now()-this.endedAt<45)event.preventDefault();
      else if(singleLine){event.preventDefault();this.submit();}
    });
    input.addEventListener("input",()=>{
      if(singleLine&&!this.composing&&input.value.includes("\n")){
        const {selectionStart,selectionEnd}=input;
        input.value=input.value.replaceAll("\n"," ");
        input.setSelectionRange(selectionStart,selectionEnd);
      }
      if(!this.composing)untouchedTopic=false;
      else if(this.session?.input===input)this.preedit(true);
      this.refreshInput(input);
    });
    input.addEventListener("compositionstart",()=>{
      if(this.session?.input===input){
        this.beforeComposition={value:input.value,start:input.selectionStart??input.value.length,end:input.selectionEnd??input.value.length};
        this.composing=true;
      }
    });
    input.addEventListener("compositionend",event=>{
      if(this.session?.input!==input)return;
      this.composing=false;this.endedAt=performance.now();
      if(event.data)untouchedTopic=false;
      this.refreshInput(input,false);
      if(input.value!==this.beforeComposition.value)this.editDraft();
      this.preedit(false);
    });
    const cellKey=(event:KeyboardEvent,after:boolean,cell:Extract<NodeStyle,{kind:"cell"}>)=>{
      if(this.composing||after||event.isComposing||event.keyCode===229)return;
      if(event.key==="Tab"&&!event.ctrlKey&&!event.metaKey){
        event.preventDefault();this.submit();cell.next?.(event.shiftKey?-1:1);
      }else if(event.key==="Enter"&&!event.shiftKey&&!event.ctrlKey&&!event.metaKey){event.preventDefault();this.submit();}
    };
    frame.addEventListener("keydown",event=>{
      event.stopPropagation();
      if(this.session?.input!==input||event.target!==input&&event.key!=="Escape")return;
      const after=performance.now()-this.endedAt<45;
      if(node?.kind==="cell"&&event.key!=="Escape")return cellKey(event,after,node);
      const actionForKey=()=>{
        return mode==="topic"?topicEditKey(event,this.composing,after):node?.kind==="label"&&event.key==="Enter"&&(!node.multiline||!event.shiftKey)?
          (this.composing||after||event.isComposing||event.keyCode===229?undefined:"commit"):editKey(event,this.composing,after);
      };
      const action=actionForKey();
      if(!action)return;
      event.preventDefault();
      if(mode==="topic"&&event.repeat&&(action==="child"||action==="commit"))return;
      if(action==="newline"){input.setRangeText("\n",input.selectionStart,input.selectionEnd,"end");limit();this.refreshInput(input);return;}
      // Escape finishes the current edit without creating an untouched placeholder
      // or another sibling in the outline. Restored drafts can differ from item.text.
      if(event.key==="Escape"){
        const emptyTopic=newTopic&&(!input.value.trim()||untouchedTopic&&input.value===item.text);
        if(singleLine||!this.edited||emptyTopic){this.close();return;}
      }
      const continueOnEnter=inline&&addition&&event.key==="Enter";
      this.submit(action==="child"?"child":continueOnEnter?"sibling":undefined);
    });
    if(draft){
      this.edited=true;
      input.setSelectionRange(draft.start,draft.end);
    }
    input.focus({preventScroll:true});
    this.onEditing?.("start",target);
    if(!draft)input.setSelectionRange(replaceAll?0:input.value.length,input.value.length);
    if(newTopic||target?.kind==="text"&&target.at)this.editDraft();
  }
  private refreshInput(input:HTMLTextAreaElement,record=true){
    const current=this.session;
    if(!current||current.input!==input||current.layoutValue===input.value)return;
    current.layoutValue=input.value;current.frame.dataset.value=input.value;
    if(!current.inline&&current.node?.kind==="topic")current.box=current.node.layout(input.value);
    this.reflow?.();
    if(record&&!this.composing)this.editDraft();
  }
  beginTyping(first?:string){
    if(this.card)return this.card.beginTyping(first);
    const current=this.session;
    if(!current)return false;
    const {input}=current;
    input.setSelectionRange(0,input.value.length);
    if(first!==undefined){
      input.setRangeText(first,0,input.value.length,"end");
      this.refreshInput(input);
    }
    return true;
  }
  finishOutside(target:EventTarget|null){
    if(this.card)return this.card.outside(target);
    const current=this.session;
    if(!current||target instanceof Node&&current.frame.contains(target))return false;
    // Let the native IME resolve its candidate before taking the value. A detached
    // input that never receives compositionend must not publish its preedit string.
    if(this.composing)current.input.blur();
    if(this.session===current)this.close(this.composing?this.beforeComposition.value:current.input.value,undefined,true);
    return true;
  }
  place(camera:Camera,visible:Readonly<{left:number;top:number;right:number;bottom:number}>,theme:WorkspaceTheme="light",backdrop?:string,touch=false,
    colors?:{palette?:DrawingPalette;ink?:string}){
    if(this.card){this.card.place(camera,visible,theme,backdrop,colors?.palette);return;}
    const current=this.session;
    if(!current||current.inline)return;
    const {left,top,right,bottom}=visible;
    if(right<=left||bottom<=top)return;
    const width=right-left,height=bottom-top;
    const box=current.node?.kind==="topic"?current.node.present?.()??current.box:current.box;
    const origin=worldToScreen(box.at,camera), narrow=width<600;
    const boxW=box.width*camera.zoom,boxH=box.height*camera.zoom;
    const scaledFont=current.item.fontSize*camera.zoom;
    const freshText=current.target?.kind==="text"&&current.target.at!==undefined;
    const editingNode=current.node?.kind==="label"||current.node?.kind==="topic";
    const font=touch||editingNode?Math.max(16,scaledFont):freshText?scaledFont:Math.max(narrow?16:12,scaledFont);
    const style=current.frame.style;
    const placeCell=()=>{
      const item=current.item,cellW=Math.min(width,Math.max(32,boxW)),cellH=Math.min(height,Math.max(font*1.4+4,boxH));
      const paddingX=Math.min(8*camera.zoom,cellW/6),paddingY=Math.min(4*camera.zoom,cellH/6);
      const wrapWidth=Math.max(1,(cellW-2*paddingX)*item.fontSize/font);
      const linesHeight=textHeight(current.input.value,wrapWidth,item.fontSize,item)*font/item.fontSize;
      Object.assign(style,{left:Math.max(left,Math.min(origin.x,right-cellW))+"px",top:Math.max(top,Math.min(origin.y,bottom-cellH))+"px",
        width:cellW+"px",height:cellH+"px",font:standaloneFont(font,item),lineHeight:"1.4",transform:box.rotation?"rotate("+box.rotation+"rad)":"",
        color:standaloneInk(item,theme),backgroundColor:item.background??canvasThemes[theme].table});
      Object.assign(current.input.style,{textAlign:item.align,paddingLeft:paddingX+"px",paddingRight:paddingX+"px",
        paddingTop:Math.max(paddingY,(cellH-linesHeight)/2)+"px",paddingBottom:paddingY+"px"});
    };
    const placeNode=(node:Exclude<NodeStyle,{kind:"cell"}>)=>{
      const lineHeight=node.kind==="topic"?1.35:FLOW_LABEL_LINE_HEIGHT;
      const topic=node.kind==="topic";
      const vertical=node.kind==="label"&&node.vertical;
      // The minimum legible font must not magnify the projected node bounds.
      const constrained=topic||!current.box.rotation||font>scaledFont||boxW>width-16||boxH>height-16;
      const minWidth=Math.min(32,2*font);
      const fieldWidth=constrained?Math.min(Math.max(1,width-16),Math.max(minWidth,boxW)):
        vertical?Math.min(Math.max(1,width-16),Math.max(boxW,font*10)):Math.max(1,boxW);
      const labelHeight=Math.max(boxH,font*lineHeight+4);
      const availableHeight=Math.max(1,height-16);
      const maxHeight=topic?availableHeight:constrained?Math.min(availableHeight,labelHeight):labelHeight;
      style.width=fieldWidth+"px";style.maxHeight=maxHeight+"px";
      style.font=nodeFont(font,node.weight,current.item.fontFamily);style.lineHeight=String(lineHeight);
      const fieldHeight=constrained?Math.min(maxHeight,current.frame.offsetHeight||labelHeight):maxHeight;
      const x=constrained||vertical?Math.max(left+8,Math.min(origin.x+(boxW-fieldWidth)/2,right-8-fieldWidth)):origin.x;
      const edge=node.kind==="label"?node.nodeStyle?.verticalAlign:undefined;
      const offset=constrained?(boxH-fieldHeight)/2*(edge==="top"?-1:edge==="bottom"?1:0):0;
      const centerY=origin.y+boxH/2+offset;
      const y=constrained?Math.max(top+8+fieldHeight/2,Math.min(centerY,bottom-8-fieldHeight/2)):centerY;
      style.left=x+"px";style.top=y+"px";
      if(topic)style.transform=box.rotation?"translateY(-50%) rotate("+box.rotation+"rad)":"";
      if(node.kind==="label"){
        const shift=constrained?"":edge==="top"?" translateY(calc(50% - "+boxH/2+"px))":
          edge==="bottom"?" translateY(calc("+boxH/2+"px - 50%))":"";
        style.transform="translateY(-50%) rotate("+current.box.rotation+"rad)"+shift;
      }
      const setSurface=()=>{
        // A small or off-screen node needs a legible surface at the clamped position.
        const fits=fieldWidth<=boxW+.5&&(!constrained||fieldHeight<=boxH+4)&&font*lineHeight<=boxH&&Math.abs(y-centerY)<1&&Math.abs(x-origin.x)<1;
        const fill=theme==="dark"?node.darkFill??node.fill:node.fill;
        const surface=(node.kind==="label"&&node.backdrop?.())||labelSurface(fill,theme);
        style.backgroundColor=fits?"transparent":surface;
        style.color=fits&&colors?.ink?colors.ink:node.kind==="label"?node.nodeStyle?.textColor??diagramInk(surface,theme):theme==="dark"?node.darkColor:current.item.color;
      };
      setSurface();
    };
    if(current.node?.kind==="cell")return placeCell();
    if(current.node)return placeNode(current.node);
    const placeText=()=>{
      const boxWidth=freshText&&!touch?boxW:Math.min(Math.max(1,width-18),Math.max(font*1.2,boxW));
      const item=current.item;
      const fitted=item.heightMode==="fixed"?item.height:textHeight(current.input.value,item.width,item.fontSize,item);
      const desiredHeight=Math.max(font*1.4,fitted*camera.zoom);
      const actionsHeight=current.actions!.offsetHeight||(narrow?52:38);
      const maxHeight=Math.max(1,height-actionsHeight-18),input=current.input.style;
      style.width=boxWidth+"px";input.font=standaloneFont(font,item);input.lineHeight="1.4";
      input.overflowY="hidden";input.height=Math.min(desiredHeight,maxHeight)+"px";
      const contentHeight=item.heightMode==="fixed"?desiredHeight:Math.max(desiredHeight,current.input.scrollHeight||0);
      const targetHeight=Math.min(contentHeight,maxHeight);
      const aligned=textBoxWithSize(item,item.width,fitted);
      const projected=worldToScreen(aligned.at,camera);
      let x=Math.max(left+8,Math.min(projected.x,right-boxWidth-10));
      let y=Math.max(top+8,Math.min(projected.y,bottom-targetHeight-actionsHeight-10));
      let rotation=0,actionOffset=0;
      if(item.rotation&&Math.abs(boxWidth-boxW)<1&&Math.abs(targetHeight-fitted*camera.zoom)<1){
        const extent=boxBounds(aligned),min=worldToScreen(extent.min,camera),max=worldToScreen(extent.max,camera);
        if(min.x>=left&&max.x<=right&&min.y>=top&&max.y+actionsHeight<=bottom){
          x=projected.x;y=projected.y;rotation=item.rotation;actionOffset=max.y-y-targetHeight;
        }
      }
      style.left=x+"px";style.top=y+"px";
      input.transform=rotation?"rotate("+rotation+"rad)":"";
      const actionsWidth=current.actions!.offsetWidth||(narrow?110:94);
      current.actions!.style.left=Math.max(left+8-x,Math.min(boxWidth-actionsWidth,right-8-x-actionsWidth))+"px";
      current.actions!.style.marginTop=actionOffset+"px";
      input.height=targetHeight+"px";input.overflowY=item.heightMode==="fixed"||contentHeight>maxHeight?"auto":"hidden";
      input.color=colors?.ink??colors?.palette?.ink??standaloneInk(item,theme);input.textAlign=item.align;
      input.backgroundColor=textBackground(colors?.palette,item.background)??"transparent";
    };
    placeText();
  }
  private submit(follow?:Follow){
    if(!this.session||this.composing)return;
    this.close(this.session.input.value,follow);
  }
  close(text?:string,follow?:Follow,outside=false){
    if(this.card){this.endCard?.(text!==undefined,outside);return;}
    const current=this.session;
    if(!current)return;
    if(text!==undefined)this.onSubmitting?.(this.recoverable);
    this.onEditing?.(text===undefined?"cancel":"finish",current.target);
    this.session=undefined;this.composing=false;
    current.unmount();this.clearDraft();current.finish(text,follow,outside);
  }
}
