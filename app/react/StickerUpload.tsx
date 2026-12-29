import {useEffect,useRef,useState} from "react";
import {allocateId} from "../../core/id.ts";
import {stickerName,type NewStickerGroup,type UploadedSticker} from "../../features/sticker-library.ts";
import {prepareSticker,stickerAccept} from "../stickers.ts";
import {tr} from "../i18n.ts";
import {HeaderGlyph as Icon} from "./GlyphLibrary.tsx";
import {NameDialog,StickerDialog,StickerImage,type StickerActions} from "./StickerControls.tsx";

type Row={file:File;item?:UploadedSticker;problem?:string};
export function StickerUpload({actions,target,replace,done,close}:{
  actions:StickerActions;target:string;replace?:UploadedSticker;done:(group:string)=>void;close:()=>void;
}){
  const {library,busy,edit,error}=actions;
  const [rows,setRows]=useState<Row[]>([]),[group,setGroup]=useState(target);
  const [creating,setCreating]=useState(false),[reading,setReading]=useState(false);
  const [draft,setDraft]=useState<NewStickerGroup>(),[duplicate,setDuplicate]=useState(false);
  const input=useRef<HTMLInputElement>(null),reader=useRef<AbortController|undefined>(undefined);
  useEffect(()=>()=>reader.current?.abort(),[]);
  async function read(files:File[],retry?:Row){
    if(!files.length||reader.current||busy)return;
    const controller=new AbortController();
    reader.current=controller;setReading(true);
    if(replace)setRows([]);
    const record=(row:Row)=>setRows(before=>retry&&!replace?before.map(r=>r===retry?row:r):[...before,row]);
    try{
      for(const file of replace?files.slice(0,1):files){
        try{
          const item=await prepareSticker(file,controller.signal,replace?.id);
          if(controller.signal.aborted)return;
          record({file,item:replace?{...item,name:replace.name}:item});
        }catch(err){
          if(controller.signal.aborted)return;
          const problem=err instanceof Error?err.message:tr("无法读取图片");
          record({file,problem});
        }
      }
    }finally{reader.current=undefined;if(!controller.signal.aborted)setReading(false);}
  }
  const existing=new Set(library.uploads.map(s=>s.hash)),seen=new Set<string>();
  const valid=rows.filter((r):r is Row&{item:UploadedSticker}=>{
    if(!r.item||seen.has(r.item.hash))return false;
    seen.add(r.item.hash);return true;
  });
  const included=new Set<Row>(valid);
  async function save(){
    if(reading||busy||!valid.length)return;
    const files=new Map<string,Blob>(valid.map(r=>[r.item.id,r.file]));
    const result=await edit(replace?{kind:"replace",item:valid[0].item}:
      {kind:"upload",items:valid.map(r=>r.item),group:group||undefined,newGroup:draft?.id===group?draft.name:undefined},files);
    if(result)done(group);
  }
  const targetGroups=replace?library.groups.filter(g=>g.items.includes(replace.id)).map(g=>g.name):[];
  return <StickerDialog title={replace?tr("替换贴画"):tr("上传贴画")} icon="upload" kind="upload" close={close} busy={busy} error={error}>
    <div className="st-upload-body">
      <input hidden ref={input} type="file" accept={stickerAccept} multiple={!replace}
        onChange={event=>{void read(Array.from(event.target.files??[]));event.target.value="";}}/>
      <button type="button" className="st-drop" disabled={reading||busy} onClick={()=>input.current?.click()}
        onDragOver={e=>{e.preventDefault();e.dataTransfer.dropEffect="copy";}}
        onDrop={e=>{e.preventDefault();void read(Array.from(e.dataTransfer.files));}}>
        <span><Icon name="image"/>{tr("将图片拖到这里，或")} <b>{tr("选择文件")}</b></span>
        <small>{reading?tr("正在读取图片…"):tr("PNG、JPG、WebP，每张最多 8 MiB")}</small>
      </button>
      {rows.map((row,index)=>{
        const {file,item,problem}=row;
        const exists=item&&!replace&&(existing.has(item.hash)||!included.has(row));
        return <div className="st-file" key={item?.id??index}>
          <div className="st-preview">{item?<StickerImage item={item}/>:<Icon name="image"/>}</div>
          {item?<input value={item.name} maxLength={48} disabled={busy||!!replace||!!exists} aria-label={tr("名称")+" "+file.name}
            onChange={e=>{const name=e.target.value;setRows(list=>list.map((row,i)=>i===index?{file,item:{...item,name}}:row));}}/>:
            <span className="st-error">{problem}<button type="button" className="st-flat" disabled={busy||reading}
              onClick={()=>read([file],row)}>{tr("重试")}</button></span>}
          <small title={file.name}>{exists?tr("将复用相同图片"):file.name}</small>
          <button type="button" className="st-icon" disabled={busy} aria-label={tr("移除")+" "+file.name}
            onClick={()=>setRows(before=>before.filter((_,i)=>i!==index))}><Icon name="close"/></button>
        </div>;
      })}
      {replace?<p className="st-muted">{tr("只更新贴画库，已放置的图片保持不变。")} {targetGroups.join(" · ")}</p>:
        <div className="st-destination">
          <label>{tr("添加到")}<select value={group} disabled={busy} onChange={e=>setGroup(e.target.value)}>
            <option value="">{tr("未分组")}</option>
            {library.groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}
            {draft&&<option value={draft.id}>{draft.name}</option>}
          </select></label>
          <button type="button" className="st-flat" onClick={()=>{setDuplicate(false);setCreating(true);}} disabled={busy}><Icon name="plus"/>{tr("新建分组")}</button>
        </div>}
    </div>
    <footer><small>{tr("保存在本机，所有画板可用")}</small><button type="button" disabled={busy} onClick={close}>{tr("取消")}</button>
      <button type="button" className="st-primary" onClick={save} disabled={busy||reading||!valid.length||valid.some(r=>!stickerName(r.item.name))}>
        {replace?tr("替换"):tr("添加 {count} 张").replace("{count}",String(valid.length))}
      </button>
    </footer>
    {creating&&<NameDialog title={tr("新建分组")} busy={busy} error={duplicate?tr("分组名称已存在"):""} close={()=>setCreating(false)}
      accept={name=>{
        if(library.groups.some(g=>g.name===name)){setDuplicate(true);return;}
        const id=allocateId("album");
        setDraft({id,name});setGroup(id);setCreating(false);
      }}/>}
  </StickerDialog>;
}
