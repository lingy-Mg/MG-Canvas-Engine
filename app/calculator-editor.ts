import {MAX_CALCULATOR_TITLE} from "../core/card.ts";
import type {CardObject} from "../core/document.ts";
import {localToWorld,worldToScreen,type Camera} from "../core/geometry.ts";
import {calculatedTSV,calculationCopy,calculationMessage,calculationSummary,calculationTarget,type CalculationRow} from "../features/calculator.ts";
import {calculatorMetrics,calculatorResult,calculatorRows} from "../features/calculator-layout.ts";
import {showCalculatorReference} from "./calculator-reference.ts";
import {motionAllowed} from "./motion-preference.ts";
import {language,tr} from "./i18n.ts";
import type {CopyCode} from "./code-copy-button.ts";

function glyph(id:string){
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
  const use=document.createElementNS(svg.namespaceURI,"use");
  use.setAttribute("href","#glyph-"+id);svg.setAttribute("class","ui-icon");
  svg.setAttribute("aria-hidden","true");svg.append(use);return svg;
}
function action(icon:string,label:string,run:()=>void,iconOnly=false){
  const el=document.createElement("button");
  el.type="button";el.title=label;el.setAttribute("aria-label",label);
  el.append(glyph(icon));
  if(!iconOnly){
    const span=document.createElement("span");span.textContent=label;el.append(span);
  }
  el.onpointerdown=e=>{if(e.button===0)e.preventDefault();};
  el.onclick=run;
  return el;
}
function copied(button:HTMLButtonElement){
  if(!button.isConnected)return;
  const receipt=document.createElement("span");
  receipt.className="calc-receipt";receipt.role="status";
  if(button.closest(".calc-actions")){
    receipt.setAttribute("aria-label",tr("已复制"));receipt.append(glyph("check"));
  }else receipt.textContent=tr("已复制");
  button.closest(".card-editor,.calc-selection")?.querySelector(".calc-receipt")?.remove();
  button.append(receipt);
  setTimeout(()=>receipt.remove(),1400);
}
function controls(copy:CopyCode,source:()=>string,rename:()=>void){
  const group=document.createElement("div");
  group.className="calc-actions";
  let rows:readonly CalculationRow[]=[];
  const all=action("copy",tr("复制全部结果"),async()=>{
    const data=calculatedTSV(rows);
    if(data&&await copy(data,"calculator")&&calculatedTSV(rows)===data)copied(all);
  },true);
  const menu=document.createElement("div");menu.className="calc-menu";
  const toggle=(open:boolean)=>{
    menu.hidden=!open;more.setAttribute("aria-expanded",String(open));
    if(!open)return;
    menu.classList.remove("above","from-left");
    const box=menu.getBoundingClientRect(),anchor=group.getBoundingClientRect();
    if(box.bottom>innerHeight-8&&anchor.top>box.height+8)menu.classList.add("above");
    if(box.left<8&&anchor.left+box.width<innerWidth-8)menu.classList.add("from-left");
  };
  const more=action("more",tr("更多操作"),()=>toggle(!!menu.hidden),true);
  const raw=action("copy",tr("复制算式"),async()=>{
    toggle(false);
    if(await copy(source(),"calculator"))copied(more);
  });
  const name=action("edit",tr("修改卡片标题"),()=>{toggle(false);rename();});
  const reference=action("document",tr("语法与单位速查"),()=>{
    if(menu.contains(document.activeElement))more.focus({preventScroll:true});
    toggle(false);showCalculatorReference(group);
  });
  reference.setAttribute("aria-haspopup","dialog");
  menu.append(name,raw,reference);toggle(false);
  group.append(all,more,menu);
  group.addEventListener("focusout",event=>{if(!group.contains(event.relatedTarget as Node|null))toggle(false);});
  group.addEventListener("keydown",event=>{
    if(event.key==="Escape"&&!menu.hidden){event.stopPropagation();event.preventDefault();toggle(false);more.focus();}
  });
  return {group,hide:()=>toggle(false),update(next:readonly CalculationRow[]){
    const receipt=all.querySelector(".calc-receipt");
    if(receipt&&calculatedTSV(rows)!==calculatedTSV(next))receipt.remove();
    rows=next;
    all.disabled=rows.some(r=>r.issue)||!rows.some(r=>r.result!==undefined);
    raw.disabled=!source();
  }};
}

