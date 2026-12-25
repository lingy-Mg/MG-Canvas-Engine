import {useLayoutEffect,useRef,useState,type ReactNode} from "react";
import {allocateId} from "../../core/id.ts";
import type {StickerEdit,StickerLibrary} from "../../features/sticker-library.ts";
import type {Sticker} from "../stickers.ts";
import {tr} from "../i18n.ts";

export type StickerActions={
  library:StickerLibrary;items:Map<string,Sticker>;busy:boolean;error:string;
  edit:(action:StickerEdit,files?:ReadonlyMap<string,Blob>)=>Promise<StickerLibrary|undefined>;
};
export function Icon({name}:{name:string}){
  return <svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href={"#glyph-"+name}/></svg>;
}
export function StickerImage({item}:{item:Sticker}){
  const img=useRef<HTMLImageElement>(null);
  useLayoutEffect(()=>{
    const url=URL.createObjectURL(item.preview);
    img.current!.src=url;
    return ()=>URL.revokeObjectURL(url);
  },[item.preview]);
  return <img ref={img} draggable={false} alt=""/>;
}
export function StickerDialog({title,icon,children,close,kind,error,busy,tools}:{
  title:string;icon:string;children:ReactNode;close:()=>void;kind:string;error?:string;busy?:boolean;tools?:ReactNode;
}){
  const ref=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{
    const dialog=ref.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  return <dialog ref={ref} data-sticker-ui="" className={"sticker-dialog sticker-"+kind} aria-label={title}
    onCancel={e=>{e.preventDefault();e.stopPropagation();if(!busy)close();}} onKeyDown={e=>e.stopPropagation()}
    onDragOver={e=>e.preventDefault()} onDrop={e=>e.preventDefault()}>
    <header><h2><Icon name={icon}/>{title}</h2>{tools}
      <button className="st-icon" type="button" disabled={busy} aria-label={tr("关闭")} onClick={close}><Icon name="close"/></button>
    </header>
    {error&&<p className="st-error" role="alert">{error}</p>}
    {children}
  </dialog>;
}
export function NameDialog({title,initial="",close,accept,busy,error}:{
  title:string;initial?:string;close:()=>void;accept:(value:string)=>void;busy:boolean;error:string;
}){
  const [name,setName]=useState(initial);
  return <StickerDialog kind="prompt" title={title} icon="edit" close={close} busy={busy} error={error}>
    <form onSubmit={e=>{e.preventDefault();if(!busy&&name.trim())accept(name.trim());}}>
      <input maxLength={48} autoFocus aria-label={tr("名称")} value={name} onChange={e=>setName(e.target.value)} onFocus={e=>e.target.select()}/>
      <footer><button type="button" onClick={close} disabled={busy}>{tr("取消")}</button>
        <button className="st-primary" disabled={!name.trim()||busy}>{tr("确定")}</button></footer>
    </form>
  </StickerDialog>;
}
export function GroupChoice({actions,done,close,ids,from}:{actions:StickerActions;done:(group:string)=>void;
  close:()=>void;ids:string[];from?:string}){
  const {library,busy,error,edit}=actions;
  const [creating,setCreating]=useState(false);
  async function choose(group:string,newGroup?:string){
    if(await edit({kind:"join",group,ids,from,newGroup}))done(group);
  }
  if(creating)return <NameDialog title={tr("新建分组")} busy={busy} error={error} close={()=>setCreating(false)}
    accept={name=>choose(allocateId("album"),name)}/>;
  return <StickerDialog kind="prompt" title={from?tr("移动到"):tr("加入分组")} icon="sticker-folder" close={close} busy={busy} error={error}>
    <div className="st-choice">
      {library.groups.filter(g=>g.id!==from).map(g=>
        <button key={g.id} type="button" onClick={()=>choose(g.id)} disabled={busy}>
          <Icon name="sticker-folder"/><span>{g.name}</span>{ids.every(id=>g.items.includes(id))&&<Icon name="check"/>}
        </button>)}
      <button type="button" onClick={()=>setCreating(true)} disabled={busy}><Icon name="plus"/>{tr("新建分组")}</button>
    </div>
  </StickerDialog>;
}
