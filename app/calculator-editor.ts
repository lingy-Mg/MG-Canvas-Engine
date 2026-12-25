import {MAX_CALCULATOR_TITLE} from "../core/card.ts";
import type {CardObject} from "../core/document.ts";
import {localToWorld,worldToScreen,type Camera} from "../core/geometry.ts";
import {calculatedTSV,calculationMessage,calculationTarget,type CalculationRow} from "../features/calculator.ts";
import {calculatorMetrics,calculatorResult,calculatorRows} from "../features/calculator-layout.ts";
import {language,tr} from "./i18n.ts";
import type {CopyCode} from "./code-copy-button.ts";

function glyph(id:string){
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
  const use=document.createElementNS(svg.namespaceURI,"use");
  use.setAttribute("href","#glyph-"+id);svg.setAttribute("class","ui-icon");
  svg.setAttribute("aria-hidden","true");svg.append(use);return svg;
}
function action(icon:string,label:string,run:()=>void){
  const el=document.createElement("button");
  el.type="button";el.title=label;el.setAttribute("aria-label",label);
  const span=document.createElement("span");span.textContent=label;
  el.append(glyph(icon),span);
  el.onpointerdown=e=>{if(e.button===0)e.preventDefault();};
  el.onclick=run;
  return el;
}
function copied(button:HTMLButtonElement){
  if(!button.isConnected)return;
  const receipt=document.createElement("span");
  receipt.className="calc-receipt";receipt.role="status";receipt.textContent=tr("已复制");
  button.closest(".card-editor,.calc-selection")?.querySelector(".calc-receipt")?.remove();
  button.append(receipt);
  setTimeout(()=>receipt.remove(),1400);
}
function controls(editing:boolean,finish:()=>void,copy:CopyCode,source:()=>string,rename:()=>void){
  const group=document.createElement("div");
  group.className="calc-actions";
  const main=action(editing?"check":"edit",editing?tr("完成"):tr("编辑"),finish);
  if(!editing){
    const key=document.createElement("kbd");key.textContent="F2";main.append(key);
  }
  let tsv="";
  const all=action("copy",tr("复制全部结果"),async()=>{
    const data=tsv;
    if(data&&await copy(data,"calculator")&&tsv===data)copied(all);
  });
  const menu=document.createElement("div");menu.className="calc-menu";
  const toggle=(open:boolean)=>{menu.hidden=!open;more.setAttribute("aria-expanded",String(open));};
  const more=action("more",tr("更多操作"),()=>toggle(!!menu.hidden));
  const raw=action("copy",tr("复制算式"),async()=>{
    toggle(false);
    if(await copy(source(),"calculator"))copied(more);
  });
  const name=action("edit",tr("修改卡片标题"),()=>{toggle(false);rename();});
  menu.append(name,raw);toggle(false);
  group.append(main,all,more,menu);
  group.addEventListener("focusout",event=>{if(!group.contains(event.relatedTarget as Node|null))toggle(false);});
  group.addEventListener("keydown",event=>{
    if(event.key==="Escape"&&!menu.hidden){event.stopPropagation();event.preventDefault();toggle(false);more.focus();}
  });
  return {group,hide:()=>toggle(false),update(rows:readonly CalculationRow[]){
    const next=calculatedTSV(rows);
    if(tsv!==next)all.querySelector(".calc-receipt")?.remove();
    tsv=next;all.disabled=!tsv;raw.disabled=!source();
  }};
}

/** An idle card remains a canvas object. Only the selected card gets action targets. */
export class CalculatorSelection{
  private item?:CardObject;
  private tools?:ReturnType<typeof controls>;
  private viewport:HTMLElement;
  private begin:(item:CardObject,rename:boolean)=>void;
  private copy:CopyCode;
  constructor(viewport:HTMLElement,begin:(item:CardObject,rename:boolean)=>void,copy:CopyCode){
    this.viewport=viewport;this.begin=begin;this.copy=copy;
  }
  place(item:CardObject|undefined,camera:Camera){
    if(!item||camera.zoom<.55){this.clear();return;}
    if(item!==this.item){
      this.clear();this.item=item;
      this.tools=controls(false,()=>this.begin(item,false),this.copy,()=>item.label,()=>this.begin(item,true));
      this.tools.update(calculatorRows(item));
      this.tools.group.classList.add("calc-selection");
      this.viewport.append(this.tools.group);
    }
    const {width,rotation}=item,{header}=calculatorMetrics(width,item.content.fontSize);
    const anchor=worldToScreen(localToWorld({x:width-12,y:header/2},item),camera);
    const group=this.tools!.group;
    group.classList.toggle("calc-small",width<500);
    group.style.background=item.fill;
    group.style.transform="translate("+anchor.x+"px,"+anchor.y+"px) rotate("+rotation+"rad) scale("+camera.zoom+") translate(-100%,-50%)";
  }
  clear(){this.tools?.group.remove();this.tools=undefined;this.item=undefined;}
}

