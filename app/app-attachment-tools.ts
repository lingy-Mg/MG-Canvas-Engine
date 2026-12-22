import {tr} from "./i18n.ts";
import type {BoardDocument} from "../core/document.ts";
import type {Point} from "../core/geometry.ts";
import type {Component} from "../features/components.ts";
import {attachmentGroup,attachmentPreview,editAttachment,inspectAttachments,mountable,newAttachmentFilter} from "../features/app-attachments.ts";
import {describeMembers} from "../features/app-inspection.ts";
import {CanvasView} from "../renderers/canvas2d/canvas.ts";
import {buildScene,groupBounds} from "../scene/board.ts";
import {btn,dialog,el,input,labelled,row,type Host} from "./interaction-ui.ts";

type Report=ReturnType<typeof inspectAttachments>;
type Attachment=Report["attachments"][number];
const round=(v:number)=>Number(v.toFixed(2));

/** Two stationary source views and a sampled projection. Never hit-test the board
 * or write its objects during pointer movement. */
function stage(title:string,bitmap:Host["componentBitmap"]){
  const root=el("div","","mc-attach-stage"),canvas=el("canvas"),marker=el("i");
  canvas.setAttribute("aria-label",title);
  marker.hidden=true;marker.setAttribute("aria-hidden","true");root.append(canvas,marker);
  const w=640,h=464,view=new CanvasView(canvas,{background:"none",cardPlaceholders:true,overviewDetail:true});
  view.size(w,h,1);
  let offset={x:0,y:0},zoom=1,center={x:0,y:0};
  function mark(p?:Point){
    marker.hidden=!p;
    if(p)Object.assign(marker.style,{left:(offset.x+zoom*p.x)*100/w+"%",top:(offset.y+zoom*p.y)*100/h+"%"});
  }
  function draw(scene:ReturnType<typeof buildScene>,p?:Point){
    const bounds=groupBounds(scene);
    if(bounds){
      const {min,max}=bounds;
      center={x:(min.x+max.x)/2,y:(min.y+max.y)/2};
      const x1=Math.min(min.x,p?.x??min.x),x2=Math.max(max.x,p?.x??max.x);
      const y1=Math.min(min.y,p?.y??min.y),y2=Math.max(max.y,p?.y??max.y);
      zoom=Math.min((w-84)/Math.max(1,x2-x1),(h-84)/Math.max(1,y2-y1));
      offset={x:(w-zoom*(x1+x2))/2,y:(h-zoom*(y1+y2))/2};
    }
    view.draw(scene,{zoom,offset},[],undefined,bitmap);mark(p);
  }
  function position(e:PointerEvent){
    const r=canvas.getBoundingClientRect();
    return {x:((e.clientX-r.left)*w/r.width-offset.x)/zoom,y:((e.clientY-r.top)*h/r.height-offset.y)/zoom};
  }
  return {root,draw,mark,position,center:()=>center};
}

function picker(title:string,doc:BoardDocument,changed:()=>void,update:()=>void,
                geometry:(id:string)=>readonly string[],bitmap:Host["componentBitmap"]){
  const select=el("select"),x=input("","number"),y=input("","number"),panel=el("section");
  for(const field of [x,y]){
    field.step="any";field.min="-100000";field.max="100000";
    field.oninput=()=>{update();plot.mark(point());};
    field.onchange=()=>draw();
  }
  const plot=stage(title,bitmap),origin=btn(tr("原点"),()=>set(0,0)),middle=btn(tr("居中"),()=>{move(plot.center());draw();});
  let at:Point={x:0,y:0},drag:{id:number;x:string;y:string}|undefined;
  const value=()=>({x:x.valueAsNumber,y:y.valueAsNumber});
  const point=()=>Number.isFinite(x.valueAsNumber)&&Number.isFinite(y.valueAsNumber)?
    {x:at.x+x.valueAsNumber,y:at.y+y.valueAsNumber}:undefined;
  function set(a:number|null,b:number|null){
    x.value=a===null?"":String(a);y.value=b===null?"":String(b);
    draw();update();
  }
  function move(p:Point){
    x.value=String(round(p.x-at.x));y.value=String(round(p.y-at.y));
    plot.mark(point());update();
  }
  function draw(){
    const key=select.value,o=doc.objects[key];
    if(!mountable(o)){plot.draw([]);return;}
    at=o.at;
    plot.draw(buildScene(doc,undefined,geometry(key)),point());
  }
  function lock(readonly:boolean,fixed=false){
    select.disabled=readonly||fixed;
    x.disabled=y.disabled=origin.disabled=middle.disabled=readonly;
    plot.root.classList.toggle("mc-pick",!readonly);
  }
  plot.root.onpointerdown=e=>{
    if(x.disabled||e.button!==0||drag)return;
    e.preventDefault();
    drag={id:e.pointerId,x:x.value,y:y.value};
    plot.root.setPointerCapture(e.pointerId);move(plot.position(e));
  };
  plot.root.onpointermove=e=>{if(drag?.id===e.pointerId)move(plot.position(e));};
  plot.root.onpointerup=e=>{if(drag?.id===e.pointerId){drag=undefined;move(plot.position(e));draw();}};
  plot.root.onlostpointercapture=e=>{
    if(drag?.id===e.pointerId){
      x.value=drag.x;y.value=drag.y;drag=undefined;draw();update();
    }
  };
  select.onchange=changed;
  panel.append(labelled(title,select),plot.root,row(labelled(title+" X",x),labelled(title+" Y",y)),row(origin,middle));
  return {panel,select,value,set,lock};
}

