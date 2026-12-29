import {useMemo,useRef,useState,type DragEvent} from "react";
import {allocateId} from "../../core/id.ts";
import {presetIds,ungroupedStickers,type StickerEdit,type StickerGroup} from "../../features/sticker-library.ts";
import {tr} from "../i18n.ts";
import {HeaderGlyph as Icon} from "./GlyphLibrary.tsx";
import {GroupChoice,NameDialog,StickerDialog,StickerImage,type StickerActions} from "./StickerControls.tsx";
import {StickerUpload} from "./StickerUpload.tsx";

type Modal="upload"|"replace"|"name"|"new"|"group"|"rename"|"deleteGroup"|"join"|"move"|"actions"|"delete";
type Drag={kind:"group"|"item";id:string};
function afterMove(ids:string[],id:string,target:string){
  const index=ids.indexOf(target);
  return ids[ids.indexOf(id)<index?index+1:index];
}
export function StickerManager({actions,initial,close}:{actions:StickerActions;initial:string;close:()=>void}){
  const {library,items,busy,edit,error}=actions;
  const [scope,setScope]=useState(initial),[selected,select]=useState<string[]>([]),[query,search]=useState("");
  const [modal,setModal]=useState<Modal>(),[over,setOver]=useState("");
  const drag=useRef<Drag|undefined>(undefined);
  const chosen=useMemo(()=>new Set(selected),[selected]);
  const favoriteIds=useMemo(()=>new Set(library.favorites),[library.favorites]);
  const filters=[
    {id:"presets",name:tr("内置贴画"),icon:"sticker",items:presetIds},
    {id:"uploads",name:tr("我上传的"),icon:"upload",items:library.uploads.map(s=>s.id)},
    {id:"favorites",name:tr("收藏"),icon:"sticker-starred",items:library.favorites},
    {id:"ungrouped",name:tr("未分组"),icon:"sticker-folder",items:ungroupedStickers(library)},
  ];
  const term=query.toLowerCase().trim();
  const group=term?undefined:library.groups.find(g=>g.id===scope);
  const match=(s:string)=>s.toLowerCase().includes(term);
  const matches=term&&new Set(library.groups.filter(g=>match(g.name)).flatMap(g=>g.items));
  const current=matches?{name:tr("搜索结果"),items:[...items.values()].filter(s=>matches.has(s.id)||match(s.name)||match(s.keywords??"")).map(s=>s.id)}:
    group??filters.find(f=>f.id===scope)??filters[1];
  const ids=current.items;
  const single=selected.length===1?library.uploads.find(s=>s.id===selected[0]):undefined;
  const favorites=selected.every(id=>favoriteIds.has(id));
  const own=scope==="uploads"&&!term&&selected.every(id=>items.get(id)?.hash);
  const affected=modal==="delete"?library.groups.filter(g=>g.items.some(id=>chosen.has(id))).map(g=>g.name):[];
  const dismiss=()=>setModal(undefined);
  function navigate(to:string){
    select([]);search("");setScope(to);dismiss();
  }
  async function apply(change:StickerEdit,to?:string){
    if(busy||!await edit(change))return;
    if(to)navigate(to);else{select([]);dismiss();}
  }
  function start(e:DragEvent,value:Drag){
    if(busy){e.preventDefault();return;}
    drag.current=value;e.dataTransfer.effectAllowed="copyMove";
    e.dataTransfer.setData("application/x-mg-sticker",value.id);
  }
  function finish(){drag.current=undefined;setOver("");}
  function hover(e:DragEvent,id:string,folder=false){
    const source=drag.current;
    if(!source||(!folder&&(!group||source.kind==="group")))return;
    e.preventDefault();e.dataTransfer.dropEffect=folder&&source.kind==="item"?"copy":"move";
    setOver(id);
  }
  function drop(e:DragEvent,target:string,folder=false){
    e.preventDefault();
    const source=drag.current;
    finish();
    if(!source||busy||source.id===target)return;
    if(source.kind==="group"){
      if(folder)void apply({kind:"sortGroup",id:source.id,before:afterMove(library.groups.map(g=>g.id),source.id,target)});
    }else if(folder){
      void apply({kind:"join",group:target,ids:selected.includes(source.id)?selected:[source.id]},target);
    }else if(group){
      void apply({kind:"sort",group:scope,id:source.id,before:afterMove(group.items,source.id,target)});
    }
  }
  const openGroup=(g:StickerGroup)=>{navigate(g.id);setModal("group");};
  const tools=<><label className="st-find"><Icon name="search"/><input type="search" value={query}
    placeholder={tr("搜索贴画或分组")} aria-label={tr("搜索贴画或分组")} onChange={e=>{search(e.target.value);select([]);}}/></label>
    <button type="button" onClick={()=>setModal("upload")}><Icon name="upload"/>{tr("上传")}</button></>;
  function actionMenu(){
    return <>
      {modal==="group"&&group&&<StickerDialog kind="prompt" title={group.name} icon="sticker-folder" close={dismiss} busy={busy} error={error}>
        <div className="st-choice">
          <button type="button" onClick={()=>setModal("rename")}><Icon name="edit"/>{tr("重命名")}</button>
          <button type="button" disabled={busy||library.groups[0]===group} onClick={()=>apply({kind:"sortGroup",id:scope,before:library.groups[0]?.id})}>
            <Icon name="sticker-up"/>{tr("移到最前")}
          </button>
          <button type="button" className="st-danger" onClick={()=>setModal("deleteGroup")}><Icon name="sticker-trash"/>{tr("删除分组")}</button>
        </div>
      </StickerDialog>}
      {modal==="actions"&&<StickerDialog kind="prompt" title={tr("更多操作")} icon="sticker" close={dismiss} busy={busy} error={error}>
        <div className="st-choice">
          <button type="button" disabled={busy} onClick={()=>apply({kind:"favorite",ids:selected,on:!favorites})}>
            <Icon name="sticker-starred"/>{favorites?tr("取消收藏"):tr("收藏")}</button>
          {group&&selected.length===1&&<button type="button" disabled={busy||selected[0]===group.items[0]}
            onClick={()=>apply({kind:"sort",id:selected[0],group:scope,before:group.items[0]})}><Icon name="sticker-up"/>{tr("移到最前")}</button>}
          {single&&<>
            <button type="button" onClick={()=>setModal("name")}><Icon name="edit"/>{tr("重命名")}</button>
            <button type="button" onClick={()=>setModal("replace")}><Icon name="image"/>{tr("替换贴画")}</button>
          </>}
          {own&&<button type="button" className="st-danger" onClick={()=>setModal("delete")}><Icon name="sticker-trash"/>{tr("删除贴画")}</button>}
        </div>
      </StickerDialog>}
    </>;
  }
  function editDialog(){
    return <>
      {(modal==="new"||modal==="rename"||modal==="name")&&<NameDialog busy={busy} error={error} close={dismiss}
        title={modal==="new"?tr("新建分组"):modal==="rename"?tr("重命名分组"):tr("重命名")}
        initial={modal==="new"?"":modal==="name"?single?.name:current.name}
        accept={name=>{
          const id=modal==="new"?allocateId("album"):scope;
          void apply(modal==="name"?{kind:"rename",id:selected[0],name}:{kind:modal==="new"?"addGroup":"nameGroup",id,name},id);
        }}/>}
      {(modal==="delete"||modal==="deleteGroup")&&<StickerDialog kind="prompt" title={modal==="delete"?tr("删除贴画"):tr("删除分组")}
        icon="sticker-trash" close={dismiss} busy={busy} error={error}>
        <p>{modal==="deleteGroup"?tr("删除「{name}」后，上传的贴画仍会保留。").replace("{name}",()=>current.name):
          tr("从本机贴画库和所有分组中删除所选贴画？已放置的图片保持不变。")}</p>
        {affected.length>0&&<p className="st-muted">{tr("涉及分组")} · {affected.join("、")}</p>}
        <footer>
          <button type="button" onClick={dismiss}>{tr("取消")}</button>
          <button type="button" disabled={busy} className="st-danger" onClick={()=>modal==="delete"?
            apply({kind:"delete",ids:selected}):apply({kind:"deleteGroup",id:scope},"uploads")}>{tr("删除")}</button>
        </footer>
      </StickerDialog>}
      {(modal==="join"||modal==="move")&&<GroupChoice actions={actions} ids={selected} from={modal==="move"?scope:undefined} close={dismiss} done={navigate}/>}
      {(modal==="upload"||modal==="replace")&&<StickerUpload actions={actions} target={group?.id??""} replace={modal==="replace"?single:undefined}
        done={id=>navigate(modal==="replace"?scope:id||"uploads")} close={dismiss}/>}
    </>;
  }
  return <StickerDialog kind="manager" title={tr("管理贴画")} tools={tools} icon="sticker-manage" close={close} busy={busy} error={!modal?error:""}>
    <div className="st-manage">
      <aside>
        {filters.map(f=><button type="button" key={f.id} aria-pressed={!term&&f.id===scope} onClick={()=>navigate(f.id)}>
          <Icon name={f.icon}/>{f.name}<small>{f.items.length}</small>
        </button>)}
        <div className="st-heading"><b>{tr("我的分组")}</b>
          <button type="button" className="st-flat" aria-label={tr("新建分组")} onClick={()=>setModal("new")}><Icon name="plus"/>{tr("新建")}</button>
        </div>
        {library.groups.map(g=><div className="st-folder" key={g.id} data-over={over===g.id} data-active={g===group}
          draggable onDragStart={e=>start(e,{kind:"group",id:g.id})} onDragEnd={finish}
          onDragOver={e=>hover(e,g.id,true)} onDrop={e=>drop(e,g.id,true)}>
          <button type="button" aria-pressed={g===group} title={g.name} onClick={()=>navigate(g.id)}>
            <Icon name="sticker-grip"/><span>{g.name}</span>
          </button>
          <button type="button" className="st-icon" aria-label={g.name+" · "+tr("更多")} onClick={()=>openGroup(g)}><Icon name="more"/></button>
        </div>)}
      </aside>
      <div className="st-contents">
        <div className="st-heading">
          <strong title={current.name}>{current.name}</strong>
          {group&&<button type="button" className="st-icon" aria-label={tr("重命名分组")} onClick={()=>setModal("rename")}><Icon name="edit"/></button>}
          <small>{tr("{count} 张").replace("{count}",String(ids.length))}</small>
          <label><input type="checkbox" checked={!!ids.length&&ids.length===selected.length} disabled={!ids.length}
            ref={n=>{if(n)n.indeterminate=!!selected.length&&selected.length<ids.length;}}
            onChange={e=>select(e.target.checked?[...ids]:[])}/>{tr("全选")}</label>
        </div>
        <div className="st-scroll" key={scope}>
          <div className="st-grid">
            {ids.map(id=>{
              const item=items.get(id),checked=chosen.has(id);
              return item&&<label className="st-pick" key={id} data-over={over===id} data-active={checked} title={item.name}
                draggable onDragStart={e=>start(e,{kind:"item",id})} onDragEnd={finish}
                onDragOver={e=>hover(e,id)} onDrop={e=>drop(e,id)}>
                <input type="checkbox" checked={checked} disabled={busy} onChange={()=>select(checked?selected.filter(k=>k!==id):[...selected,id])}/>
                <StickerImage item={item}/><span>{item.name}</span>
              </label>;
            })}
            {!ids.length&&<div className="st-empty">{query?tr("没有找到贴画"):tr("还没有贴画")}</div>}
          </div>
          {!!ids.length&&<small className="st-hint"><Icon name="sticker-grip"/>{group?tr("拖动可排序，拖到左侧分组可加入该组"):tr("选择贴画加入分组，或拖到左侧分组")}</small>}
        </div>
        <footer>
          {selected.length?<><b>{tr("已选 {count} 张").replace("{count}",String(selected.length))}</b>
            <button type="button" className="st-icon" aria-label={tr("更多操作")} onClick={()=>setModal("actions")}><Icon name="more"/></button>
            <button type="button" disabled={busy} onClick={()=>setModal("join")}><Icon name="sticker-folder"/>{tr("加入分组")}</button>
            {group&&<>
              <button type="button" disabled={busy} onClick={()=>setModal("move")}><Icon name="sticker-move"/>{tr("移动到")}</button>
              <button type="button" disabled={busy} className="st-danger" onClick={()=>apply({kind:"remove",ids:selected,group:scope})}>{tr("移出本组")}</button>
            </>}
          </>:<button type="button" className="st-primary" onClick={close}>{tr("完成")}</button>}
        </footer>
      </div>
    </div>
    {actionMenu()}
    {editDialog()}
  </StickerDialog>;
}
