import type {TFile,Vault} from "obsidian";
import type {CanvasBundle} from "../canvas-media.ts";
import {noteTarget} from "./notes-model.ts";

type CopyVault=Pick<Vault,"getAbstractFileByPath"|"createBinary"|"create"|"readBinary"|"read"|"delete">;
type Created={file:TFile;path:string;data:ArrayBuffer};

export function canvasDestination(vault:Pick<CopyVault,"getAbstractFileByPath">,source:string){
  const stem=source.replace(/\.mgcanvas$/i,"");
  let path=stem+".canvas";
  for(let i=2;vault.getAbstractFileByPath(path);i++){
    if(i>10000)throw new Error("请清理同名画布后重试。");
    path=stem+" "+i+".canvas";
  }
  const dir=path.slice(0,path.lastIndexOf("/")+1);
  const name=Array.from(path.slice(dir.length,-7).replace(/[^\p{L}\p{N} _-]/gu,"_")).slice(0,40).join("");
  return {source,path,prefix:dir+name+" - 资源-"+crypto.randomUUID().slice(0,8)+"-"};
}

async function unchanged(vault:CopyVault,{file,path,data}:Created){
  const current=()=>file.path===path&&vault.getAbstractFileByPath(path)===file;
  if(!current())return false;
  const actual=new Uint8Array(await vault.readBinary(file)),expected=new Uint8Array(data);
  if(!current()||actual.length!==expected.length)return false;
  for(let i=0;i<actual.length;i++)if(actual[i]!==expected[i])return false;
  return true;
}

// Vault.create and createBinary fail on collision. Publish the .canvas last
// and only after all media can be read back in full. Roll back only unchanged
// files we created, never a replacement made by Sync or another command.
export async function saveCanvasCopy(vault:CopyVault,file:TFile,target:ReturnType<typeof canvasDestination>,bundle:CanvasBundle){
  const {source,path,prefix}=target,created:Created[]=[];
  function checkSource(){
    if(file.path!==source||vault.getAbstractFileByPath(source)!==file||vault.getAbstractFileByPath(path))
      throw new Error("画板已移动或目标文件已存在，请重新导出。");
  }
  checkSource();
  const paths=new Set<string>();
  for(const item of bundle.media){
    if(!item.path.startsWith(prefix)||noteTarget(item.path)!==item.path||
        !/^[1-9]\d{0,2}\.(?:png|jpg|webp|avif|gif|bmp|pdf)$/.test(item.path.slice(prefix.length))||
        paths.has(item.path)||vault.getAbstractFileByPath(item.path))throw new Error("附件路径无效或文件已存在，请重新导出。");
    paths.add(item.path);
  }
  try{
    for(const item of bundle.media){
      checkSource();
      const copy=await vault.createBinary(item.path,item.data);
      created.push({...item,file:copy});
    }
    for(const item of created)if(!await unchanged(vault,item))throw new Error("无法确认附件副本完整。");
    checkSource();
    const copy=await vault.create(path,bundle.json);
    if(await vault.read(copy)!==bundle.json||copy.path!==path||vault.getAbstractFileByPath(path)!==copy)
      throw new Error("无法确认画布副本完整。");
    return copy;
  }catch(error){
    // If a provider created the canvas before reporting an error, it may
    // already refer to these copies. Preserve them and identify the location.
    const existing=vault.getAbstractFileByPath(path);
    let preserved=!!existing&&(!created.length||await vault.read(existing as TFile).then(
      text=>text.includes(prefix),()=>true));
    if(!preserved)for(const item of created){
      try{
        if(await unchanged(vault,item))await vault.delete(item.file);
        else preserved=true;
      }catch{preserved=true;}
    }
    if(preserved)throw new Error(String(error)+" 部分副本已变化或无法核对，请检查 "+path+" 所在目录。");
    throw error;
  }
}
