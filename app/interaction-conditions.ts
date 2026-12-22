import {tr} from "./i18n.ts";
import type {Condition,Effect,Field,Reference} from "../core/interactions.ts";
import {fields} from "../core/interactions.ts";
import type {Lookup} from "../features/interaction-values.ts";
import {readField} from "../features/interaction-values.ts";
import {btn,choose,el,input,labelled,names,row} from "./interaction-ui.ts";

export function conditionEditor(action:Effect|undefined,get:Lookup,refs:()=>Record<string,Reference>){
  const box=el("details"),rows=el("div","","mi-block"),match=choose({all:tr("全部满足"),any:tr("至少满足一个")},action?.any?"any":"all");
  const conditions=new Map<HTMLElement,()=>Condition>();
  function fieldPicker(key:string,empty:string){
    const list=el("select");
    function refresh(){
      const v=list.value||key;
      list.replaceChildren(new Option(empty,""));
      for(const [alias,ref] of Object.entries(refs()))for(const field of fields)if(readField(get,ref,field)!==undefined)
        list.add(new Option(alias+" · "+names[field],alias+"."+field));
      if(v&&![...list.options].some(o=>o.value===v))list.add(new Option("⚠ "+v,v));
      list.value=v;
    }
    refresh();list.onfocus=refresh;list.onchange=()=>{key=list.value;};
    return list;
  }
  function add(c?:Condition){
    const left=fieldPicker(c?c.alias+"."+c.field:"",tr("选择字段"));
    const right=fieldPicker(c?.other?c.other+"."+c.otherField:"",tr("固定值"));
    const op=choose({eq:tr("等于"),ne:tr("不等于"),empty:tr("为空"),contains:tr("包含"),gt:tr("大于"),ge:tr("大于等于"),lt:tr("小于"),le:tr("小于等于")},c?.op);
    const literal=input(c?.equals??"","text",tr("可留空"));
    const line=row(left,op,right,literal,btn(tr("移除条件"),()=>{conditions.delete(line);line.remove();}));
    const update=()=>{right.hidden=op.value==="empty";literal.hidden=right.hidden||!!right.value;};
    right.addEventListener("change",update);op.onchange=update;update();
    conditions.set(line,()=>{
      function read(key:string){
        const [alias,f]=key.split("."),field=f as Field,ref=refs()[alias];
        if(!ref||readField(get,ref,field)===undefined)throw new Error(tr("请选择有效的条件字段 · ")+key);
        return {alias,field};
      }
      const from=read(left.value),other=right.value&&!right.hidden?read(right.value):undefined;
      return {...from,op:op.value as Condition["op"],...(other?{other:other.alias,otherField:other.field}:{equals:literal.value})};
    });
    rows.append(line);
  }
  for(const c of action?.conditions??[])add(c);
  box.append(el("summary",tr("附加条件组")),el("p",tr("在命名引用里添加比较对象。选择不等于并留空可判断非空。")),
    labelled(tr("与触发条件同时满足"),match),rows,btn(tr("添加比较"),()=>add()));
  box.open=!!conditions.size;
  return {box,read:()=>conditions.size?{conditions:Array.from(conditions.values(),fn=>fn()),...(match.value==="any"?{any:true as const}:{})}:{}};
}
