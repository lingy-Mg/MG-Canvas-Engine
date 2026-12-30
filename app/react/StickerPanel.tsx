import {memo,useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from "react";
import type {Point} from "../../core/geometry.ts";
import {allocateId} from "../../core/id.ts";
import {emptyStickers,StickerEditError,stickerSets,ungroupedStickers,type StickerSet} from "../../features/sticker-library.ts";
import {loadStickers,saveStickers} from "../../platform/sticker-store.ts";
import {tr,language} from "../i18n.ts";
import {builtInStickers,type Sticker} from "../stickers.ts";
import type {StickerView} from "../sticker-tool.ts";
import {useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph as Icon} from "./GlyphLibrary.tsx";
import {GroupChoice,NameDialog,StickerDialog,StickerImage,type StickerActions} from "./StickerControls.tsx";
import {StickerManager} from "./StickerManager.tsx";
import {StickerUpload} from "./StickerUpload.tsx";

type Tab=StickerSet|"recent"|"favorites"|"mine";
type Dialog="upload"|"manage"|"new"|"quick"|"join";
const preference="mg-canvas:sticker-picker";
function readPreferences(){
  const fallback={tab:"faces" as Tab,group:"",words:true};
  try{
    const value=JSON.parse(localStorage.getItem(preference)??"null");
    if(value&&["recent","favorites","faces","office","study","mine"].includes(value.tab)&&
      typeof value.group==="string"&&typeof value.words==="boolean")return {tab:value.tab as Tab,group:String(value.group),words:Boolean(value.words)};
  }catch{/* Storage can be disabled for embedded editors. */}
  return fallback;
}
export function StickerPanel(){
  const view=useView(useWorkspace().stickers);
  return view?<Picker view={view}/>:null;
}

// Keep the preferred position in viewport CSS pixels. CSS handles temporary
// clipping on resize, so a smaller viewport never overwrites a saved pin.
function useStickerWindow({pin,tool}:StickerView){
  const panel=useRef<HTMLDivElement>(null),handle=useRef<HTMLHeadingElement>(null);
  const position=useRef(pin);
  useLayoutEffect(()=>{
    const node=panel.current!,grip=handle.current!;
    let drag:{id:number;x:number;y:number;before?:Point}|undefined;
    const current=()=>({x:node.offsetLeft,y:node.offsetTop});
    function move(point?:Point){
      position.current=point;
      node.style.setProperty("--st-x",point?point.x+"px":"");
      node.style.setProperty("--st-y",point?point.y+"px":"");
    }
    function cancel(event?:PointerEvent){
      if(!drag||event&&event.pointerId!==drag.id)return;
      const {id,before}=drag;
      drag=undefined;
      if(grip.hasPointerCapture(id))grip.releasePointerCapture(id);
      move(before);
    }
    const controller=new AbortController(),options={signal:controller.signal};
    grip.addEventListener("pointerdown",event=>{
      if(pin||drag||!event.isPrimary||event.button!==0)return;
      const {x,y}=current();
      grip.setPointerCapture(event.pointerId);
      grip.focus({preventScroll:true});
      drag={id:event.pointerId,x:x-event.clientX,y:y-event.clientY,before:position.current};
    },options);
    grip.addEventListener("pointermove",event=>{
      if(drag?.id===event.pointerId)move({x:drag.x+event.clientX,y:drag.y+event.clientY});
    },options);
    grip.addEventListener("pointerup",event=>{
      if(drag?.id!==event.pointerId)return;
      drag=undefined;
      if(position.current)move(current());
    },options);
    grip.addEventListener("pointercancel",cancel,options);
    grip.addEventListener("lostpointercapture",cancel,options);
    window.addEventListener("blur",()=>cancel(),options);
    grip.addEventListener("dblclick",()=>{if(!pin)move();},options);
    grip.addEventListener("keydown",event=>{
      if(pin||event.isComposing)return;
      if(event.key==="Escape"&&drag){event.stopPropagation();cancel();return;}
      if(drag)return;
      const {x,y}=current(),step=event.shiftKey?1:10;
      switch(event.key){
        case "Home":move();break;
        case "ArrowLeft":move({x:x-step,y});break;
        case "ArrowRight":move({x:x+step,y});break;
        case "ArrowUp":move({x,y:y-step});break;
        case "ArrowDown":move({x,y:y+step});break;
        default:return;
      }
      event.preventDefault();
    },options);
    move(pin??position.current);
    return ()=>controller.abort();
  },[pin]);
  const togglePin=()=>{
    const node=panel.current!;
    position.current={x:node.offsetLeft,y:node.offsetTop};
    tool.setPin(pin?undefined:position.current);
  };
  return {panel,handle,togglePin};
}

const Tile=memo(function Tile({item,tool,active,favorite,showMore}:{item:Sticker;tool:StickerView["tool"];active:boolean;favorite:boolean;showMore:(item:Sticker)=>void}){
  const press=useRef<{id:number;x:number;y:number;at:number;dragging:boolean}|undefined>(undefined);
  const skip=useRef(false);
  const {webGuest}=useWorkspace();
  const more=()=>{if(!webGuest)showMore(item);};
  return <div className="st-tile" data-sticker={item.id} onContextMenu={e=>{e.preventDefault();skip.current=true;more();}}>
    <button type="button" className="st-card" aria-pressed={active} aria-label={item.name} title={item.name}
      onPointerDown={e=>{
        if(e.button!==0||!e.isPrimary)return;
        press.current={x:e.clientX,y:e.clientY,id:e.pointerId,at:e.timeStamp,dragging:false};
        skip.current=false;e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={e=>{
        const p=press.current;
        if(!p||e.pointerId!==p.id)return;
        if(Math.hypot(e.clientX-p.x,e.clientY-p.y)>6)p.dragging=true;
        if(p.dragging){skip.current=true;tool.drag(item,e.clientX,e.clientY);}
      }}
      onLostPointerCapture={e=>{
        if(e.pointerId===press.current?.id){press.current=undefined;tool.hidePreview();}
      }}
      onPointerUp={e=>{
        const p=press.current;
        if(e.pointerId!==p?.id)return;
        press.current=undefined;
        if(p.dragging)tool.drag(item,e.clientX,e.clientY,true);
        else if(e.timeStamp-p.at>550){skip.current=true;more();}
      }}
      onClick={e=>{if(!skip.current||!e.detail)tool.choose(item);}}>
      <StickerImage item={item}/>{!item.words&&<span>{item.name}</span>}
    </button>
    {favorite&&<span className="st-fav"><Icon name="sticker-starred"/></span>}
    {!webGuest&&<button type="button" className="st-icon st-more" aria-label={item.name+" · "+tr("更多")} onClick={more}><Icon name="more"/></button>}
  </div>;
});

function Picker({view}:{view:StickerView}){
  const {webGuest}=useWorkspace();
  const {tool,armed,pin}=view;
  const {panel,handle,togglePin}=useStickerWindow(view);
  const [collapsed,setCollapsed]=useState(false);
  const [last]=useState(readPreferences);
  const [library,setLibrary]=useState(emptyStickers);
  const [tab,setTab]=useState(last.tab),[group,setGroup]=useState(last.group),[words,setWords]=useState(last.words);
  const [query,setQuery]=useState(""),[dialog,setDialog]=useState<Dialog>();
  const [selected,select]=useState<Sticker>(),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const locale=language(),presets=useMemo(()=>builtInStickers(words),[words,locale]);
  const items=useMemo(()=>new Map<string,Sticker>([...presets.map(p=>p.sticker),...library.uploads].map(s=>[s.id,s])),[presets,library.uploads]);
  const categories=useMemo(()=>new Map<string,StickerSet>(presets.map(p=>[p.sticker.id,p.group])),[presets]);
  const favorites=useMemo(()=>new Set(library.favorites),[library.favorites]);
  const showMore=useCallback((item:Sticker)=>{select(item);setError("");setDialog("quick");},[]);
  const grid=useRef<HTMLDivElement>(null);
  const current=library.groups.find(g=>g.id===group);
  const scope=current?.id??(group==="ungrouped"?group:"");
  const search=query.trim().toLowerCase();
  useLayoutEffect(()=>{
    panel.current?.querySelector<HTMLButtonElement>(".st-tabs [aria-pressed=true]")?.focus({preventScroll:true});
  },[]);
  useLayoutEffect(()=>{
    if(armed)tool.setArmed(items.get(armed.id));
  },[armed,items,tool]);
  useLayoutEffect(()=>{if(grid.current)grid.current.scrollTop=0;},[search,tab,scope]);
  useEffect(()=>{
    try{localStorage.setItem(preference,JSON.stringify({tab,group,words}));}catch{/* Session only. */}
  },[tab,group,words]);
  useEffect(()=>{
    let mounted=true;
    const reload=()=>loadStickers().then(data=>{if(mounted)setLibrary(data);},()=>{
      if(mounted)setError(tr("无法读取本机贴画库，仍可使用内置贴画"));
    });
    void reload();
    tool.onRecent=recent=>setLibrary(previous=>({...previous,recent}));
    window.addEventListener("focus",reload);
    return ()=>{mounted=false;tool.onRecent=undefined;window.removeEventListener("focus",reload);};
  },[tool]);
  const actions:StickerActions={library,items,error,busy,edit:async(action,files)=>{
    setBusy(true);setError("");
    try{
      const next=await saveStickers(action,files);
      setLibrary(next);return next;
    }catch(err){
      setError(err instanceof StickerEditError?
        err.message==="duplicate-group"?tr("分组名称已存在"):err.message==="duplicate-image"?tr("已有相同的图片"):
        err.message==="name"?tr("请填写名称"):tr("贴画库已变更，请重新打开"):
        tr("无法保存贴画库，请检查本机可用空间"));
    }finally{setBusy(false);}
  }};
  const open=(next?:Dialog)=>{setError("");setDialog(next);};
  const navigate=(key:Tab,id=group)=>{setTab(key);setGroup(id);setQuery("");open();};
  const personal=(id:string)=>navigate("mine",id);
  const cancel=<button type="button" className="st-flat" onClick={()=>tool.cancel()}>{tr("取消放置")}</button>;
  const pinLabel=pin?tr("解除固定"):tr("固定贴画窗");
  const foldLabel=collapsed?tr("展开贴画窗"):tr("收起贴画窗");
  const labels={recent:tr("最近"),favorites:tr("收藏"),faces:tr("表情"),office:tr("办公"),study:tr("学习"),mine:tr("我的")};
  function matchingStickers(){
    const match=(s:string)=>s.toLowerCase().includes(search);
    const matchingGroups=search?new Set(library.groups.filter(g=>match(g.name)).flatMap(g=>g.items)):undefined;
    return search?[...items.values()].filter(s=>match(s.name)||match(s.keywords??"")||matchingGroups?.has(s.id)||
      categories.has(s.id)&&match(labels[categories.get(s.id)!])).map(s=>s.id):
      tab==="mine"?current?.items??(scope?ungroupedStickers(library):library.uploads.map(s=>s.id)):
      tab==="recent"||tab==="favorites"?library[tab]:stickerSets[tab];
  }
  const ids=matchingStickers();
  const phrases=ids.some(id=>categories.has(id)&&categories.get(id)!=="faces");
  const empty=search?tr("没有找到贴画"):tab==="favorites"?tr("长按或右键点贴画即可收藏"):
    tab==="recent"?tr("用过的贴画会显示在这里"):tr("还没有贴画");
  function pickerDialog(){
    return <>
      {dialog==="upload"&&<StickerUpload actions={actions} target={tab==="mine"&&current?current.id:""} done={personal} close={()=>open()}/>}
      {dialog==="manage"&&<StickerManager actions={actions} initial={tab==="mine"?scope||"uploads":tab==="favorites"?tab:"presets"} close={()=>open()}/>}
      {dialog==="new"&&<NameDialog title={tr("新建分组")} busy={busy} error={error} close={()=>open()}
        accept={async name=>{const id=allocateId("album");if(await actions.edit({kind:"addGroup",id,name}))personal(id);}}/>}
      {dialog==="quick"&&selected&&<StickerDialog title={selected.name} icon="sticker" kind="prompt" busy={busy} error={error} close={()=>open()}>
        <div className="st-choice">
          <button type="button" disabled={busy} onClick={async()=>{
            if(await actions.edit({kind:"favorite",ids:[selected.id],on:!favorites.has(selected.id)}))open();
          }}><Icon name="sticker-starred"/>{favorites.has(selected.id)?tr("取消收藏"):tr("收藏")}</button>
          <button type="button" onClick={()=>open("join")}><Icon name="sticker-folder"/>{tr("加入分组")}</button>
        </div>
      </StickerDialog>}
      {dialog==="join"&&selected&&<GroupChoice actions={actions} ids={[selected.id]} done={personal} close={()=>open()}/>}
    </>;
  }
  return <>
    <div id="sticker-picker" ref={panel} data-sticker-ui="" role="region" aria-label={tr("贴画")}
      data-pinned={!!pin} data-collapsed={collapsed}
      onKeyDown={e=>{
        e.stopPropagation();
        if(e.key!=="Escape"||e.nativeEvent.isComposing||e.nativeEvent.keyCode===229)return;
        e.preventDefault();
        if(e.repeat)return;
        if(!collapsed&&query)setQuery("");
        else if(!tool.cancel())tool.focus();
      }}>
      <header>
        <h2 ref={handle} tabIndex={pin?undefined:0} title={pin?tr("解除固定后可移动"):tr("拖动或按方向键移动，双击复位")}>
          <Icon name={pin?"sticker":"sticker-grip"}/>
          {collapsed&&armed?<><StickerImage item={armed}/><span>{armed.name}</span></>:tr("贴画")}
        </h2>
        {collapsed&&armed&&cancel}
        <button type="button" className="st-icon st-pin" aria-label={pinLabel} aria-pressed={!!pin}
          title={pin?pinLabel:tr("固定位置，切换工具时保持打开")} onClick={togglePin}><Icon name="sticker-pin"/></button>
        <button type="button" className="st-icon st-fold" aria-label={foldLabel} title={foldLabel} aria-expanded={!collapsed}
          onClick={()=>setCollapsed(!collapsed)}><Icon name="chevron"/></button>
        <button type="button" className="st-icon" aria-label={tr("关闭")} title={tr("关闭")} onClick={()=>tool.close()}><Icon name="close"/></button>
      </header>
      <div className="st-search">
        <label><Icon name="search"/><input type="search" value={query} placeholder={tr("搜索贴画或分组")}
          aria-label={tr("搜索贴画或分组")} onChange={e=>setQuery(e.target.value)}/></label>
        {!webGuest&&<><button type="button" onClick={()=>open("upload")}><Icon name="upload"/>{tr("上传")}</button>
        <button type="button" onClick={()=>open("manage")}><Icon name="sticker-manage"/>{tr("管理")}</button></>}
      </div>
      <div className="st-tabs" role="group" aria-label={tr("贴画分类")}>
        {(Object.keys(labels) as Tab[]).map(key=><button key={key} type="button" aria-pressed={!search&&key===tab}
          onClick={()=>navigate(key)}>
          {key==="recent"&&<Icon name="history"/>}{key==="favorites"&&<Icon name="sticker-starred"/>}{labels[key]}
        </button>)}
      </div>
      {!search&&tab==="mine"&&<div className="st-destination">
        <select aria-label={tr("我的分组")} value={scope} onChange={e=>setGroup(e.target.value)}>
          <option value="">{tr("我上传的")}</option><option value="ungrouped">{tr("未分组")}</option>
          {library.groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
        <button className="st-flat" type="button" onClick={()=>open("new")}><Icon name="plus"/>{tr("新建分组")}</button>
      </div>}
      {error&&!dialog&&<p className="st-error" role="alert">{error}</p>}
      <div className="st-grid" ref={grid}>
        {ids.map(id=>{
          const item=items.get(id);
          return item&&<Tile key={id} item={item} tool={tool} active={id===armed?.id} favorite={favorites.has(id)} showMore={showMore}/>;
        })}
        {!ids.length&&<div className="st-empty">{empty}
          {!webGuest&&!search&&tab==="mine"&&<button className="st-flat" type="button" onClick={()=>open("upload")}><Icon name="upload"/>{tr("上传贴画")}</button>}
        </div>}
      </div>
      <footer>
        {armed?<><div className="st-current" role="status"><StickerImage item={armed}/><span>{armed.name}</span></div>{!collapsed&&cancel}</>:
          <span>{tr("点选后再点画布，或直接拖入")}</span>}
        {phrases&&<label><input type="checkbox" checked={words} onChange={()=>setWords(!words)}/>{tr("带文字")}</label>}
      </footer>
    </div>
    {pickerDialog()}
  </>;
}
