import type {Plugin} from "obsidian";
import {decode, inflate} from "./assets.ts";

interface Asset {sha256:string; inline?:string; tokenOffset?:number; pageHash?:string; moduleHash?:string}
declare const __WORKBENCH_ASSETS__: Record<string,Asset>;
const moduleBudget=8*1024*1024;

async function hash(bytes:BufferSource) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
  return Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");
}

// One loader per plugin. Only the build manifest can name executable resources.
// Files live beside main.js, never at a path supplied by a board or note.
export class Workbench {
  private readonly plugin: Plugin;
  private readonly assets: Record<string,Asset>;
  private entry?: Promise<Uint8Array<ArrayBuffer>>;
  private pages=new WeakMap<Uint8Array<ArrayBuffer>,Blob>();
  private readonly pending = new Map<string,Promise<Blob>>();
  private readonly modules = new Map<string,Blob>();
  private retained=0;
  private users = 0;
  private idle?: ReturnType<typeof setTimeout>;

  constructor(plugin:Plugin, assets = __WORKBENCH_ASSETS__) {
    this.plugin = plugin;
    this.assets = assets;
  }

  acquire() {
    this.users++;
    clearTimeout(this.idle);
    if (!this.entry) {
      const entry = this.load("editor.html");
      this.entry = entry;
      void entry.catch(() => { if (this.entry === entry) this.entry = undefined; });
    }
    return this.entry;
  }

  // Overlap loading the verified page with the visible leaf's vault read.
  // A failed or cancelled file open must not keep the workbench alive.
  prepare() {
    if(this.entry)return;
    void this.acquire().catch(()=>{}).finally(()=>this.release());
  }

  page(bytes:Uint8Array<ArrayBuffer>) {
    // Each frame owns a separate revocable URL, but the multi-MiB immutable
    // backing store can be shared even between the preview and editor.
    let blob=this.pages.get(bytes);
    if(!blob)this.pages.set(bytes,blob=new Blob([bytes],{type:"text/html;charset=utf-8"}));
    return blob;
  }

  compatibilitySource(bytes:Uint8Array<ArrayBuffer>, token:string) {
    const offset = this.assets["editor.html"].tokenOffset;
    const page = new TextDecoder("utf-8",{fatal:true}).decode(bytes);
    if (!offset || page[offset-1] !== '"' || page[offset] !== '"' || !/^[a-f0-9-]{36}$/i.test(token))
      throw new Error("兼容页面参数校验失败。");
    return page.slice(0,offset) + token + page.slice(offset);
  }

  release() {
    if (--this.users === 0 && this.entry)
      this.idle = setTimeout(() => this.clear(), 15000);
  }

  clear() {
    clearTimeout(this.idle);
    this.entry = undefined;
    this.pages=new WeakMap();
    this.pending.clear();
    this.modules.clear();
    this.retained=0;
  }

  async module(name:unknown) {
    if (typeof name !== "string" || !name.endsWith(".js") || !Object.hasOwn(this.assets, name))
      throw new Error("未知的画板模块。");
    // Keep recently used resources for other tabs, never their execution state.
    const cached=this.modules.get(name);
    if(cached){
      this.modules.delete(name);
      this.modules.set(name,cached);
      return cached;
    }
    const current = this.pending.get(name);
    if (current) return current;
    const request = this.load(name).then(bytes => {
      const blob=new Blob([bytes],{type:"text/javascript"});
      if(this.pending.get(name)===request && blob.size<=moduleBudget){
        for(const [key,old] of this.modules){
          if(this.retained+blob.size<=moduleBudget)break;
          this.modules.delete(key);
          this.retained-=old.size;
        }
        this.modules.set(name,blob);
        this.retained+=blob.size;
      }
      return blob;
    }).finally(() => {
      if (this.pending.get(name) === request) this.pending.delete(name);
    });
    this.pending.set(name,request);
    return request;
  }

  private load(name:string) {
    // A stalled adapter must not poison subsequent retries in other leaves.
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_,reject) => {
      timer = setTimeout(() => {
        reject(new Error("读取插件资源超时 · " + name));
        controller.abort();
      }, 30000);
    });
    return Promise.race([this.read(name,controller.signal), timeout]).finally(() => clearTimeout(timer));
  }

  private async read(name:string,signal:AbortSignal) {
    const {app,manifest} = this.plugin;
    const asset = this.assets[name];
    const dir = manifest.dir ?? app.vault.configDir + "/plugins/" + manifest.id;
    let bytes:ArrayBuffer;
    try {
      bytes = asset.inline ? decode(asset.inline) :
        await app.vault.adapter.readBinary(dir + "/runtime/" + name + ".gz");
      signal.throwIfAborted();
      if (await hash(bytes) !== asset.sha256) throw new Error("版本不匹配");
    } catch (error) {
      const hint = asset.inline ? "请重新安装插件" : "请完整解压同一版本的插件（含 runtime 目录）";
      throw new Error(name + " 加载失败，" + hint + " · " + String(error));
    }
    const raw = await inflate(bytes,signal);
    if (name === "editor.html" && await hash(raw) !== asset.pageHash)
      throw new Error("编辑器页面解压后校验失败 · " + raw.byteLength + " 字节");
    if (asset.moduleHash && await hash(raw) !== asset.moduleHash)
      throw new Error(name + " 解压后校验失败 · " + raw.byteLength + " 字节");
    return raw;
  }
}
