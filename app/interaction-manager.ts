import {entries,getEntry,ownerId,topicOf,patchesFor,single} from "../features/interaction-entries.ts";
import {mapReferences} from "../core/interactions.ts";
import type {Interaction,Reference} from "../core/interactions.ts";
import {readField,controlField} from "../features/interaction-values.ts";
import {lookup} from "../features/interaction-edits.ts";
import type {Activity} from "../features/interaction-edits.ts";
import {detach,problems} from "../features/interaction-templates.ts";
import {btn,choose,dialog,el,input,kinds,labelled,names,row} from "./interaction-ui.ts";
import type {Host} from "./interaction-ui.ts";
import {targets,picker} from "./interaction-targets.ts";
import {templates} from "./interaction-library.ts";

export function manage(host:Host,traces:ReadonlyMap<string,Activity>,edit:(id?:string,seed?:Interaction)=>void,run:(id:string)=>void){
  const e=host.editor,doc=e.doc,get=lookup(doc),generation=e.generation;
  const d=dialog(host,"管理联动"),selected=new Set<string>(),incoming=new Map<string,Set<string>>();
  const query=input("","search","搜索名称、目标、别名、模板或编号"),items=el("div","","mi-block");
  const filter=choose({all:"全部状态",active:"已启用",disabled:"已停用",broken:"引用失效",auto:"自动动作",templates:"模板实例"});
  const rows=Array.from(entries(doc)).flatMap(([id,config])=>{
    const c=single(config),owner=ownerId(id);
    if(e.isHidden(owner))return [];
    const refs:Reference[]=[];
    mapReferences(c,r=>{
      refs.push(r);
      if(!r.lost){
        let src=incoming.get(r.id);
        if(!src)incoming.set(r.id,src=new Set());
        src.add(id);
      }
      return r;
    });
    const title=kinds[c.kind]+" · "+(readField(get,{id:owner,topicId:c.sourceTopic},"text")?.slice(0,60)||id);
    const bad=problems(c,get);
    const key=[title,id,c.template?.name,...Object.keys(c.aliases??{}),...refs.flatMap(r=>[r.topicId,r.id,readField(get,r,"text")?.slice(0,60)])].join(" ").toLowerCase();
    return [{id,title,c,refs,bad,key}];
  }).sort((a,b)=>(a.c.settings?.order??Infinity)-(b.c.settings?.order??Infinity));
  let page=0;
  const size=30,count=el("span"),pages=el("span");
  const prev=btn("上一页",()=>{page--;draw();}),next=btn("下一页",()=>{page++;draw();});
  const toggle=btn("选择筛选结果",()=>{for(const r of matches())selected.add(r.id);draw();});
  const matches=()=>rows.filter(({key,c,bad})=>key.includes(query.value.trim().toLowerCase())&&
      (filter.value==="all"||filter.value==="active"&&!c.disabled||filter.value==="disabled"&&c.disabled||
        filter.value==="broken"&&bad.length||filter.value==="templates"&&c.template||filter.value==="auto"&&(c.trigger||c.effects?.length)));
  const selection=()=>{
    if(!selected.size)throw new Error("请选择一个或多个控件");
    if(doc!==e.doc)throw new Error("画板已更新，请重新打开");
    if([...selected].some(id=>e.isHidden(ownerId(id))||e.isLocked(ownerId(id))))throw new Error("选中项中有锁定或隐藏的控件");
    return [...selected];
  };
  const update=(label:string,change:(c:Interaction)=>Interaction|undefined)=>{
    try{
      const ids=selection();
      const patches=patchesFor(doc,new Map(ids.map(id=>[id,change(single(getEntry(doc,id)!))])));
      if(!window.confirm(label+"，共 "+ids.length+" 项。确认后可统一撤销。"))return;
      if(!e.commitEdit({label,patches},generation))throw new Error("没有变化或控件受保护");
      d.close();
    }catch(err){d.error(err);}
  };
  function rebind(){
    try{selection();}catch(err){return d.error(err);}
    const detail=dialog(host,"批量改绑"),target=picker(targets(doc,e.hiddenIds),undefined,"新目标","请选择目标");
    const which=input("","text","留空改主目标，或填别名");
    detail.body.append(labelled("引用别名",which),target.box);
    detail.foot.append(btn("检查并改绑",()=>{
      const r=target.read(),alias=which.value.trim();
      if(!r||r.lost)return detail.error("请选择有效目标");
      detail.close();
      update("批量改绑到 "+(r.topicId??r.id),c=>{
        if(alias?!Object.hasOwn(c.aliases??{},alias):!c.target)throw new Error("所选控件缺少指定引用");
        const value=alias?{...c,aliases:{...c.aliases,[alias]:r}}:{...c,target:r};
        if(problems(value,get).length)throw new Error("新目标不支持当前字段或还有失效引用");
        return value;
      });
    },"primary"));
  }
  const locate=(r:Reference)=>{d.close();host.locate(r);};
  function draw(){
    const visible=matches();
    items.replaceChildren();
    page=Math.max(0,Math.min(page,Math.ceil(visible.length/size)-1));
    const tally=()=>{count.textContent="已选 "+selected.size;};
    tally();pages.textContent=visible.length+" 项 · "+(page+1)+"/"+Math.max(1,Math.ceil(visible.length/size));
    prev.disabled=page===0;next.disabled=(page+1)*size>=visible.length;
    for(const {id,c,title,refs,bad} of visible.slice(page*size,(page+1)*size)){
      const check=input("","checkbox");check.checked=selected.has(id);check.setAttribute("aria-label","选择 "+title);
      check.onchange=()=>{if(check.checked)selected.add(id);else selected.delete(id);tally();};
      const use=btn(title,()=>{d.close();run(id);},"mi-side");
      use.disabled=!!c.disabled||e.isLocked(ownerId(id))||["progress","display"].includes(c.kind);
      const info=el("details");
      info.append(el("summary",(bad.length?"⚠ "+bad.join("、"):c.disabled?"已停用":names[controlField(c)])+
        (c.template?" · "+c.template.name+" v"+c.template.version:"")+" · 关系与原始规则"));
      info.ontoggle=()=>{
        if(!info.open||info.childElementCount>1)return;
        const mark=traces.get(id);
        if(mark)info.append(el("p","最近计算 · "+names[mark.field]+" · "+mark.count+" 项写入 · "+mark.elapsed.toFixed(2)+" ms"));
        for(const [title,keys] of [["引用了",refs],["被引用",Array.from(incoming.get(ownerId(id))??[],key=>({id:ownerId(key),topicId:topicOf(key)}))]] as const){
          const links=row(el("small",title));
          for(const ref of keys as Reference[]){
            const link=btn(readField(get,ref,"text")?.slice(0,30)||ref.topicId||ref.id,()=>locate(ref));
            link.disabled=!!ref.lost||e.isHidden(ref.id);links.append(link);
          }
          info.append(links);
        }
        if(c.kind!=="hotspot")info.append(btn("复制并继续使用原目标",()=>{d.close();edit(undefined,c.task?{...c,task:{}}:c);}));
        info.append(el("pre",JSON.stringify(c,null,2)));
      };
      items.append(row(check,use,btn("定位",()=>locate({id:ownerId(id),topicId:topicOf(id)})),btn("配置",()=>{d.close();edit(id);})),info);
    }
    if(!visible.length)items.append(el("p","没有匹配的控件"));
  }
  d.body.append(row(query,filter),row(toggle,btn("清空选择",()=>{selected.clear();draw();}),count,pages,prev,next),items);
  d.foot.append(btn("启用",()=>update("启用控件",({disabled,...c})=>c)),btn("停用",()=>update("停用控件",c=>({...c,disabled:true}))),
    btn("改绑",rebind),btn("模板版本",()=>{try{templates(host,selection(),undefined,d.close);}catch(err){d.error(err);}}),
    btn("脱离模板",()=>update("脱离模板",detach)),btn("解除联动",()=>update("解除联动并移除独立任务数据，保留图形",()=>undefined)));
  query.oninput=filter.onchange=()=>{page=0;draw();};draw();
}
