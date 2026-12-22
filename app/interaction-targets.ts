import {tr} from "./i18n.ts";
import {bindCell,address} from "../core/binding-keys.ts";
import type {Reference} from "../core/interactions.ts";
import type {BoardDocument} from "../core/document.ts";
import type {Host} from "./interaction-ui.ts";
import {componentName} from "../features/component-catalog.ts";
import {btn,el,input,labelled,row} from "./interaction-ui.ts";
type Tree={id:string;columns:readonly {id:string;title:string}[]};
type Target={tree?:Tree;ref:Reference;name:string;table?:import("../core/table.ts").TableObject};
export function targets(doc:BoardDocument,hidden:ReadonlySet<string>){
  const list:Target[]=[];
  for(const id of doc.order){
    if(hidden.has(id))continue;
    const item=doc.objects[id];
    if(item.kind==="mindmap"){
      const mapName=item.topics[item.rootId].text.slice(0,25);
      const stack:{key:string;tree?:Tree}[]=[{key:item.rootId}];
      while(stack.length){
        const entry=stack.pop()!,t=item.topics[entry.key],columns=t.structureData?.columns;
        const tree=columns?.length?{id:t.id,columns}:entry.tree;
        list.push({ref:{id,topicId:t.id},tree,name:(tree?tr("树型表格"):tr("任务"))+" · "+mapName+" / "+t.text.slice(0,48)});
        for(let i=t.childIds.length-1;i>=0;i--)stack.push({key:t.childIds[i],tree});
      }
    }else if(item.kind==="table"){
      list.push({table:item,ref:bindCell(item,0,0),name:tr("表格 · ")+(item.cells[0][0].text||id)});
      list.push({table:item,ref:{id},name:tr("整张表格 · ")+(item.cells[0][0].text||id)});
    }else if(["text","shape","connector","section","path"].includes(item.kind)){
      const title=item.kind==="text"?item.text:item.kind==="section"?item.title:"label" in item?item.label:tr("路径");
      const type=item.interaction?componentName(item.interaction):item.kind==="text"?tr("文字"):item.kind==="section"?tr("区域"):tr("元素");
      list.push({ref:{id},name:type+" · "+(title||id).slice(0,65)});
    }else list.push({ref:{id},name:tr("定位 · ")+item.kind+" · "+id});
  }
  return list;
}
export function picker(list:Target[],initial:Reference|undefined,label:string,empty:string,host?:Host){
  const search=input("","search",tr("输入名称或 ID 查找目标")),select=el("select"),cell=row();
  const r=input(String((initial?.row??0)+1),"number"),c=input(String((initial?.col??0)+1),"number");
  r.min=c.min="1";r.max=c.max="256";cell.append(labelled(tr("行"),r),labelled(tr("列"),c));
  let current=initial;
  if(initial?.row!==undefined){
    const table=list.find(t=>t.ref.id===initial.id)?.table,pos=table&&address(table,initial);
    if(pos){r.value=String(pos.row+1);c.value=String(pos.col+1);}
    else current={...initial,lost:true};
  }
  const column=el("select"),colRow=labelled(tr("树型表格列"),column);
  function showColumns(){
    const tree=current?.topicId&&list.find(t=>t.ref.id===current!.id&&t.ref.topicId===current!.topicId)?.tree;
    colRow.hidden=!tree;
    if(!tree)return;
    column.replaceChildren(new Option(tr("主题本身"),""),...tree.columns.map(c=>new Option(c.title,c.id)));
    column.value=current?.columnId??"";
  }
  column.onchange=()=>{
    const t=list[Number(select.value)];
    if(t)current=column.value&&t.tree?{...t.ref,treeRoot:t.tree.id,columnId:column.value}:t.ref;
  };
  const field=labelled(label,select);
  const box=el("div","","mi-block");box.append(search,field,cell,colRow);
  function render(){
    const q=search.value.trim().toLowerCase();
    const options=[new Option(empty,"")];
    let selected="";
    if(current){
      const index=list.findIndex(t=>!current?.lost&&t.ref.id===current?.id&&t.ref.topicId===current?.topicId&&(t.ref.row===undefined)===(current?.row===undefined));
      selected=String(index);
      options.push(new Option(index<0?tr("⚠ 已失效 · ")+current.id:list[index].name+" · "+(current.topicId??current.id),selected));
    }
    for(let i=0;options.length<102&&i<list.length;i++){
      const t=list[i];
      if(String(i)===selected||q&&!(t.name+" "+t.ref.id+" "+(t.ref.topicId??"")).toLowerCase().includes(q))continue;
      options.push(new Option(t.name+" · "+(t.ref.topicId??t.ref.id),String(i)));
    }
    select.replaceChildren(...options);select.value=selected;cell.hidden=current?.row===undefined;
  }
  if(host)box.append(btn(tr("画布点选"),()=>{
    const panel=box.closest("dialog");
    if(!panel)return;
    const scope=new AbortController(),opts={signal:scope.signal,capture:true};
    panel.classList.add("mi-picking");
    const done=()=>{scope.abort();panel.classList.remove("mi-picking");};
    panel.addEventListener("close",done,opts);
    window.addEventListener("blur",done,opts);
    window.addEventListener("keydown",e=>{
      e.stopImmediatePropagation();e.preventDefault();if(e.key==="Escape")done();
    },opts);
    window.addEventListener("pointerdown",e=>{e.stopImmediatePropagation();e.preventDefault();},opts);
    window.addEventListener("pointercancel",done,opts);
    window.addEventListener("pointerup",e=>{
      e.stopImmediatePropagation();e.preventDefault();done();
      const hit=host.hit(e);
      const index=hit&&list.findIndex(t=>t.ref.id===hit.id&&t.ref.topicId===hit.topicId);
      if(e.button!==0||!hit||index===undefined||index<0)return;
      current=list[index].ref;search.value="";render();
      select.dispatchEvent(new Event("change"));
      if(hit.row!==undefined){r.value=String(hit.row+1);c.value=String(hit.col!+1);}
    },opts);
  }));
  search.oninput=render;
  select.onchange=()=>{
    current=select.value===""?undefined:list[Number(select.value)]?.ref;
    r.value=c.value="1";cell.hidden=current?.row===undefined;showColumns();
  };
  render();showColumns();
  return {box,select,read:():Reference|undefined=>{
    if(current?.row===undefined||current.lost)return current;
    const table=list.find(t=>t.ref.id===current!.id)?.table;
    if(table)return bindCell(table,Number(r.value)-1,Number(c.value)-1);
  }};
}
