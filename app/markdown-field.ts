import {tr} from "./i18n.ts";
import {blockSize,cardBlocks,codeBlockOutset,formulaFor,formulaGap,formulaRange,listSpacing,stickyLinkHref} from "../features/card-content.ts";
import type {CardBlock,InlineMark} from "../features/card-content.ts";
import type {CardStyle} from "../core/card.ts";
import {formulasActive,type Formula} from "../platform/formulas.ts";
import {codeCopyButton,codeCopyInset,codeCopySize} from "./code-copy-button.ts";
import type {CopyCode} from "./code-copy-button.ts";

type Delimiters={open:string;close:string};
export type SourceRange={start:number;end:number};
type Stop={node:Node;at:number;length:number};
const inlineTag={bold:"strong",italic:"em",strike:"s",code:"code",link:"a",url:"a",escape:"span",math:"span"} as const;

function preview(f:Formula,display:boolean){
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

/** Source delimiters belong to the displayed DOM nodes. Browser selections, native edits and IME
 * operate on their visible text; the writer restores the original delimiters around those edits. */
export class MarkdownField{
  readonly root:HTMLDivElement;
  private syntax=new WeakMap<Node,Delimiters>();
  private stops:Stop[]=[];
  private offsets=new WeakMap<Node,number>();
  private sources:{el:HTMLElement;start:number;end:number}[]=[];
  private codeButtons:{block:HTMLElement;button:HTMLButtonElement}[]=[];
  private lists:{block:CardBlock;el:HTMLElement}[]=[];
  private placement?:{width:number;style:CardStyle};
  private copyLayer:HTMLElement;
  private copy:CopyCode;
  constructor(root:HTMLDivElement,copyLayer:HTMLElement,copy:CopyCode){
    this.root=root;
    this.copyLayer=copyLayer;
    this.copy=copy;
    this.root.addEventListener("pointerdown",e=>{
      if(e.button!==0||!(e.target instanceof Element))return;
      const el=e.target.closest(".markdown-math"),math=el&&this.sources.find(m=>m.el===el);
      if(!math||e.target.closest(".math-source"))return;
      e.preventDefault();this.root.focus({preventScroll:true});
      this.setRange(math.start,math.end);
    });
    this.root.addEventListener("click",e=>{
      const link=e.target instanceof Element&&e.target.closest("a");
      if(link&&!e.ctrlKey&&!e.metaKey)e.preventDefault();
    });
  }
  render(source:string,size:number){
    this.root.toggleAttribute("data-empty",!source);
    this.stops=[];this.offsets=new WeakMap();
    this.codeButtons=[];this.sources=[];this.lists=[];this.placement=undefined;
    const all=document.createDocumentFragment(),buttons=document.createDocumentFragment();
    for(const block of cardBlocks(source)){
      const el=document.createElement(block.kind==="heading"?"h"+block.level:block.kind==="quote"?"blockquote":block.kind==="code"?"pre":"p");
      el.className="card-block";el.dataset.block=block.kind;el.style.fontSize=blockSize(block,size)+"px";
      if(block.marker){el.dataset.marker=block.marker;this.lists.push({block,el});}
      if(block.kind==="rule")this.sources.push({el,start:block.start+1,end:block.end-1});
      this.syntax.set(el,{open:source.slice(block.start,block.bodyStart),close:source.slice(block.bodyEnd,block.end)});
      this.offsets.set(el,block.bodyStart);
      const stack:{mark:InlineMark;el:HTMLElement}[]=[];
      for(const run of block.runs){
        const marks=run.marks??[];
        let shared=0;while(shared<stack.length&&stack[shared].mark===marks[shared])shared++;
        stack.length=shared;
        let parent=stack.at(-1)?.el??el;
        for(const mark of marks.slice(shared)){
          const inline=document.createElement(inlineTag[mark.kind]);
          if(mark.url){
            inline.title=mark.url;
            const href=mark.kind==="url"?stickyLinkHref(mark.url):mark.url;
            if(href&&/^(https?:\/\/|mailto:)/i.test(href)){inline.setAttribute("href",href);inline.setAttribute("target","_blank");inline.setAttribute("rel","noopener noreferrer");}
          }
          this.syntax.set(inline,mark);parent.append(inline);parent=inline;stack.push({mark,el:inline});
        }
        const at=run.at??block.bodyStart,text=document.createTextNode(run.text);
        if(run.math&&formulasActive()){
          const display=block.kind==="math",formula=formulaFor(run.text,display);
          const math=document.createElement("span");parent.append(math);
          if(formula){
            math.className="markdown-math";math.title=tr("点击编辑 LaTeX 公式");
            const {start,end}=formulaRange(run.text);
            this.sources.push({el:math,start:at+start,end:at+end});
            parent=document.createElement("span");parent.className="math-source";
            math.append(preview(formula,display),parent);
          }else{
            math.className="math-error";math.title=tr("无法排版公式，请检查 LaTeX 扩展包、语法或长度");parent=math;
          }
        }
        parent.append(text);this.offsets.set(text,at);
        this.stops.push({node:run.text?text:parent,at,length:run.text.length});
      }
      if(!el.textContent)el.append(document.createElement("br"));
      all.append(el);
      if(block.kind==="code"){
        const button=codeCopyButton(()=>this.copy(source.slice(block.bodyStart,block.bodyEnd)));
        this.codeButtons.push({block:el,button});buttons.append(button);
      }
    }
    this.root.replaceChildren(all);
    this.copyLayer.replaceChildren(buttons);
  }
  placeBlocks(gutter:number,width:number,style:CardStyle){
    if(this.placement?.width===width&&this.placement.style===style)return;
    this.placement={width,style};
    const outset=codeBlockOutset(gutter);
    const content=this.root.parentElement!;
    // A native scrollbar can take space from the paper gutter but not from the text.
    content.style.width=width+"px";
    content.style.setProperty("--code-block-outset",outset+"px");
    for(const {block,el} of this.lists){
      const {indent,x}=listSpacing(block,style,width);
      el.style.paddingInlineStart=indent+"px";el.style.setProperty("--marker-x",x+"px");
    }
    const positions=this.codeButtons.map(({block})=>({
      top:block.offsetTop+2+codeCopyInset,size:codeCopySize(block.offsetHeight-4,parseFloat(getComputedStyle(block).paddingRight))
    }));
    this.codeButtons.forEach(({button},index)=>{
      const {top,size}=positions[index];
      button.hidden=size<16;
      button.style.top=top+"px";
      button.style.right=codeCopyInset-outset+"px";
      button.style.setProperty("--code-copy-size",size+"px");
    });
  }
  setRange(start:number,end=start){
    this.revealSource(start,end);
    const locate=(n:number)=>{
      let previous=this.stops[0];
      if(n<=previous.at)return {node:previous.node,index:0};
      for(const stop of this.stops){
        if(n<stop.at)return n-previous.at-previous.length<stop.at-n?{node:previous.node,index:previous.length}:{node:stop.node,index:0};
        if(n<=stop.at+stop.length)return {node:stop.node,index:n-stop.at};
        previous=stop;
      }
      return {node:previous.node,index:previous.length};
    };
    const a=locate(start),b=locate(end),r=document.createRange();
    r.setStart(a.node,Math.max(0,a.index));r.setEnd(b.node,Math.max(0,b.index));const s=window.getSelection();
    s?.removeAllRanges();s?.addRange(r);
  }
  private revealSource(start:number,end:number){
    for(const f of this.sources){
      const active=start>=f.start&&end<=f.end;
      if(active===f.el.hasAttribute("data-editing"))continue;
      f.el.toggleAttribute("data-editing",active);
      // Showing the TeX source can move code blocks farther down the page.
      this.placement=undefined;
    }
  }
  selection():SourceRange|undefined{
    const r=this.range();if(!r)return;
    const a=this.offsets.get(r.startContainer),b=this.offsets.get(r.endContainer);
    if(r.startContainer.nodeType===Node.TEXT_NODE&&r.endContainer.nodeType===Node.TEXT_NODE&&a!==undefined&&b!==undefined){
      const start=a+r.startOffset,end=b+r.endOffset;
      this.revealSource(start,end);return {start,end};
    }
    const pos=this.read().selection;this.revealSource(pos.start,pos.end);return pos;
  }
  private range(){
    const sel=window.getSelection();if(!sel?.rangeCount)return;
    const r=sel.getRangeAt(0);if(this.root.contains(r.commonAncestorContainer))return r;
  }
  selectsDocument(){
    const range=this.range(),first=this.stops[0],last=this.stops.at(-1);
    return Boolean(range&&!range.collapsed&&first&&last&&this.root.contains(first.node)&&this.root.contains(last.node)&&
      range.comparePoint(first.node,0)===0&&range.comparePoint(last.node,last.length)===0);
  }
  /** Used after browser-native replacement, deletion, cut or composition. Text is never parsed as HTML. */
  read(){
    const range=this.range(),parts:string[]=[];let offset=0,start=0,end=0;
    const write=(s:string)=>{parts.push(s);offset+=s.length;};
    const point=(node:Node,i:number)=>{
      if(range?.startContainer===node&&range.startOffset===i)start=offset;
      if(range?.endContainer===node&&range.endOffset===i)end=offset;
    };
    const visit=(node:Node)=>{
      if(node.nodeType===Node.TEXT_NODE){
        if(range?.startContainer===node)start=offset+range.startOffset;
        if(range?.endContainer===node)end=offset+range.endOffset;
        write(node.textContent??"");return;
      }
      if(!(node instanceof HTMLElement))return;
      const tag=node.tagName;
      if(tag==="BR"){point(node,0);if(node.nextSibling)write("\n");return;}
      let syntax=this.syntax.get(node);
      if(!syntax&&(tag==="B"||tag==="STRONG"||tag==="I"||tag==="EM")){
        const mark=tag==="I"||tag==="EM"?"*":"**";syntax={open:mark,close:mark};
      }
      if(syntax&&(node.dataset.block||node.textContent)){
        write(syntax.open);
        if(node.dataset.block==="code"&&node.textContent&&!syntax.open.endsWith("\n"))write("\n");
      }
      const children=Array.from(node.childNodes);
      children.forEach((child,i)=>{
        if(i&&(node===this.root||child instanceof HTMLElement&&child.tagName==="DIV"))write("\n");
        point(node,i);visit(child);
      });
      point(node,children.length);
      if(syntax&&(node.dataset.block||node.textContent)){
        if(node.dataset.block==="code"&&syntax.close&&!syntax.close.startsWith("\n")&&node.textContent)write("\n");
        write(syntax.close);
      }
    };
    visit(this.root);
    return {source:parts.join(""),selection:{start,end}};
  }
  replaceVisible(value:string){
    const r=this.range();if(!r)return;
    const blockOf=(n:Node)=>(n instanceof Element?n:n.parentElement)?.closest(".card-block");
    const first=blockOf(r.startContainer),last=blockOf(r.endContainer);
    r.deleteContents();
    // A DOM range spanning paragraphs leaves two shells around a new root text
    // node. Join the surviving ends so a paste doesn't add two line breaks.
    if(first&&last&&first!==last&&first.isConnected&&last.isConnected){
      r.setStart(first,first.childNodes.length);r.collapse(true);
      first.append(...Array.from(last.childNodes));last.remove();
    }
    const text=document.createTextNode(value);r.insertNode(text);r.setStartAfter(text);r.collapse(true);
    const s=window.getSelection();s?.removeAllRanges();s?.addRange(r);
  }
  /** Split with balanced inline marks. List/quote structure continues on the new line. */
  lineBreak(source:string,at:number){
    const block=cardBlocks(source).find(b=>at<=b.end)!;
    if(!block||block.kind==="code"||block.kind==="math")return {text:"\n",start:at+1,from:at,to:at};
    let prefix="";
    if(block.kind==="list"||block.kind==="quote"){
      if(!block.runs.some(r=>r.text.length))return {text:"",from:block.start,to:block.end,start:block.start};
      prefix=source.slice(block.start,block.bodyStart).replace(/\d+(?=[.)]\s)/,s=>String(Number(s)+1));
    }
    const last=block.runs.at(-1)!;
    if(at>=(last.at??at)+last.text.length){
      const text="\n"+prefix;
      return {text,from:block.end,to:block.end,start:block.end+text.length};
    }
    const marks=block.runs.find(run=>run.at!==undefined&&at>=run.at&&at<=run.at+run.text.length)?.marks??[];
    const spanning:InlineMark[]=[];let split=at;
    for(const mark of marks){
      const leaves=block.runs.filter(run=>run.marks?.includes(mark)),first=leaves[0],last=leaves.at(-1)!;
      if(at===first.at)split-=mark.open.length;
      else if(at===last.at!+last.text.length)split+=mark.close.length;
      else spanning.push(mark);
    }
    const close=[...spanning].reverse().map(m=>m.close).join(""),open=spanning.map(m=>m.open).join("");
    const text=close+"\n"+prefix+open;return {text,from:split,to:split,start:split+text.length};
  }
}
