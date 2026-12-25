import type {Plugin} from "obsidian";
import {decode, inflate} from "./assets.ts";

interface Asset {sha256:string; inline?:string}
declare const __WORKBENCH_ASSETS__: Record<string,Asset>;

// One loader per plugin. Only the build manifest can name executable resources.
// Files live beside main.js, never at a path supplied by a board or note.
export class Workbench {
  private readonly plugin: Plugin;
  private readonly assets: Record<string,Asset>;
  private readonly pending = new Map<string,Promise<Blob>>();
  private users = 0;
  private idle?: ReturnType<typeof setTimeout>;

  constructor(plugin:Plugin, assets = __WORKBENCH_ASSETS__) {
    this.plugin = plugin;
    this.assets = assets;
  }

  acquire() {
    this.users++;
    clearTimeout(this.idle);
    return this.load("editor.html");
  }

  release() {
    if (--this.users === 0 && this.pending.size)
      this.idle = setTimeout(() => this.clear(), 15000);
  }

  clear() {
    clearTimeout(this.idle);
    this.pending.clear();
  }

  async module(name:unknown) {
    if (typeof name !== "string" || !name.endsWith(".js") || !Object.hasOwn(this.assets, name))
      throw new Error("未知的画板模块。");
    return this.load(name);
  }

  private load(name:string) {
    const current = this.pending.get(name);
    if (current) return current;
    const forget = () => {
      if (this.pending.get(name) === request) this.pending.delete(name);
    };
    // A stalled adapter must not poison subsequent retries in other leaves.
    let timer:ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_,reject) => {
      timer = setTimeout(() => reject(new Error("读取插件资源超时 · " + name)), 30000);
    });
    const request = Promise.race([this.read(name), timeout]).finally(() => clearTimeout(timer));
    this.pending.set(name,request);
    // The iframe's own ESM loader retains imported modules. Only share in-flight reads.
    void request.then(name === "editor.html" ? undefined : forget, forget);
    return request;
  }

  private async read(name:string) {
    const {app,manifest} = this.plugin;
    const asset = this.assets[name];
    const dir = manifest.dir ?? app.vault.configDir + "/plugins/" + manifest.id;
    try {
      const bytes = asset.inline ? decode(asset.inline) :
        await app.vault.adapter.readBinary(dir + "/runtime/" + name + ".gz");
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
      if (Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("") !== asset.sha256)
        throw new Error("版本不匹配");
      return await inflate(bytes,name === "editor.html" ? "text/html;charset=utf-8" : "text/javascript");
    } catch (error) {
      const hint = asset.inline ? "请重新安装插件" : "请完整解压同一版本的插件（含 runtime 目录）";
      throw new Error(name + " 加载失败，" + hint + " · " + String(error));
    }
  }
}