/** An idle card remains a canvas object. Only the selected card gets action targets. */
export class CalculatorSelection{
  private item?:CardObject;
  private tools?:ReturnType<typeof controls>;
  private viewport:HTMLElement;
  private rename:(item:CardObject)=>void;
  private copy:CopyCode;
  constructor(viewport:HTMLElement,rename:(item:CardObject)=>void,copy:CopyCode){
    this.viewport=viewport;this.rename=rename;this.copy=copy;
  }
  place(item:CardObject|undefined,camera:Camera){
    if(!item||camera.zoom<.55){this.clear();return;}
    if(item!==this.item){
      this.clear();this.item=item;
      this.tools=controls(this.copy,()=>item.label,()=>this.rename(item));
      this.tools.update(calculatorRows(item));
      this.tools.group.classList.add("calc-selection");
      this.viewport.append(this.tools.group);
    }
    const {width,rotation}=item,{header}=calculatorMetrics(width,item.content.fontSize);
    const anchor=worldToScreen(localToWorld({x:width-12,y:header/2},item),camera);
    const group=this.tools!.group;
    group.style.background=item.fill;
    group.style.transform="translate("+anchor.x+"px,"+anchor.y+"px) rotate("+rotation+"rad) scale("+camera.zoom+") translate(-100%,-50%)";
  }
  clear(){this.tools?.group.remove();this.tools=undefined;this.item=undefined;}
}