function open(host:Host,item:Component,hasDraft:()=>boolean,available:(key:string)=>boolean,report:Report){
  const e=host.editor,doc=e.doc,generation=e.generation,{id}=item;
  const {body,message,foot,close,signal,panel,error}=dialog(host,tr("编辑挂点"),"mc-attachments");
  const {attachments,linked,members}=report;
  const canAttach=newAttachmentFilter(doc,id,available);
  const list=el("select"),all=input("","checkbox"),filter=input("","search",tr("名称、编号或别名"));
  const note=el("p"),current=el("small"),time=input("0","range"),status=el("p");
  const geometry=(key:string)=>attachmentGroup(doc,key).filter(k=>mountable(doc.objects[k])&&available(k));
  const parent=picker(tr("主体挂点"),doc,chooseMember,update,geometry,host.componentBitmap);
  const child=picker(tr("子件锚点"),doc,chooseMember,update,geometry,host.componentBitmap);
  const combined=stage(tr("组合效果"),host.componentBitmap),preview=el("section","","mc-attach-result");
  time.min="0";time.step="any";time.setAttribute("aria-label",tr("预览时间"));
  const slider=row(time,current);
  preview.append(el("h3",tr("组合效果")),combined.root,slider,status);
  const grid=el("div","","mc-attach-grid");
  grid.append(parent.panel,child.panel,preview);
  const create=btn(tr("新建挂点"),()=>select(-1)),remove=btn(tr("移除挂点"),()=>commit(true),"mc-attach-remove");
  const save=btn(tr("保存挂点"),()=>commit(false),"primary");
  const scope=el("label","","mc-attach-scope");scope.append(all,tr("全部图形"));
  filter.setAttribute("aria-label",tr("搜索可用图形"));
  body.append(row(labelled(tr("挂点"),list),create),row(filter,scope),grid,note);
  foot.append(remove,btn(tr("取消"),close),save);
  let active:Attachment|undefined,choices=members,raf=0,player:ReturnType<typeof attachmentPreview>|undefined;
  let index:ReturnType<typeof describeMembers>=[],names=new Map<string,string>();
  const name=(key:string)=>names.get(key)??key;
  let expanded:string[]|undefined,projectionIds:string[]=[];
  function populate(p=parent.select.value,c=child.select.value){
    if(all.checked&&!expanded)expanded=doc.order.filter(k=>mountable(doc.objects[k])&&available(k));
    const ids=all.checked?expanded!:members;
    if(choices!==ids||!index.length){
      choices=ids;
      index=describeMembers(doc,id,choices).sort((a,b)=>Number(!!b.aliases)-Number(!!a.aliases));
      names=new Map(index.map(m=>[m.id,[m.aliases?.join("、"),m.name,m.number!==m.name?m.number:""].filter(Boolean).join(" · ")]));
    }
    const term=filter.value.trim().toLowerCase();
    const candidates=index.filter(m=>!term||[name(m.id),m.id].some(s=>s.toLowerCase().includes(term)));
    filter.title=tr("匹配 ")+candidates.length+tr(" 个，最多列出前 150 项");
    for(const [picker,key] of [[parent,p],[child,c]] as const){
      const allowed=(k:string)=>picker!==child||!!active||canAttach(k);
      const values=new Set(candidates.filter(m=>allowed(m.id)).slice(0,150).map(m=>m.id));
      if(key&&names.has(key)&&allowed(key))values.add(key);
      picker.select.replaceChildren(...Array.from(values,k=>new Option(name(k),k)));
      if(!values.size)picker.select.add(new Option(tr("暂无可用图形"),""));
      if(values.has(key))picker.select.value=key;
    }
  }
  function op(){
    const {x,y}=parent.value(),anchor=child.value();
    return {id,child:child.select.value,parent:parent.select.value,line:active?.line,x,y,anchorX:anchor.x,anchorY:anchor.y};
  }
  function commit(deleting:boolean){
    try{
      if(generation!==e.generation||doc!==e.doc||hasDraft()||e.busy)throw new Error(tr("画板或脚本已更改，请重新打开挂点编辑器"));
      const {patches}=editAttachment(doc,deleting?{id,child:active?.child,line:active?.line,remove:true}:op(),available);
      const label=deleting?tr("移除挂点"):active?tr("编辑挂点"):tr("新建挂点");
      if(patches.length&&!e.commitEdit({label,patches},generation,[id]))throw new Error(tr("未能保存挂点，请重新打开"));
      close();if(patches.length)host.notify(label+tr("成功"),true);
    }catch(err){error(err);}
  }
  function sample(){
    if(!player)return;
    try{
      const t=time.valueAsNumber;
      current.textContent=t.toFixed(2)+" s";
      const {frame,point}=player.sample(t);
      const visible=projectionIds.filter(k=>!frame.hidden.has(k));
      combined.draw(buildScene(doc,{objects:frame.objects},visible),point);
      status.textContent=!point?tr("当前时刻未触发此挂点。"):frame.hidden.has(child.select.value)?tr("此时子件已隐藏。"):tr("两点在这里重合。");
      message.textContent="";
    }catch(err){combined.draw([]);status.textContent="";error(err);save.disabled=true;}
  }
  function update(){
    save.disabled=true;
    if(raf)return;
    raf=requestAnimationFrame(()=>{
      raf=0;
      if(!panel.open)return;
      try{
        player=undefined;
        if(!child.select.value||!parent.select.value)throw new Error(all.checked?tr("需要两个可编辑图形，子件不能已有变换。"):tr("请选择「全部图形」寻找还未设置变换的子件。"));
        const readonly=linked||active&&!active.editable;
        const ids=new Set([parent,child].flatMap(o=>geometry(o.select.value)));
        projectionIds=doc.order.filter(k=>ids.has(k));
        player=attachmentPreview(doc,id,child.select.value,available,readonly?undefined:op());
        time.max=String(player.duration);slider.hidden=!player.duration;
        save.disabled=!!readonly;
        sample();
      }catch(err){combined.draw([]);slider.hidden=true;status.textContent="";error(err);}
    });
  }
  function chooseMember(){
    for(const view of [parent,child]){
      const {x,y}=view.value();view.set(x,y);
    }
  }
  function select(i:number){
    active=attachments[i];list.value=String(i);
    const readonly=linked||!!active&&!active.editable;
    const p=active?.parent??index[0]?.id??"";
    const c=active?.child??index.find(m=>m.id!==p&&canAttach(m.id)&&!attachmentGroup(doc,m.id).includes(p))?.id??"";
    populate(p,c);
    parent.lock(readonly);child.lock(readonly,!!active);
    parent.set(active?active.x:0,active?active.y:0);
    child.set(active?active.anchorX:0,active?active.anchorY:0);
    remove.hidden=!active;remove.disabled=readonly;
    create.hidden=linked||!attachments.length;
    note.textContent=active?.reason??(linked?tr("请在原件上编辑，或先转为独立脚本。"):
      tr("在左右两幅原图上点选或拖动标记。坐标从各自原点算起，向右、向下为正。")+
      (active&&(active.angle===null||active.scale===null)?tr(" 保留脚本中的动态缩放和旋转。"):""));
  }
  all.checked=members.length<2;
  populate();
  for(const [i,a] of attachments.entries())list.add(new Option(name(a.child)+" → "+name(a.parent)+" · "+tr("第 {n} 行").replace("{n}",String(a.line)),String(i)));
  if(!linked||!attachments.length)list.add(new Option(linked?tr("暂无挂点"):tr("新建挂点"),"-1"));
  list.onchange=()=>select(Number(list.value));
  filter.oninput=()=>populate();
  all.onchange=()=>{
    filter.value="";
    if(!all.checked&&[parent,child].some(view=>view.select.value&&!members.includes(view.select.value))){
      all.checked=true;error(new Error(tr("当前所选图形不在应用中，请先选择应用成员。")));return;
    }
    populate();chooseMember();
  };
  time.oninput=sample;
  signal.addEventListener("abort",()=>cancelAnimationFrame(raf),{once:true});
  select(attachments.length?0:-1);
}

export function attachmentTools(host:Host,item:Component,hasDraft:()=>boolean){
  const e=host.editor,available=(id:string)=>!!e.doc.objects[id]&&!e.isLocked(id)&&!e.isHidden(id)&&!host.covered(id);
  return btn(tr("编辑挂点"),()=>{
    try{
      if(hasDraft())throw new Error(tr("请先保存正在编辑的脚本"));
      if(e.busy||e.doc.objects[item.id]!==item)throw new Error(tr("组件已变更，请重新选择"));
      open(host,item,hasDraft,available,inspectAttachments(e.doc,item.id,available));
    }catch(err){host.notify((err as Error).message,true);}
  },"mc-attach-open");
}
