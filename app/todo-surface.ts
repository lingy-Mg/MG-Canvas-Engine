import {isCard,type BoardObject,type ShapeObject} from "../core/document.ts";
import {MAX_CARD_TITLE} from "../core/card.ts";
import {localToWorld,worldToScreen} from "../core/geometry.ts";
import {formatTodos,isTodo,parseTodos,todosFit} from "../features/todo.ts";
import {contrastInk} from "../platform/theme.ts";
import {componentGestures} from "./component-gestures.ts";
import {widgetClip,widgetClips} from "./wireframe-clip.ts";
import {panelGlyph} from "./component-glyphs.ts";
import {drawTodo,type TodoContext} from "./component-todo.ts";
import {tr} from "./i18n.ts";
import {btn,dialog,el,input,labelled,type Host} from "./interaction-ui.ts";

type TodoHost=Pick<Host,"editor"|"canvas"|"ready"|"signal"|"nativeFaces"|"covered"|"componentMenu">;
type List=ShapeObject&Pick<BoardObject,"interaction">;

// Native lists have no control, program, or external data source. When controls
// are off, also allow the original unbound lists to edit their own stored text.
export function todoSurface(host:TodoHost){
  const {editor:e,canvas,signal}=host;
  const accepts=(item:BoardObject|undefined):item is List=>{
    if(item?.kind!=="shape")return false;
    if(item.content?.kind==="todo")return true;
    const c=item.interaction;
    return !e.programmingEnabled&&!!c&&isTodo(c)&&
      Object.keys(c).every(k=>["kind","version","settings","value"].includes(k))&&
      Object.keys(c.settings??{}).every(k=>["variant","readOnly","help","limit","hideLabel"].includes(k));
  };
  const layer=el("div","","mc-layer");
  layer.setAttribute("aria-label",tr("待办清单"));
  canvas.after(layer);
  const cells=new Map<string,{node:HTMLElement;item:List;locked:boolean}>();
  const ids=new Set<string>();
  const caption=(item:List)=>((item.content?item.content.title:item.label)||tr("待办清单"));
  const text=(item:List)=>item.content?item.label:item.interaction?.value??"";
  const readOnly=(item:List)=>!!(item.content?.readOnly||item.interaction?.settings?.readOnly);
  function commit(item:List,label:string,title=caption(item),locked=readOnly(item)){
    if(e.doc.objects[item.id]!==item||!accepts(item)||e.isLocked(item.id)||e.isHidden(item.id))return false;
    let value:List;
    if(isCard(item)){
      const content={...item.content,title};
      if(locked)content.readOnly=true;else delete content.readOnly;
      value={...item,content,label};
    }else{
      const c=item.interaction!,settings={...c.settings};
      if(locked)settings.readOnly=true;else delete settings.readOnly;
      value={...item,label:title,interaction:{...c,value:label,settings}};
    }
    return e.commitEdit({label:tr("编辑待办清单"),patches:[{op:"putObject",value}]},e.generation);
  }
  function edit(id:string){
    const item=e.doc.objects[id];
    if(!accepts(item)||e.isLocked(id)||e.isHidden(id)||!e.isInEditingScope(id))return;
    const panel=dialog(host,tr("编辑待办清单"),"mi-small");
    const name=input(caption(item)),lines=el("textarea"),lock=input("","checkbox");
    name.maxLength=MAX_CARD_TITLE;
    lines.value=text(item);lines.rows=8;lock.checked=readOnly(item);
    panel.body.append(labelled(tr("清单标题"),name),labelled(tr("待办内容（每行一项）"),lines),labelled(tr("只读"),lock));
    const save=()=>{
      const value=formatTodos(parseTodos(lines.value));
      if(!todosFit(value,item.interaction?.settings?.limit))return panel.error(tr("清单过长，请缩短内容后再试"));
      if(commit(item,value,name.value.trim()||tr("待办清单"),lock.checked))panel.close();
      else panel.error(tr("画板未更新，请检查输入、锁定或隐藏状态"));
    };
    name.onkeydown=event=>{if(event.key==="Enter"&&!event.isComposing)save();};
    panel.foot.append(btn(tr("取消"),panel.close),btn(tr("保存"),save,"mi-primary"));
    name.focus();name.select();
  }
  componentGestures(host,layer,accepts,()=>{});
  function draw(root:HTMLElement,item:List,locked:boolean){
    const name=caption(item),blocked=locked||readOnly(item);
    const box=el("div","","mc-face"),title=el("span",name,"mc-label");
    title.hidden=!!item.interaction?.settings?.hideLabel;
    box.dataset.variant="todo";
    root.dataset.kind="textarea";
    root.dataset.state=blocked?"readonly":"ready";
    root.style.borderRadius=item.cornerRadius+"px";
    const plain=item.fill.toLowerCase()==="#ffffff";
    root.classList.toggle("mc-tinted",!plain);
    root.style.setProperty("--mc-fill",plain?"var(--surface)":item.fill);
    root.style.setProperty("--mc-ink",plain?"var(--text)":contrastInk(item.fill));
    root.style.setProperty("--mc-edge",plain?"var(--line)":item.stroke);
    root.style.setProperty("--mc-accent","var(--brand)");
    function named<T extends HTMLElement>(field:T,label=name){
      field.setAttribute("aria-label",label);return field;
    }
    const ctx:TodoContext={root,box,title,item,host,caption:name,blocked,named,c:item.interaction??{},value:text(item),
      submit(next){
        if(next===undefined||blocked||!host.ready())return;
        // Replace synchronously so the next keystroke reaches the new row.
        commit(item,next);
        const current=e.doc.objects[item.id],cell=cells.get(item.id);
        if(cell&&root.contains(document.activeElement)&&accepts(current)){cell.item=current;draw(root,current,e.isLocked(item.id));}
      }};
    drawTodo(ctx);
    if(blocked){
      for(const child of box.querySelectorAll<HTMLInputElement>("input,button"))child.disabled=true;
      for(const field of box.querySelectorAll("textarea"))field.readOnly=true;
    }
    const open=()=>{if(!locked){e.select(item.id);edit(item.id);}};
    title.ondblclick=open;
    const grip=el("span","","mc-grip"),gear=named(btn("",open,"mc-edit"),tr("编辑待办清单"));
    gear.tabIndex=blocked?0:-1;gear.hidden=locked;gear.title=tr("编辑待办清单")+" (F2)";gear.append(panelGlyph("pencil"));
    box.onkeydown=event=>{
      if(event.key==="F2"&&!event.isComposing){event.preventDefault();event.stopPropagation();open();}
    };
    const active=document.activeElement;
    const cursor=active instanceof HTMLTextAreaElement&&root.contains(active)?[active.selectionStart,active.selectionEnd] as const:undefined;
    root.replaceChildren(grip,box,gear);
    ctx.focusTarget?.focus({preventScroll:true});
    if(cursor&&ctx.focusTarget instanceof HTMLTextAreaElement)ctx.focusTarget.setSelectionRange(...cursor);
  }

  let generation=e.generation,doc=e.doc,enabled=e.programmingEnabled,frame=0;
  function sync(){
    frame=0;
    layer.inert=!host.ready();
    const faces=new Set<string>(),camera=e.camera,z=camera.zoom,drag=e.dragTranslation;
    const moving=drag&&new Set(drag.plan.movers.map(o=>o.id));
    const clips=widgetClips(e);
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(z>=.15)for(const id of ids){
      const item=e.doc.objects[id];
      if(!accepts(item)||e.isHidden(id)||!e.isInEditingScope(id)||host.covered(id))continue;
      const preview=drag?undefined:e.preview?.objects.get(id);
      const box=accepts(preview)?preview:item;
      const {width,height,rotation}=box,origin=localToWorld({x:0,y:0},box);
      const point=drag&&moving?.has(id)?{x:origin.x+drag.delta.x,y:origin.y+drag.delta.y}:origin;
      const at=worldToScreen(point,camera),radius=rotation?Math.hypot(width,height)*z:0;
      if(at.x-radius>w||at.y-radius>h||at.x+width*z+radius<0||at.y+height*z+radius<0)continue;
      faces.add(id);
      let cell=cells.get(id);
      const locked=e.isLocked(id);
      if(!cell){
        const node=el("div","","mc-widget");
        node.dataset.id=id;layer.append(node);cell={node,item,locked};cells.set(id,cell);
      }
      const {node}=cell;
      node.classList.toggle("selected",e.selectedIds.includes(id));
      const clip=clips.get(id);
      if(clip||node.style.clipPath)node.style.clipPath=clip?widgetClip(clip,point,rotation):"";
      node.style.width=width+"px";node.style.height=height+"px";
      node.style.transform="translate("+at.x+"px,"+at.y+"px) rotate("+rotation+"rad) scale("+z+")";
      if(!node.childElementCount||item!==cell.item||cell.locked!==locked){
        cell.item=item;cell.locked=locked;draw(node,item,locked);
      }
    }
    for(const [id,cell] of cells)if(!faces.has(id)){cell.node.remove();cells.delete(id);}
    host.nativeFaces(faces);
  }
  function refresh(){
    if(enabled!==e.programmingEnabled){enabled=e.programmingEnabled;scan();}
    if(!frame&&(ids.size||cells.size))frame=requestAnimationFrame(sync);
  }
  function scan(){
    ids.clear();
    for(const id of e.doc.order)if(accepts(e.doc.objects[id]))ids.add(id);
  }
  scan();refresh();
  const unsubscribe=e.listen(change=>{
    if(generation!==e.generation||doc!==e.doc&&!change){
      generation=e.generation;scan();
      for(const {node} of cells.values())node.remove();
      cells.clear();host.nativeFaces(new Set());
    }else if(change){
      for(const id of change.removed)ids.delete(id);
      for(const id of [...change.added,...change.updated])if(accepts(e.doc.objects[id]))ids.add(id);else ids.delete(id);
    }
    doc=e.doc;refresh();
  });
  const resize=new ResizeObserver(refresh);resize.observe(canvas);
  signal.addEventListener("abort",()=>{
    unsubscribe();resize.disconnect();cancelAnimationFrame(frame);layer.remove();
  },{once:true});
  return {refresh,edit,focus(id:string){
    if(frame){cancelAnimationFrame(frame);sync();}
    if(document.activeElement===canvas&&e.selection===id)
      cells.get(id)?.node.querySelector<HTMLTextAreaElement>(".mc-todo-add textarea")?.focus({preventScroll:true});
  }};
}
