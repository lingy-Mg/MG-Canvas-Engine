import {Notice, type Plugin, type TFile} from "obsidian";
import {unpack} from "./assets.ts";
import {createBoard,readBoard} from "./storage.ts";
import type {BoardSnapshot} from "../../platform/obsidian/protocol.ts";

declare const __CONVERTER_GZIP__: string;

let converter:Promise<Blob> | undefined;
async function startWorker() {
  const url=URL.createObjectURL(await (converter??=unpack(__CONVERTER_GZIP__,"text/javascript")));
  try { return new Worker(url); }
  finally { URL.revokeObjectURL(url); }
}

async function convert(source:string|ArrayBuffer|Blob,title:string,scanner?:Worker,check?:"validate"|"rebuild"):Promise<string|ArrayBuffer|string[]> {
  const job=scanner??await startWorker();
  let timer: number | undefined;
  try {
    return await new Promise((resolve, reject) => {
      timer = window.setTimeout(() => reject(new Error("画板转换超时")), 60000);
      job.onerror = event => reject(new Error(event.message || "无法加载转换器"));
      job.onmessage = ({data}) => data.error ? reject(new Error(data.error)) : resolve(data.result);
      // An editor snapshot may still be needed for recovery. Never detach it.
      job.postMessage({source,title,check,links:!!scanner}, scanner && source instanceof ArrayBuffer ? [source] : []);
    });
  } finally {
    window.clearTimeout(timer);
    job.onmessage=job.onerror=null;
    if(!scanner)job.terminate();
  }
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
  return async(file:TFile, savedCopy?:ArrayBuffer)=>{
    const source=savedCopy??await readBoard(plugin.app.vault,file);
    if(disposed)return [];
    const scanner=idle??await startWorker();
    idle=undefined;
    window.clearTimeout(timer);
    try {
      const result=await convert(source,file.basename,scanner);
      if(!Array.isArray(result))throw new Error("无法读取画板链接");
      if(!disposed){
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
    new Notice("已生成画板副本。文件和网址转为文字，外观可能有差异。");
    await workspace.getLeaf("tab").openFile(board);
  } catch (error) {
    new Notice("导入失败 · " + String(error));
  }
}

export async function exportCopy(plugin: Plugin, file: TFile, snapshot: Promise<BoardSnapshot>) {
  try {
    const {vault,workspace} = plugin.app;
    const data = await convert((await snapshot).data, file.basename);
    if (typeof data !== "string") throw new Error("画板转换失败");
    const stem = file.path.slice(0,-file.extension.length-1);
    let path = stem + ".canvas";
    for (let i = 2; vault.getAbstractFileByPath(path); i++) path = stem + " " + i + ".canvas";
    const copy = await vault.create(path, data);
    new Notice("已生成 JSON Canvas 副本。图形转为文字卡片，外观可能有差异。");
    await workspace.getLeaf("tab").openFile(copy);
  } catch (error) {
    new Notice("导出失败 · " + String(error));
  }
}