type Hooks={finish:()=>void;title:(value:string)=>void;copy:CopyCode;example:()=>void};
export class CalculatorEditor{
  private tools:ReturnType<typeof controls>;
  private title=document.createElement("input");
  private mirror=document.createElement("div");
  private rows:CalculationRow[]=[];
  private indices:HTMLElement[]=[];
  private current=-1;
  private sheet:HTMLElement;
  private field:HTMLTextAreaElement;
  private copy:CopyCode;
  private last?:string;
  private output=0;
  private size=0;
  private hint:HTMLButtonElement;
  constructor(frame:HTMLElement,sheet:HTMLElement,field:HTMLTextAreaElement,hooks:Hooks){
    this.sheet=sheet;this.field=field;this.copy=hooks.copy;
    const header=frame.querySelector<HTMLElement>(".calc-header")!;
    const title=this.title;
    title.className="calc-title";title.maxLength=MAX_CALCULATOR_TITLE;
    title.placeholder=tr("计算卡片");title.setAttribute("aria-label",tr("计算卡片标题"));
    title.oninput=e=>{if(!(e as InputEvent).isComposing)hooks.title(title.value);};
    title.addEventListener("compositionend",()=>hooks.title(title.value));
    title.onkeydown=e=>{
      if(e.isComposing||e.keyCode===229){e.stopPropagation();return;}
      if(e.key==="Enter"){e.preventDefault();e.stopPropagation();field.focus();}
      if((e.ctrlKey||e.metaKey)&&!["s","z","y"].includes(e.key.toLowerCase()))e.stopPropagation();
    };
    this.tools=controls(true,hooks.finish,hooks.copy,()=>field.value,()=>this.rename());
    header.append(glyph("calculator"),title,this.tools.group);
    this.mirror.className="calc-lines";
    this.hint=action("insert",tr("插入预算示例"),hooks.example);
    this.hint.className="calc-example";
    sheet.append(this.mirror,this.hint);
    sheet.addEventListener("pointerdown",()=>this.tools.hide());
    field.addEventListener("scroll",()=>this.scroll());
    field.addEventListener("selectionchange",()=>this.highlight());
    field.addEventListener("keyup",()=>this.highlight());
    field.addEventListener("pointerup",()=>this.highlight());
    sheet.addEventListener("wheel",e=>{
      if(e.target!==field&&!e.ctrlKey&&!e.metaKey){field.scrollTop+=e.deltaY;e.preventDefault();}
    },{passive:false});
  }
  rename(){this.title.focus({preventScroll:true});this.title.select();}
  private scroll(){this.mirror.style.transform="translateY("+(-this.field.scrollTop)+"px)";}
  private highlight(){
    if(this.field.value!==this.last)return;
    const pos=this.field.selectionDirection==="backward"?this.field.selectionStart:this.field.selectionEnd;
    const active=this.rows.findLastIndex(row=>row.start<=pos);
    if(this.current===active)return;
    this.indices[this.current]?.classList.remove("current");
    this.current=active;this.indices[active]?.classList.add("current");
    const name=this.rows[active]?.name;
    let visible=true;
    this.indices.forEach((line,index)=>{
      const applies=visible&&index>active&&!!name;
      for(const span of line.querySelectorAll<HTMLElement>(".calc-ref")){
        span.classList.toggle("referenced",applies&&span.textContent===name);
      }
      if(applies&&this.rows[index].name===name)visible=false;
    });
  }
  private locate(line:HTMLElement){
    if(this.sheet.parentElement?.hasAttribute("data-composing"))return;
    const target=calculationTarget(this.rows,this.indices.indexOf(line));
    if(!target)return;
    const field=this.field,source=this.indices[target.index];
    field.focus({preventScroll:true});
    field.setSelectionRange(target.start,target.end);
    const token=source.querySelector<HTMLElement>(".calc-invalid");
    const top=source.offsetTop+(token?.offsetTop??0),height=token?.offsetHeight??source.offsetHeight;
    if(top<field.scrollTop||top+height>field.scrollTop+field.clientHeight){
      field.scrollTop=Math.max(0,top-(field.clientHeight-height)/2);
    }
    this.highlight();this.scroll();
  }
  private row(row:CalculationRow,old?:CalculationRow){
    const line=document.createElement("div"),text=document.createElement("div");
    line.className="calc-row";text.className="calc-source";text.setAttribute("aria-hidden","true");
    const issue=row.issue,waiting=issue?.kind==="waiting";
    let at=0;
    for(const token of row.tokens){
      const span=document.createElement("span");
      if(token===issue?.token&&!waiting)span.className="calc-invalid";
      else if(token.kind==="name")span.className=token===row.tokens[0]&&row.name?"":"calc-ref";
      else span.className="calc-"+token.kind;
      span.textContent=token.text;
      text.append(row.text.slice(at,token.at),span);at=token.at+token.text.length;
    }
    text.append(row.text.slice(at));line.append(text);
    if(issue){
      line.classList.toggle("problem",!waiting);
      const why=document.createElement("button"),message=document.createElement("span");
      why.type="button";why.className=waiting?"calc-waiting":"calc-error";
      const reason=calculationMessage(issue,language()==="en"),quote=reason.indexOf("「");
      if(quote>0)message.append(reason.slice(0,quote),document.createElement("wbr"),reason.slice(quote));
      else message.textContent=reason;
      why.title=message.textContent+" · "+tr("定位到出错处");
      why.setAttribute("aria-label",why.title);
      why.onpointerdown=e=>{if(e.button===0)e.preventDefault();};
      why.onclick=()=>this.locate(line);
      why.append(message);line.append(why);
    }else if(row.result){
      const value=row.result.replaceAll(",","");
      const button=action("copy",row.result,async()=>{if(await this.copy(value,"calculator"))copied(button);});
      button.className="calc-value";button.setAttribute("aria-label",tr("复制结果")+" "+row.result);
      const display=calculatorResult(row.result,this.output,this.size);
      const label=button.querySelector("span")!;
      label.textContent=display.text;label.style.font=display.font;
      button.classList.toggle("tight",display.width+64>this.output);
      if(old&&old.result!==row.result)button.classList.add("changed");
      line.append(button);
    }
    return line;
  }
  place(item:CardObject,width:number,reveal:boolean){
    const {pad,line,output,header}=calculatorMetrics(width,item.content.fontSize);
    const frame=this.sheet.parentElement!;
    frame.classList.toggle("calc-small",width<500);
    frame.style.setProperty("--calc-header",header+"px");
    frame.style.setProperty("--calc-pad",pad+"px");
    frame.style.setProperty("--calc-output",output+"px");
    frame.style.setProperty("--calc-line",line+"px");
    this.field.style.lineHeight=line+"px";this.mirror.style.lineHeight=line+"px";
    if(document.activeElement!==this.title)this.title.value=item.content.title??"";
    const resized=this.output!==output||this.size!==item.content.fontSize;
    if(this.last!==item.label||resized){
      this.output=output;this.size=item.content.fontSize;
      const rows=calculatorRows(item),previous=this.indices;
      this.indices[this.current]?.classList.remove("current");
      const batch=rows.length!==previous.length||resized?document.createDocumentFragment():undefined;
      this.indices=rows.map((row,i)=>{
        const old=this.rows[i];
        if(!resized&&old?.tokens===row.tokens){
          batch?.append(previous[i]);
          return previous[i];
        }
        const next=this.row(row,old);
        if(batch)batch.append(next);
        else previous[i].replaceWith(next);
        return next;
      });
      if(batch)this.mirror.replaceChildren(batch);
      this.rows=rows;this.current=-1;this.last=item.label;
      this.hint.hidden=!!item.label;
      this.tools.update(rows);
    }
    this.highlight();
    const active=this.indices[this.current],field=this.field;
    if(reveal&&active&&active.offsetHeight<=field.clientHeight){
      const top=active.offsetTop,end=top+active.offsetHeight;
      if(top<field.scrollTop)field.scrollTop=top;
      else if(end>field.scrollTop+field.clientHeight)field.scrollTop=end-field.clientHeight;
    }
    this.scroll();
  }
}
