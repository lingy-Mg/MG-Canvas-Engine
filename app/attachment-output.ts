import type {BoardDocument,Id} from "../core/document.ts";
import {attachments,safeFilename,sourceKey,type AttachmentOutput} from "../features/attachment-references.ts";
import {attachmentSizeLabel} from "../features/attachments.ts";
import {releaseObjectAssets,type AssetCapacityError,type AssetVault} from "../features/image-assets.ts";
import type {AttachmentFiles} from "./attachment-files.ts";
import {englishMode,tr} from "./i18n.ts";

function el<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string){
  const node=document.createElement(tag);
  if(text)node.textContent=text;
  return node;
}
function modal<T>(title:string,signal:AbortSignal,build:(dialog:HTMLDialogElement,finish:(value:T)=>void,buttons:HTMLElement)=>void){
  return new Promise<T|undefined>(resolve=>{
    if(signal.aborted){resolve(undefined);return;}
    const dialog=el("dialog"),buttons=el("footer"),cancel=el("button",tr("取消"));
    dialog.className="attachment-output";dialog.setAttribute("aria-label",title);
    dialog.append(el("h2",title));
    const close=()=>dialog.close();
    cancel.className="button";cancel.onclick=close;buttons.append(cancel);
    let result:T|undefined;
    build(dialog,value=>{result=value;close();},buttons);
    dialog.append(buttons);
    signal.addEventListener("abort",close,{once:true});
    dialog.onclose=()=>{
      signal.removeEventListener("abort",close);
      dialog.remove();resolve(result);
    };
    document.body.append(dialog);
    dialog.showModal();
  });
}
export async function confirmLargeAssets(reason:AssetCapacityError["reason"],signal:AbortSignal){
  const message=reason==="bytes"?tr("单张图片超过 8 MiB。"):reason==="pixels"?tr("单张图片超过 2400 万像素。"):
    tr("添加后，图片和附件合计将超过 48 MiB，包含撤销和重做保留的原件。");
  return !!await modal<boolean>(tr("继续添加到这张画板？"),signal,(dialog,finish,buttons)=>{
    dialog.dataset.largeAssetPrompt="";
    const detail=el("p",message);
    detail.className="attachment-totals";
    dialog.append(detail,el("p",tr("大图和附件会占用更多内存，打开和保存画板可能变慢。")),
      el("p",tr("继续后，这张画板不再提示单图或总容量超限。新画板仍会询问。")));
    const yes=el("button",tr("继续添加"));
    yes.className="button primary";yes.onclick=()=>finish(true);buttons.append(yes);
  });
}
export function missingSource(name:string,signal:AbortSignal){
  return modal<"pick"|"embed">(tr("无法取得源文件位置"),signal,(dialog,finish,buttons)=>{
    dialog.append(el("p",name));
    const pick=el("button",tr("选择源文件")),embed=el("button",tr("本次附加"));
    pick.className="button primary";embed.className="button";
    pick.onclick=()=>finish("pick");embed.onclick=()=>finish("embed");buttons.append(embed,pick);
  });
}
export function attachmentOptions(doc:BoardDocument,vault:AssetVault,files:AttachmentFiles,hidden:(id:Id)=>boolean,encrypted:boolean,signal:AbortSignal){
  const items=attachments(doc),concealed=items.filter(o=>hidden(o.id)).length;
  const sources=[...new Map(items.map(o=>[sourceKey(o,files.base),o])).values()];
  const external=sources.filter(o=>o.reference);
  const bytes=new Blob([JSON.stringify(doc)]).size+vault.activeByteLength(doc.assets);
  let detachable=0;
  for(const patch of releaseObjectAssets(doc,new Set(items.map(o=>o.id))))
    if(patch.op==="removeAsset")detachable+=vault.assetByteLength(patch.id);
  const size=(o:typeof items[number])=>o.reference?files.state(o)?.size??0:vault.assetByteLength(o.assetId);
  return modal<AttachmentOutput>(tr("本次附件方式"),signal,(dialog,finish,buttons)=>{
    const info=el("p",tr("只转换副本中的独立附件，图片、文档内资源和 Web 组件保持原样。"));
    if(concealed)info.append(" · "+tr("包含隐藏附件")+" × "+concealed);
    dialog.append(info);
    const option=(input:HTMLInputElement,label:string,hint?:string)=>{
      const row=el("label"),body=el("span",label);
      if(hint)body.append(el("small",hint));
      row.append(input,body);dialog.append(row);
      return row;
    };
    const embed=el("input"),link=el("input"),pack=el("input");
    embed.type=link.type="radio";embed.name=link.name="export-attachments";embed.checked=true;
    pack.type="checkbox";
    option(embed,tr("附加"),tr("原件写入一个画板，离线也能打开。"));
    const keepHint=tr("内嵌附件取出到画板旁，已有引用继续跟随原件。");
    const linkHint=option(link,englishMode?"Link":"引用",keepHint).querySelector("small")!;
    const sub=option(pack,tr("打包到文件夹"),tr("复制全部附件和画板到同一层，发送整个文件夹。"));
    sub.className="pack-files";
    const summary=el("p"),notice=el("p"),list=el("ul");
    summary.className="attachment-totals";summary.setAttribute("aria-live","polite");
    notice.setAttribute("role","alert");
    dialog.append(summary,notice);
    if(external.length){
      dialog.append(el("strong",tr("外部文件")),list);
      for(const o of external)list.append(el("li",o.reference!.path+" · "+files.description(o)));
    }
    if(items.some(o=>/\.mgcanvas$/i.test(o.name)))dialog.append(el("p",tr("嵌套画板的外部依赖需单独处理。")));
    const submit=el("button",tr("导出"));submit.className="button primary";buttons.append(submit);
    const update=()=>{
      sub.hidden=!link.checked;
      if(!link.checked)pack.checked=false;
      const linked=link.checked,copy=linked&&pack.checked;
      linkHint.textContent=copy?tr("导出的画板只跟随新文件夹里的副本。"):keepHint;
      const companions=linked?sources.filter(o=>copy||!o.reference):[];
      const board=linked?bytes-detachable:bytes+external.reduce((n,o)=>n+size(o),0);
      summary.textContent=tr("画板约 ")+attachmentSizeLabel(board)+" · "+tr("随附文件")+" × "+companions.length+
        (companions.length?" · "+attachmentSizeLabel(companions.reduce((n,o)=>n+size(o),0)):"");
      const missing=external.some(o=>files.issue(o));
      const messages:string[]=[];
      if(linked&&!copy&&external.length)messages.push(tr("仍依赖原位置，可能包含本机完整路径。"));
      if(encrypted&&linked)messages.push(tr("外部文件不受画板密码保护。"));
      submit.disabled=missing&&(!linked||copy);
      if(submit.disabled)messages.push(tr("请先重新定位未连接的文件，或仅导出引用。"));
      notice.textContent=messages.join(" ");
    };
    submit.onclick=()=>finish(link.checked?{mode:"link",pack:pack.checked}:{mode:"embed"});
    dialog.onchange=update;update();
  });
}

