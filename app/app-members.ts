import {localized,tr} from "./i18n.ts";
import type {BoardDocument} from "../core/document.ts";
import {describeMembers} from "../features/app-inspection.ts";
import {CanvasView} from "../renderers/canvas2d/canvas.ts";
import {buildScene,groupBounds,hitTest} from "../scene/board.ts";
import {btn,choose,el,input,row} from "./interaction-ui.ts";

const roles=localized(()=>({owner:tr("主按钮"),control:tr("控件"),target:tr("数据与显示"),connector:tr("连线"),member:tr("组内其他对象")}));
type Role=keyof typeof roles;

/** Project only the package, once per open. Selection highlights use a separate overlay.
 * No live DOM controls or scripts are mounted inside a preview. */
export function memberPreview(doc:BoardDocument,id:string,ids:string[],locate:(id:string)=>void){
  const box=el("details","","mc-members");
  const title=el("summary",tr("成员预览 · ")+ids.length+tr(" 个对象"));
  box.append(title);
  let built=false;
  box.ontoggle=()=>{
    if(!box.open||built)return;
    built=true;
    try{
      const keys=new Set(ids),scene=buildScene(doc,undefined,doc.order.filter(key=>keys.has(key))),bounds=groupBounds(scene);
      if(!bounds)throw new Error(tr("没有可见成员"));
      const members=describeMembers(doc,id,ids),byId=new Map(members.map(m=>[m.id,m]));
      const geometry=new Map(scene.map(g=>[g.id,g.bounds]));
      const stage=el("div","","mc-member-stage"),canvas=el("canvas"),outline=el("div");
      const w=520,h=274,zoom=Math.min((w-28)/Math.max(1,bounds.max.x-bounds.min.x),(h-28)/Math.max(1,bounds.max.y-bounds.min.y));
      const offset={x:(w-zoom*(bounds.max.x+bounds.min.x))/2,y:(h-zoom*(bounds.max.y+bounds.min.y))/2};
      const view=new CanvasView(canvas,{background:"none",cardPlaceholders:true,overviewDetail:true});
      view.size(w,h,1);view.draw(scene,{zoom,offset});
      canvas.setAttribute("aria-label",tr("整套组件静态预览，可点选成员"));
      const list=el("div","","mc-member-list"),note=el("p"),total=el("span");
      const query=input("","search",tr("搜名称、编号或别名"));
      query.setAttribute("aria-label",tr("搜索组件成员"));
      const filters=choose({all:tr("全部"),...Object.fromEntries(Object.entries(roles).filter(([key])=>members.some(m=>m.role===key)))},"all");
      filters.setAttribute("aria-label",tr("成员分类"));
      let selected=id,limit=24;
      const jump=btn(tr("画布定位"),()=>locate(selected));
      const items=new Map<string,HTMLButtonElement>();
      function focus(key:string){
        const m=byId.get(key),b=geometry.get(key);
        if(!m)return;
        items.get(selected)?.setAttribute("aria-pressed","false");
        selected=key;items.get(key)?.setAttribute("aria-pressed","true");
        note.textContent=[m.name,m.number!==m.name?m.number:"",m.aliases?.join("、")].filter(Boolean).join(" · ");
        outline.hidden=!b;
        if(b)Object.assign(outline.style,{left:(offset.x+b.min.x*zoom)*100/w+"%",top:(offset.y+b.min.y*zoom)*100/h+"%",
          width:Math.max(1,(b.max.x-b.min.x)*zoom*100/w)+"%",height:Math.max(1,(b.max.y-b.min.y)*zoom*100/h)+"%"});
      }
      function populate(reset=true){
        if(reset)limit=24;
        const term=query.value.trim().toLowerCase();
        const results=members.filter(m=>(filters.value==="all"||m.role===filters.value)&&
          (!term||[m.id,m.name,m.number,...m.aliases??[]].some(s=>s?.toLowerCase().includes(term))));
        total.textContent=results.length+" / "+members.length;
        list.replaceChildren();items.clear();
        for(const m of results.slice(0,limit)){
          const node=btn("",()=>focus(m.id));
          node.title=m.name+" · "+m.id;
          node.append(el("span",m.name),el("small",roles[m.role as Role]));
          node.setAttribute("aria-pressed",String(m.id===selected));items.set(m.id,node);list.append(node);
        }
        if(limit<results.length)list.append(btn(tr("再看 24 项"),()=>{limit+=24;populate(false);}));
        if(!results.length)list.append(el("p",tr("没有匹配的成员")));
        if(reset&&results.length)focus(results[0].id);
      }
      query.oninput=()=>populate();filters.onchange=()=>populate();
      canvas.onclick=e=>{
        const r=canvas.getBoundingClientRect();
        const key=hitTest(scene,{x:((e.clientX-r.left)*w/r.width-offset.x)/zoom,y:((e.clientY-r.top)*h/r.height-offset.y)/zoom},2/zoom,zoom);
        if(key&&byId.has(key)){
          if(!items.has(key)){query.value="";filters.value="all";limit=members.findIndex(m=>m.id===key)+1;populate(false);}
          focus(key);items.get(key)?.scrollIntoView({block:"nearest"});
        }
      };
      stage.append(canvas,outline);
      box.append(stage,note,row(query,filters),list,row(total,jump));
      populate();
    }catch(e){box.append(el("p",(e as Error).message));}
  };
  return box;
}
