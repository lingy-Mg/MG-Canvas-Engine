import {Modal,Notice,Setting,type Plugin,type TFile} from "obsidian";
import {unpack} from "./assets.ts";
import {createBoard,readBoard} from "./storage.ts";
import type {BoardSnapshot} from "../../platform/obsidian/protocol.ts";
import type {BoardReference, BoardMatch} from "../../platform/obsidian/board-links.ts";
import type {IndexData} from "../index-note.ts";
import type {CanvasBundle} from "../canvas-media.ts";
import {canvasDestination,saveCanvasCopy} from "./canvas-export.ts";

declare const __CONVERTER_GZIP__: string;

let converter:Promise<Blob> | undefined;
async function startWorker() {
  const url=URL.createObjectURL(await (converter??=unpack(__CONVERTER_GZIP__,"text/javascript")));
  try { return new Worker(url); }
  finally { URL.revokeObjectURL(url); }
}

async function convert(source:string|ArrayBuffer|Blob,title:string,scanner?:Worker,check?:"validate"|"rebuild"|"index",query?:string):Promise<string|ArrayBuffer|CanvasBundle|IndexData|(BoardReference|BoardMatch)[]> {
  const job=scanner??await startWorker();
  let timer: number | undefined;
  try {
    return await new Promise((resolve, reject) => {
      timer = window.setTimeout(() => reject(new Error("画板转换超时")), 60000);
      job.onerror = event => reject(new Error(event.message || "无法加载转换器"));
      job.onmessage = ({data}) => data.error ? reject(new Error(data.error)) : resolve(data.result);
      // An editor snapshot may still be needed for recovery. Never detach it.
      job.postMessage({source,title,check,links:!!scanner,query}, scanner && source instanceof ArrayBuffer ? [source] : []);
    });
  } finally {
    window.clearTimeout(timer);
    job.onmessage=job.onerror=null;
    if(!scanner)job.terminate();
  }
}

export async function readIndexData(source:ArrayBuffer) {
  const result=await convert(source,"",undefined,"index");
  if(typeof result!=="object"||!("fields" in result))throw new Error("无法生成画板索引。");
  return result;
}

export async function intactBoard(data:Blob){
  return await convert(data,"",undefined,"validate")==="intact";
}

export async function recoverableBoard(data:Blob){
  const result=await convert(data,"",undefined,"rebuild");
  if(result==="intact")return data.arrayBuffer();
  if(result instanceof ArrayBuffer)return result;
  throw new Error("画板历史版本不完整。");
}

// The index scans one file at a time. Reuse the codec during a burst without
// leaving a permanent worker in an idle vault. Never reuse a failed job.
export function boardLinkReader(plugin:Plugin) {
  let idle:Worker|undefined, timer:number|undefined,disposed=false;
  function release(){
    window.clearTimeout(timer);
    idle?.terminate();
    idle=undefined;
  }
  plugin.register(()=>{disposed=true;release();});
  return async(file:TFile, savedCopy?:ArrayBuffer,query?:string)=>{
    const source=savedCopy??await readBoard(plugin.app.vault,file);
    if(disposed)return [];
    const scanner=idle??await startWorker();
    idle=undefined;
    window.clearTimeout(timer);
    try {
      const result=await convert(source,file.basename,scanner,undefined,query);
      if(!Array.isArray(result))throw new Error("无法读取画板链接");
      if(!disposed){
        release();
        idle=scanner;
        timer=window.setTimeout(release,5000);
      }
      return result;
    } finally {
      if(idle!==scanner)scanner.terminate();
    }
  };
}

export async function importCopy(plugin: Plugin, file: TFile) {
  try {
    if (file.stat.size > 8 * 1024 * 1024) throw new Error("JSON Canvas 文件超过 8 MiB");
    const {vault,workspace} = plugin.app;
    const data = await convert(await vault.read(file), file.basename);
    if (!(data instanceof ArrayBuffer)) throw new Error("画板转换失败");
    const board = await createBoard(vault, file.parent?.path ?? "/", file.basename, () => data);
    new Notice("已生成画板副本。文件和网页保留为链接，分组背景记录在区域说明中。");
    await workspace.getLeaf("tab").openFile(board);
  } catch (error) {
    new Notice("导入失败 · " + String(error));
  }
}

const confirmations=new WeakMap<Plugin,Set<Modal>>();
function confirmMedia(plugin:Plugin,path:string,{media}:CanvasBundle){
  const dialogs=confirmations.get(plugin)??new Set<Modal>();
  if(!confirmations.has(plugin)){
    confirmations.set(plugin,dialogs);
    plugin.register(()=>{for(const dialog of dialogs)dialog.close();confirmations.delete(plugin);});
  }
  return new Promise<boolean>(resolve=>{
    const dialog=new Modal(plugin.app);
    dialogs.add(dialog);
    let confirmed=false;
    dialog.onClose=()=>{dialogs.delete(dialog);resolve(confirmed);};
    dialog.setTitle("将画板中的图片和 PDF 一并另存到库中？");
    const total=media.reduce((n,item)=>n+item.data.byteLength,0);
    dialog.contentEl.createEl("p",{text:"将在 "+path+" 旁创建 "+media.length+" 个独立文件，合计 "+
      Math.ceil(total/1024).toLocaleString()+" KiB。原画板保持不变。"});
    dialog.contentEl.createEl("p",{text:"这些副本可能随库同步或分享。请确认信任画板来源并允许另存附件。"});
    new Setting(dialog.contentEl).addButton(b=>b.setButtonText("取消").onClick(()=>dialog.close()))
      .addButton(b=>b.setButtonText("另存画布和附件").setCta().onClick(()=>{confirmed=true;dialog.close();}));
    dialog.open();
  });
}

export async function exportCopy(plugin: Plugin, file: TFile, snapshot: Promise<BoardSnapshot>) {
  try {
    const {vault,workspace} = plugin.app;
    const target=canvasDestination(vault,file.path);
    const data=await convert((await snapshot).data,target.prefix);
    if(typeof data!=="object"||!("media" in data))throw new Error("画板转换失败");
    if(data.media.length&&!await confirmMedia(plugin,target.path,data))return;
    const copy=await saveCanvasCopy(vault,file,target,data);
    new Notice("已生成 JSON Canvas 副本。脑图转为卡片和连线，表格与排期转为 Markdown，任务不再联动。");
    await workspace.getLeaf("tab").openFile(copy);
  } catch (error) {
    new Notice("导出失败 · " + String(error));
  }
}