type Directory=FileSystemDirectoryHandle;
async function exists(dir:Directory,name:string){
  try{await dir.getFileHandle(name);return true;}
  catch(error){
    if(error instanceof DOMException&&error.name==="NotFoundError")return false;
    if(error instanceof DOMException&&error.name==="TypeMismatchError")return true;
    throw error;
  }
}
export async function browserDestination(stem:string,pack:boolean){
  const host=window as Window&{showDirectoryPicker?:(opts:{mode:"readwrite"})=>Promise<Directory>};
  if(!host.showDirectoryPicker)throw new Error(tr("当前环境不能写入文件夹，请使用桌面版或导出附加版。"));
  const parent=await host.showDirectoryPicker({mode:"readwrite"});
  const base=safeFilename(stem);
  let folder=base;
  if(pack)for(let n=2;await exists(parent,folder);n++)folder=base+" ("+n+")";
  return async (entries:Map<string,Blob>)=>{
    const dir=pack?await parent.getDirectoryHandle(folder,{create:true}):parent;
    const written:string[]=[];
    try{
      for(const [name,blob] of entries){
        if(await exists(dir,name))throw new Error(tr("文件已存在，请选择空文件夹。")+" "+name);
        const handle=await dir.getFileHandle(name,{create:true});
        written.push(name);
        const stream=await handle.createWritable();
        await blob.stream().pipeTo(stream);
        if((await handle.getFile()).size!==blob.size)throw new Error(tr("文件写入不完整。"));
      }
    }catch(error){
      for(const name of written)await dir.removeEntry(name).catch(()=>{});
      if(pack)await parent.removeEntry(folder).catch(()=>{});
      throw error;
    }
  };
}