type Hooks={title:(value:string)=>void;copy:CopyCode;example:()=>void};
export class CalculatorEditor{
  private tools:ReturnType<typeof controls>;
  private title=document.createElement("input");
  private mirror=document.createElement("div");
  private rows:CalculationRow[]=[];
  private indices:HTMLElement[]=[];
  private references=new WeakMap<HTMLElement,{name:string;span:HTMLElement}[]>();
  private highlighted:HTMLElement[]=[];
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
    this.tools=controls(hooks.copy,()=>field.value,()=>this.rename());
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
    let low=0,high=this.rows.length;
    while(low<high){
      const mid=(low+high)>>>1;
      if(this.rows[mid].start<=pos)low=mid+1;
      else high=mid;
    }
    const active=low-1;
    if(this.current===active)return;
    this.indices[this.current]?.classList.remove("current");
    this.current=active;this.indices[active]?.classList.add("current");
    const name=this.rows[active]?.name;
    for(const span of this.highlighted)span.classList.remove("referenced");
    this.highlighted.length=0;
    if(!name)return;
    for(let i=active+1;i<this.rows.length;i++){
      const refs=this.references.get(this.indices[i]);
      if(refs)for(const ref of refs)if(ref.name===name){
        ref.span.classList.add("referenced");
        this.highlighted.push(ref.span);
      }
      if(this.rows[i].name===name)break;
    }
  }
  private locate(line:HTMLElement,position:number){
    if(this.sheet.parentElement?.hasAttribute("data-composing"))return;
    const target=calculationTarget(this.rows,this.indices.indexOf(line),position);
    if(!target)return;
    const field=this.field,source=this.indices[target.index];
    field.focus({preventScroll:true});
    field.setSelectionRange(target.start,target.end);
    const row=this.rows[target.index],at=target.start-row.start;
    const token=source.firstElementChild!.children[row.tokens.findIndex(t=>t.at===at)] as HTMLElement|undefined;
    const top=source.offsetTop+(token?.offsetTop??0),height=token?.offsetHeight??source.offsetHeight;
    if(top<field.scrollTop||top+height>field.scrollTop+field.clientHeight){
      field.scrollTop=Math.max(0,top-(field.clientHeight-height)/2);
    }
    this.highlight();this.scroll();
  }
  private result(button:HTMLButtonElement,row:CalculationRow){
    const value=row.result!;
    button.value=calculationCopy(row);
    button.title=value.includes(" × 10")?button.value:value;
    button.setAttribute("aria-label",tr("复制结果")+" "+value);
    button.querySelector(".calc-receipt")?.remove();
    const display=calculatorResult(value,this.output,this.size);
    const label=button.querySelector("span")!;
    // Keep the text node. Replacing it also invalidates structural selectors
    // on a sheet that may have thousands of siblings.
    label.firstChild!.nodeValue=display.text;label.style.font=display.font;
    button.classList.toggle("tight",display.width+64>this.output);
  }
  // Replacing even one row can make the browser recompute styles across
  // all its siblings. Keep the existing token nodes for digit edits and
  // dependent results. Rebuild on structural edits and error transitions.
  private updateRow(line:HTMLElement,old:CalculationRow,row:CalculationRow){
    if(old.issue||row.issue||!!old.result!==!!row.result||old.tokens.length!==row.tokens.length)return false;
    if(row.text===old.text&&row.tokens.some((t,i)=>t.role!==old.tokens[i].role||t.kind!==old.tokens[i].kind))return false;
    if(row.text!==old.text){
      let before=0,after=0;
      for(let i=0;i<row.tokens.length;i++){
        const a=old.tokens[i],b=row.tokens[i];
        if(a.kind!==b.kind||a.role!==b.role||a.kind!=="number"&&a.text!==b.text||
          old.text.slice(before,a.at)!==row.text.slice(after,b.at))return false;
        before=a.at+a.text.length;after=b.at+b.text.length;
      }
      if(old.text.slice(before)!==row.text.slice(after))return false;
      const spans=line.firstElementChild!.children;
      for(let i=0;i<row.tokens.length;i++){
        if(old.tokens[i].text!==row.tokens[i].text)spans[i].firstChild!.nodeValue=row.tokens[i].text;
      }
    }
    if(row.result&&(old.result!==row.result||row.value!==old.value)){
      const button=line.lastElementChild as HTMLButtonElement;
      this.result(button,row);
      if(motionAllowed())button.classList.add("changed");
    }
    return true;
  }
  private row(row:CalculationRow,old?:CalculationRow){
    const line=document.createElement("div"),text=document.createElement("div");
    line.className="calc-row";text.className="calc-source";text.setAttribute("aria-hidden","true");
    const issue=row.issue,waiting=issue?.kind==="waiting";
    let at=0;
    for(const token of row.tokens){
      const span=document.createElement("span");
      if(token.invalid)span.className="calc-invalid";
      else if(token.role)span.className="calc-"+token.role;
      else if(token.kind==="comment"&&row.tokens.length===1)span.className="calc-heading";
      else if(token.kind==="name"){
        if(token!==row.tokens[0]||!row.name){
          span.className="calc-ref";
          let refs=this.references.get(line);
          if(!refs)this.references.set(line,refs=[]);
          refs.push({name:token.text,span});
        }
      }
      else span.className="calc-"+token.kind;
      span.textContent=token.text;
      text.append(row.text.slice(at,token.at),span);at=token.at+token.text.length;
    }
    text.append(row.text.slice(at));line.append(text);
    if(issue){
      line.classList.toggle("problem",!waiting);
      const why=document.createElement("button"),message=document.createElement("span");
      why.type="button";why.className=waiting?"calc-waiting":"calc-error";
      const english=language()==="en",issues=row.issues??[issue];
      const reasons=issues.map(item=>calculationMessage(item,english));
      const reason=calculationSummary(row,english),quote=reason.indexOf("「");
      if(quote>0)message.append(reason.slice(0,quote),document.createElement("wbr"),reason.slice(quote));
      else message.textContent=reason;
      why.title=reasons.length===1?reason+" · "+tr("定位到出错处"):
        [english?"Click to cycle through issues":"点击依次定位",...reasons.map((reason,i)=>{
          const {kind,token}=issues[i];
          const label=token&&kind!=="missing"&&kind!=="waiting"?token.text+" · ":"";
          return (i+1)+". "+label+reason;
        })].join("\n");
      why.setAttribute("aria-label",why.title);
      why.onpointerdown=e=>{if(e.button===0)e.preventDefault();};
      let position=0;
      why.onclick=()=>{
        this.locate(line,position);
        if(reasons.length>1){
          message.textContent=(position+1)+"/"+reasons.length+" "+reasons[position];
          position=(position+1)%reasons.length;
        }
      };
      why.append(message);line.append(why);
    }else if(row.result){
      const button=action("copy",row.result,async()=>{
        const value=button.value;
        if(await this.copy(value,"calculator")&&button.value===value)copied(button);
      });
      button.className="calc-value";
      button.onanimationend=()=>button.classList.remove("changed");
      button.addEventListener("animationcancel",button.onanimationend);
      this.result(button,row);
      if(old&&old.result!==row.result&&motionAllowed())button.classList.add("changed");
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
      // Appending a newline must not detach and reinsert the entire sheet.
      const batch=resized?document.createDocumentFragment():undefined;
      const added=document.createDocumentFragment();
      this.indices=rows.map((row,i)=>{
        const old=this.rows[i];
        if(!resized&&old&&(old.tokens===row.tokens||this.updateRow(previous[i],old,row)))return previous[i];
        const next=this.row(row,old);
        if(batch)batch.append(next);
        else if(previous[i])previous[i].replaceWith(next);
        else added.append(next);
        return next;
      });
      if(batch)this.mirror.replaceChildren(batch);
      else{
        for(let i=rows.length;i<previous.length;i++)previous[i].remove();
        if(added.firstChild)this.mirror.append(added);
      }
      this.rows=rows;this.current=-1;this.last=item.label;
      if(this.hint.hidden!==!!item.label)this.hint.hidden=!!item.label;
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
