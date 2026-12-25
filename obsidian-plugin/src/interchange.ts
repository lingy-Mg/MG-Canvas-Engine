import {Notice, type Plugin, type TFile} from "obsidian";
import {unpack} from "./assets.ts";
import {createBoard} from "./storage.ts";
import type {BoardSnapshot} from "./protocol.ts";

declare const __CONVERTER_GZIP__: string;

let converter:Promise<Blob> | undefined;
async function convert(source: string | ArrayBuffer, title: string, links = false): Promise<string | ArrayBuffer | string[]> {
  const url = URL.createObjectURL(await (converter ??= unpack(__CONVERTER_GZIP__, "text/javascript")));
  let worker: Worker | undefined;
  let timer: number | undefined;
  try {
    const job = worker = new Worker(url);
    return await new Promise((resolve, reject) => {
      timer = window.setTimeout(() => reject(new Error("画板转换超时")), 60000);
      job.onerror = event => reject(new Error(event.message || "无法加载转换器"));
      job.onmessage = ({data}) => data.error ? reject(new Error(data.error)) : resolve(data.result);
      // An editor snapshot may still be needed for recovery. Never detach it.
      job.postMessage({source,title,links}, links && source instanceof ArrayBuffer ? [source] : []);
    });
  } finally {
    window.clearTimeout(timer);
    worker?.terminate();
    URL.revokeObjectURL(url);
  }
}

export async function readBoardLinks(plugin:Plugin, file:TFile) {
  if (file.stat.size > 72 * 1024 * 1024) throw new Error("画板超过 72 MiB");
  const result = await convert(await plugin.app.vault.readBinary(file),file.basename,true);
  if (!Array.isArray(result)) throw new Error("无法读取画板链接");
  return result;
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
