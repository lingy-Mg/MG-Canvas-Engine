import {localized,tr} from "./i18n.ts";
import type {BoardDocument,Id,ShapeObject} from "../core/document.ts";
import {nodePaint,planNodeChange,validNodePaint,type NodePaint} from "../features/flow-node-style.ts";
import {diagramInk} from "../platform/theme.ts";
import type {EditorSession} from "../session/editor.ts";
import type {LiveProperties} from "./property-draft.ts";

const key="mgcanvas.node-paints.v1";
const palette:readonly [string,NodePaint][]=localized(()=>([
  [tr("浅蓝"),{fill:"#deebff",stroke:"#5084dc",strokeWidth:1.5,cornerRadius:8,keepFill:true}],
  [tr("薄荷"),{fill:"#d2f3e7",stroke:"#36987e",strokeWidth:1.5,cornerRadius:8,keepFill:true}],
  [tr("琥珀"),{fill:"#ffecd0",stroke:"#d28a32",strokeWidth:1.5,cornerRadius:8,keepFill:true}],
  [tr("玫瑰"),{fill:"#ffe1e5",stroke:"#d56a79",strokeWidth:1.5,cornerRadius:8,keepFill:true}],
  [tr("藤紫"),{fill:"#ebe2ff",stroke:"#9874d8",strokeWidth:1.5,cornerRadius:8,keepFill:true}],
  [tr("线框"),{fill:"transparent",stroke:"#8592a8",strokeWidth:1.5,cornerRadius:8,keepFill:false}],
]));
function readPaints():NodePaint[]{
  try{
    const value=JSON.parse(localStorage.getItem(key)??"[]");
    return Array.isArray(value)?value.filter(validNodePaint).map(({fill,stroke,strokeWidth,cornerRadius,keepFill,linePattern})=>
      ({fill,stroke,strokeWidth,cornerRadius,keepFill,linePattern})):[];
  }catch{return [];}
}
function matches(item:ShapeObject,p:NodePaint,builtin=false){
  const current=nodePaint(item);
  return current.fill.toLowerCase()===p.fill.toLowerCase()&&current.stroke.toLowerCase()===p.stroke.toLowerCase()&&
    current.strokeWidth===p.strokeWidth&&current.keepFill===p.keepFill&&(builtin||(current.linePattern??"solid")===(p.linePattern??"solid"))&&
    (builtin&&(item.cornerRadius===0||item.cornerRadius===Math.min(item.width,item.height)/2)||
      item.shape!=="rect"||p.cornerRadius===undefined||item.cornerRadius===p.cornerRadius);
}

/** Saved paints are local UI preferences. Reapplying a preset copies values, never references a library entry. */
export function nodePresets(grid:HTMLElement,live:LiveProperties,editor:EditorSession,ids:readonly Id[]){
  const tray=document.createElement("div"),save=document.createElement("button"),notice=document.createElement("span");
  tray.className="node-presets";tray.setAttribute("role","group");tray.setAttribute("aria-label",tr("节点样式预设"));
  save.type="button";save.className="save-paint";save.textContent=tr("＋ 保存当前");save.title=tr("把当前填充、描边和圆角保存到本机");
  grid.previousElementSibling!.append(save);grid.append(tray,notice);notice.setAttribute("role","status");notice.className="preset-notice";
  const selected=(d:BoardDocument)=>ids.map(id=>d.objects[id] as ShapeObject);
  const buttons=new Map<HTMLButtonElement,NodePaint>();
  let saved=readPaints();
  function sync(){
    const nodes=selected(editor.doc),first=nodePaint(nodes[0]);
    let exists=false;
    for(const [button,paint] of buttons){
      const active=nodes.every(item=>matches(item,paint,palette.some(([,p])=>p===paint)));
      if(active&&nodes.every(item=>matches(item,paint)))exists=true;
      button.setAttribute("aria-pressed",String(active));
    }
    save.disabled=exists||!validNodePaint(first)||!nodes.every(item=>matches(item,first));
    save.title=exists?tr("该样式已在预设中"):save.disabled?tr("请先统一节点外观"):tr("把当前填充、描边和圆角保存到本机");
  }
  function change(next:NodePaint[]){
    try{localStorage.setItem(key,JSON.stringify(next));}
    catch{notice.textContent=tr("无法写入本机预设，请检查存储空间。");return;}
    notice.textContent="";saved=next;render();sync();
  }
  function render(){
    tray.replaceChildren();buttons.clear();
    function tile(label:string,p:NodePaint,index?:number){
      const slot=document.createElement("div"),button=document.createElement("button");
      slot.className="node-preset-slot";button.type="button";button.className="node-preset";
      button.setAttribute("aria-label",label);button.title=label+" · "+p.fill+" / "+p.stroke;
      const sample=document.createElement("span");sample.textContent=label;
      sample.style.backgroundColor=p.fill;sample.style.borderColor=p.stroke;
      if(p.linePattern==="dashed")sample.style.borderStyle="dashed";
      sample.style.borderWidth=Math.min(4,p.strokeWidth)+"px";sample.style.borderRadius=Math.min(16,p.cornerRadius??5)+"px";
      if(p.fill!=="transparent")sample.style.color=diagramInk(p.fill,"light");
      button.append(sample);slot.append(button);tray.append(slot);buttons.set(button,p);
      button.onclick=()=>live.write(button,tr("应用节点样式"),d=>
        planNodeChange(d,ids,index===undefined?{...p,preserveShape:true}:{...p,linePattern:p.linePattern??"solid"}),false);
      if(index!==undefined){
        const remove=document.createElement("button");remove.type="button";remove.className="delete-paint";
        remove.textContent="×";remove.title=tr("删除预设 ")+label;remove.setAttribute("aria-label",remove.title);
        remove.onclick=()=>{change(saved.filter((_,i)=>i!==index));tray.querySelector("button")?.focus();};
        slot.append(remove);
      }
    }
    for(const [name,paint] of palette)tile(name,paint);
    saved.forEach((paint,i)=>tile(tr("样式 ")+(i+1),paint,i));
  }
  save.onclick=()=>{
    if(!live.current()||save.disabled)return;
    change([...saved,nodePaint(selected(editor.doc)[0])]);
    tray.querySelector<HTMLButtonElement>(".node-preset-slot:last-child .node-preset")?.focus();
  };
  render();live.watch(sync);
}
