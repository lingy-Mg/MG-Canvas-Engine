import type {BoardSnapshot, FromBoard, ToBoard, PreferenceChange, HostShortcut, NoteMedia} from "../../platform/obsidian/protocol.ts";
import {rescueReport} from "../../platform/obsidian/protocol.ts";
import type {BoardAnswer,BoardQuery} from "../../platform/obsidian/protocol.ts";
import {isId} from "../../core/id.ts";
import type {RescueIssue} from "../../core/document-rescue.ts";
import type {ThemePreference} from "../../platform/theme.ts";
import type {Workbench} from "./workbench.ts";
import {hostKeyInit} from "../../platform/obsidian/shortcuts.ts";
import {MAX_PROJECT_ARCHIVE_BYTES} from "../../platform/project-format.ts";
import projectLinks from "../../app/desktop-links.json" with {type:"json"};

interface Options {
  workbench: Workbench;
  compatibility?: boolean;
  onMissingConnection?: () => void;
  onInterrupted?: () => void;
  dark: boolean;
  preview: boolean;
  objectId?: string;
  title?: string;
  mode?: "lite" | "pro";
  theme?: ThemePreference;
  preferences?: Record<string,string>;
  rescueIssues?: readonly RescueIssue[];
  onPreference?: (change:PreferenceChange) => void;
  onTheme?: (theme:ThemePreference) => void;
  onMode?: (mode:"lite" | "pro") => void;
  onChange?: (revision: number) => void;
  onSave?: () => void;
  onRestoreCopy?: (data:ArrayBuffer,automatic:boolean,issues?:readonly RescueIssue[])=>void;
  onBeforeClose?: () => Promise<boolean>;
  onOpen?: (link: string) => void;
  onMenu?: (x:number,y:number,noteId?:string) => void;
  onMarkdown?: (title: string, text: string) => void;
  onError?: (message: string) => void;
  onStartupIssue: (message:string) => void;
  onReady?: (recovered:boolean) => void;
}

interface Pending {
  saved?: BoardSnapshot;
  resolve: (snapshot: BoardSnapshot) => void;
  reject: (reason: Error) => void;
  timer: number;
}

export class BoardFrame {
  readonly iframe: HTMLIFrameElement;
  private readonly win: Window & typeof globalThis;
  private port?: MessagePort;
  private connectedWindow?: Window;
  private offered?: MessagePort;
  private url?: string;
  private serial = 0;
  private captures = new WeakMap<ArrayBuffer,number>();
  private pending = new Map<number, Pending>();
  private queries = new Set<() => void>();
  private detach?: MutationObserver;
  private closed = false;
  private exporting = false;
  private closingShortcut = false;
  private loaded = false;
  private startup: number;
  private handshake?: number;
  private stopResume?: () => void;
  private scriptError?: string;
  private phase = "解压编辑器";
  private slow = false;
  private options: Options;

  constructor(container: HTMLElement, data: ArrayBuffer, options: Options) {
    this.options = {...options};
    const doc = container.ownerDocument;
    this.win = doc.defaultView!;
    const frame = this.iframe = doc.createElement("iframe");
    frame.className = "mgc-frame";
    frame.title = options.title || "图个明白";
    frame.setAttribute("sandbox", options.preview ? "allow-scripts" : "allow-scripts allow-downloads");
    // A throttled background tab can still finish. Only an explicit retry or
    // a fatal error should tear down an editor that's making progress.
    this.startup = this.win.setTimeout(() => {
      this.slow=true;
      this.progress(this.phase);
    }, 8000);
    if (!options.compatibility) this.win.addEventListener("message", this.connect);
    frame.addEventListener("load",this.checkDocument);
    container.appendChild(frame);
    this.initial = data;
    options.workbench.acquire().then(html => {
      if (this.closed) return;
      this.progress("启动编辑器页面");
      if (options.compatibility) {
        this.offer(html);
      } else {
        try { frame.src = this.url = URL.createObjectURL(options.workbench.page(html)); }
        catch (error) {
          if (!options.onMissingConnection) throw error;
          this.destroy();
          options.onMissingConnection();
          return;
        }
      }
      if (!options.preview) this.handshake = this.win.setTimeout(this.checkHandshake, 12000);
    }).catch(error => this.fail(String(error)));
  }

  // Do not send the file or preferences to a navigated frame. Only the
  // generated srcdoc knows this nonce. The offer contains no secrets.
  private offer(bytes:Uint8Array<ArrayBuffer>) {
    const frame = this.iframe;
    const token = crypto.randomUUID();
    frame.onload = () => {
      if (this.closed || !this.initial || this.port) return;
      this.progress("等待兼容页面确认连接");
      const {port1,port2} = new MessageChannel();
      this.offered?.close();
      this.offered = port1;
      port1.onmessage = event => {
        if (this.closed || this.offered !== port1 || event.data?.type !== "mg-boot" || event.data.token !== token) return;
        this.offered = undefined;
        this.attach(port1);
      };
      frame.contentWindow?.postMessage({type:"mg-offer"},"*",[port2]);
    };
    frame.srcdoc = this.options.workbench.compatibilitySource(bytes,token);
  }

  // A port alone does not establish readiness. The editor may still have
  // failed before sending "ready". Do not restart a tab after sending data.
  private checkHandshake = () => {
    if (this.closed || !this.initial) return;
    const frame = this.iframe, doc = frame.ownerDocument;
    if (doc.hidden || !frame.isConnected || !frame.clientWidth || !frame.clientHeight) {
      if (!this.stopResume) {
        const resize = new this.win.ResizeObserver(this.checkHandshake);
        resize.observe(frame);
        doc.addEventListener("visibilitychange",this.checkHandshake);
        // Moving a leaf to a pop-out changes iframe.ownerDocument before
        // the old frame closes. Unbind from the original listener target.
        this.stopResume = () => {
          resize.disconnect();
          doc.removeEventListener("visibilitychange",this.checkHandshake);
        };
      }
      return;
    }
    this.stopWatching();
    if (this.options.onMissingConnection) {
      this.destroy();
      this.options.onMissingConnection();
    } else {
      this.slow = true;
      this.progress(this.phase);
    }
  };

  private stopWatching() {
    this.win.clearTimeout(this.handshake);
    this.stopResume?.();
    this.stopResume = undefined;
  }

  private endHandshake() {
    this.stopWatching();
    this.offered?.close();
    this.offered = undefined;
    this.iframe.onload = null;
  }

  private initial?: ArrayBuffer;
  // A tab move can recreate the document without replacing the iframe element.
  // Never pass the file to a second, unverified document. A new session will
  // create its own sandbox after the previous save queue has settled.
  private checkDocument=()=>{
    if(this.closed||!this.iframe.isConnected)return;
    if(this.iframe.ownerDocument.defaultView!==this.win||
       this.port&&(this.options.compatibility||this.connectedWindow!==this.iframe.contentWindow))this.interrupt();
  };

  private interrupt(){
    if(this.closed)return;
    this.destroy();
    this.options.onInterrupted?.();
  }

  get disposed(){return this.closed;}

  private progress(phase:string) {
    this.phase=phase;
    if(this.slow&&!this.closed&&!this.loaded) {
      const prefix=this.initial && this.options.compatibility ? "兼容连接未完成，仍在" : "加载较慢，仍在";
      const detail=this.scriptError && this.initial ? " · "+this.scriptError : "";
      this.options.onStartupIssue(prefix+phase+detail+"。可继续等待或重试。");
    }
  }
  // Use the leaf's own window (including pop-outs) and accept one private port
  // from this opaque-origin frame. Never route requests by filename.
  private connect = (event: MessageEvent) => {
    if (this.closed || !event.source || event.source !== this.iframe.contentWindow) return;
    if (this.port && (event.data?.type==="mg-boot" || event.data?.type==="mg-connect")) {
      for(const port of event.ports)port.close();
      this.interrupt();
      return;
    }
    if (event.data?.type === "mg-boot" && !this.port) this.progress("启动编辑器脚本");
    if (event.data?.type === "mg-connect" && event.ports.length === 1 && !this.port) this.attach(event.ports[0]);
    else this.service(event);
  };

  private service(event: MessageEvent) {
    if (event.data?.type === "mg-script-error" && this.initial && typeof event.data.message === "string") {
      this.scriptError = event.data.message.slice(0,240);
      this.slow = true;
      this.progress("启动编辑器脚本");
      return true;
    }
    if (event.data?.type === "mg-resource" && event.ports.length === 1) {
      const port = event.ports[0];
      void this.options.workbench.module(event.data.name).then(
        blob => port.postMessage(blob), error => port.postMessage(String(error))
      ).finally(() => port.close());
      return true;
    }
    return false;
  }

  private attach(port: MessagePort) {
    this.connectedWindow=this.iframe.contentWindow??undefined;
    this.port = port;
    this.progress("等待编辑器就绪");
    port.onmessage = event => {
      if (!this.closed && !this.service(event)) this.receive(event.data);
    };
  }

  private receive(msg: FromBoard) {
    if (this.closed || !msg) return;
    const opts = this.options;
    if (msg.type === "ready" && this.initial) {
      this.endHandshake();
      this.scriptError = undefined;
      this.progress("读取画板内容");
      this.send({type:"load", data:this.initial, preview:opts.preview, dark:opts.dark, title:opts.title,
        mode:opts.mode, theme:opts.theme, preferences:opts.preferences,rescueIssues:opts.rescueIssues});
      this.options.rescueIssues=undefined;
      this.initial = undefined;
    } else if (msg.type === "rendering") {
      this.progress("初始化画布");
    } else if (msg.type === "loaded") {
      this.win.clearTimeout(this.startup);
      this.loaded = true;
      if (opts.objectId && !msg.recovered) this.focusObject(opts.objectId);
      opts.onReady?.(msg.recovered===true);
    } else if (!opts.preview && !this.initial && msg.type === "restore-copy" && (this.loaded || msg.automatic===true)) {
      this.restoreCopy(msg);
    } else if (msg.type === "error") {
      const pending = msg.id != null && this.take(msg.id);
      if (pending) pending.reject(new Error(msg.message));
      else if (!this.loaded) this.fail(msg.message);
      else { this.exporting = false; opts.onError?.(msg.message); }
    } else if (this.loaded && msg.type === "open" && typeof msg.link === "string") {
      if (!opts.preview || !msg.link) opts.onOpen?.(msg.link);
    } else if (this.loaded && !opts.preview) {
      this.receiveEdit(msg);
    }
  }

  private restoreCopy(msg: Extract<FromBoard, {type:"restore-copy"}>) {
    const opts = this.options;
    if (Object.prototype.toString.call(msg.data)!=="[object ArrayBuffer]" ||
        !msg.data.byteLength || msg.data.byteLength>MAX_PROJECT_ARCHIVE_BYTES) {
      if(msg.automatic===true)this.fail("恢复副本无效，原件未改动。");
      else opts.onError?.("恢复副本无效，原件未改动。");
      return;
    }
    if(msg.automatic===true)this.win.clearTimeout(this.startup);
    opts.onRestoreCopy?.(msg.data,msg.automatic===true,msg.automatic===true?rescueReport(msg.rescueIssues):undefined);
  }

  private receiveEdit(msg: FromBoard) {
    const opts = this.options;
    switch (msg.type) {
      case "preference": opts.onPreference?.(msg); break;
      case "theme":
        if(msg.theme==="system"||msg.theme==="light"||msg.theme==="dark")opts.onTheme?.(msg.theme);
        break;
      case "mode":
        if (msg.mode === "lite" || msg.mode === "pro") opts.onMode?.(msg.mode);
        break;
      case "changed":
        if (Number.isSafeInteger(msg.revision) && msg.revision > 0) opts.onChange?.(msg.revision);
        break;
      case "save": opts.onSave?.(); break;
      case "unchanged":
      case "snapshot": this.receiveSnapshot(msg); break;
      case "vault-menu":
      case "website":
      case "announcement-link":
      case "shortcut": this.receiveCommand(msg); break;
      case "markdown":
        if (this.exporting && typeof msg.title === "string" && typeof msg.text === "string") {
          this.exporting = false;
          opts.onMarkdown?.(msg.title, msg.text);
        }
        break;
    }
  }

  private receiveCommand(msg:Extract<FromBoard,{type:"vault-menu"|"website"|"announcement-link"|"shortcut"}>) {
    const opts=this.options;
    switch(msg.type){
      case "vault-menu":{
        const {x,y}=msg,rect=this.iframe.getBoundingClientRect();
        if(Number.isFinite(x)&&Number.isFinite(y)&&x>=0&&y>=0&&x<=rect.width&&y<=rect.height)
          opts.onMenu?.(rect.left+x,rect.top+y+4,isId(msg.noteId)?msg.noteId:undefined);
        break;
      }
      case "website": {
        if(typeof msg.url!=="string"||msg.url.length>8192||!/^https?:\/\//i.test(msg.url))break;
        let url:URL;
        try{url=new URL(msg.url);}catch{break;}
        if(!url.username&&!url.password&&this.iframe.ownerDocument.activeElement===this.iframe)
          this.win.open(url.href,"_blank","noopener,noreferrer");
        break;
      }
      case "announcement-link":
        if (typeof msg.resource === "string" && Object.hasOwn(projectLinks,msg.resource))
          this.win.open(projectLinks[msg.resource],"_blank","noopener,noreferrer");
        break;
      case "shortcut": void this.shortcut(msg).catch(error => opts.onError?.(String(error))); break;
    }
  }

  private receiveSnapshot(msg:Extract<FromBoard,{type:"snapshot"|"unchanged"}>) {
    const pending=this.take(msg.id);
    if(!pending)return;
    if(msg.type==="unchanged"){
      if(pending.saved && pending.saved.revision===msg.revision)pending.resolve(pending.saved);
      else pending.reject(new Error("画板保存版本不匹配。"));
    }else if (!Number.isSafeInteger(msg.revision) || msg.revision < 0 ||
        Object.prototype.toString.call(msg.data) !== "[object ArrayBuffer]" || !msg.data.byteLength) {
      pending.reject(new Error("画板快照无效。"));
    }else{
      this.captures.set(msg.data,msg.id);
      pending.resolve({revision:msg.revision,data:msg.data});
    }
  }

  private async shortcut(msg:HostShortcut) {
    const init = hostKeyInit(msg);
    const frame = this.iframe, doc = frame.ownerDocument;
    const focused = () => !this.closed && frame.isConnected && !frame.inert && doc.hasFocus() && doc.activeElement === frame;
    if (!init || !focused() || this.closingShortcut) return;
    if (msg.key === "w") {
      this.closingShortcut = true;
      try {
        if (!await this.options.onBeforeClose?.() || !focused()) return;
      } finally { this.closingShortcut = false; }
    }
    // Obsidian ignores key events while an iframe owns focus. Let its normal
    // keymap resolve the chord, including vault-specific overrides.
    frame.blur();
    const win = doc.defaultView!;
    const unhandled = doc.body.dispatchEvent(new win.KeyboardEvent("keydown",{...init,view:win}));
    if (unhandled && doc.activeElement === doc.body && frame.isConnected) frame.focus({preventScroll:true});
  }

  private take(id: number) {
    const pending = this.pending.get(id);
    if (pending) {
      this.pending.delete(id);
      this.win.clearTimeout(pending.timer);
      if (!this.pending.size) {
        this.detach?.disconnect();
        this.detach = undefined;
      }
    }
    return pending;
  }

  private send(message: ToBoard) {
    const transfer = message.type === "file" || message.type === "preview-update" || (message.type === "load" && message.preview);
    this.port?.postMessage(message, transfer ? [message.data] :
      message.type === "note" && message.media ? message.media.files.map(f => f.data) : []);
  }

  // Reuse a mounted read-only surface. No editable pane accepts replacement
  // bytes, and an interrupted refresh always restarts with a fresh frame.
  refreshPreview(data:ArrayBuffer,title:string,ready:()=>void,failed:(message:string)=>void,interrupted:()=>void) {
    if(!this.options.preview||!this.loaded||this.closed||!this.port)return false;
    this.loaded=false;
    this.iframe.title=title;
    this.options.onReady=ready;
    this.options.onInterrupted=interrupted;
    this.options.onError=this.options.onStartupIssue=failed;
    this.phase="更新预览";
    this.startup=this.win.setTimeout(()=>this.fail("读取画板超时"),60000);
    this.send({type:"preview-update",data,title});
    return true;
  }

  focusObject(objectId:string) {
    if (!isId(objectId)||this.closed) return;
    if (this.loaded) this.send({type:"focus",objectId});
    else this.options.objectId=objectId;
  }

  // Only a host command can request selection data. Each reply has its
  // own channel, separate from the save queue and invalidated on close.
  query(request:BoardQuery):Promise<BoardAnswer> {
    if(!this.loaded||this.closed||this.options.preview||!this.iframe.isConnected||this.iframe.inert)
      return Promise.reject(new Error("画板编辑器未连接。"));
    const {port1,port2}=new MessageChannel();
    let cancel:()=>void;
    const result=new Promise<BoardAnswer>((resolve,reject)=>{
      cancel=()=>reject(new Error("画板没有响应或已关闭。"));
      this.queries.add(cancel);
      port1.onmessage=({data}:MessageEvent<BoardAnswer>)=>{
        if(!data||data.error)reject(new Error(data?.error||"没有收到画板信息。"));
        else resolve(data);
      };
      this.port!.postMessage({type:"query",request,reply:port2} satisfies ToBoard,[port2]);
    });
    const timer=this.win.setTimeout(cancel!,10000);
    return result.finally(()=>{
      this.queries.delete(cancel);
      this.win.clearTimeout(timer);
      port1.close();
    });
  }

  snapshot(flush = false, saved?:BoardSnapshot): Promise<BoardSnapshot> {
    if (!this.loaded || this.closed || this.options.preview || !this.iframe.isConnected ||
        this.connectedWindow!==this.iframe.contentWindow)
      return Promise.reject(new Error("画板编辑器未连接。"));
    return new Promise((resolve, reject) => {
      const id = ++this.serial;
      const timer = this.win.setTimeout(() => {
        this.take(id)?.reject(new Error("画板保存超时。"));
      }, 60000);
      this.pending.set(id, {resolve, reject, timer, saved});
      // A tab can be detached between the save request and its response.
      // Reject immediately so the owner can use its last captured revision.
      try {
        if (!this.detach) {
          this.detach = new this.win.MutationObserver(() => {
            if (!this.iframe.isConnected||this.connectedWindow!==this.iframe.contentWindow)
              for (const key of this.pending.keys()) this.take(key)?.reject(new Error("画板已关闭。"));
          });
          this.detach.observe(this.iframe.ownerDocument.body, {childList:true, subtree:true});
        }
        this.send({type:"snapshot", id, flush, savedRevision:saved?.revision});
      } catch (error) {
        // A synchronous port/observer failure must also release the pending
        // archive and body observer, without waiting for the one-minute timer.
        this.take(id);
        reject(error);
      }
    });
  }

  saved(revision:number, message:string, data:ArrayBuffer) {
    // A newer speculative capture or export can have replaced the iframe's
    // pending blob while the vault was writing. Only then resend this receipt.
    const archive=this.captures.get(data)===this.serial?undefined:new Blob([data]);
    this.send({type:"saved", revision, message,archive});
  }
  history(){
    if(this.loaded&&!this.closed&&!this.options.preview)this.send({type:"history"});
  }
  preference(change:PreferenceChange) { this.send(change); }
  theme(dark:boolean,theme?:ThemePreference) {
    if(this.options.dark===dark&&this.options.theme===theme)return;
    this.options.dark = dark;
    this.options.theme=theme;
    this.send({type:"theme", dark, theme});
  }
  rename(title:string) {
    this.iframe.title = this.options.title = title;
    this.send({type:"rename", title});
  }
  note(link:string, x = this.iframe.clientWidth / 2, y = this.iframe.clientHeight / 2, excerpt?:string, media?:NoteMedia) {
    if(!this.loaded||this.options.preview||this.closed){this.options.onError?.("请等画板打开后再拖入笔记。");return;}
    this.send({type:"note",link,x,y,excerpt,media});
  }
  dropText(text:string, x:number, y:number) {
    if (this.loaded && !this.options.preview) this.send({type:"text-drop", text, x, y});
    else this.options.onError?.("请等画板打开后再拖入文字。");
  }
  file(path:string, data:ArrayBuffer, x:number, y:number) {
    if (this.loaded && !this.options.preview) this.send({type:"file", path, data, x, y});
    else this.options.onError?.("请等画板打开后再拖入附件。");
  }
  markdown() {
    if (!this.loaded || this.options.preview) return;
    this.exporting = true;
    this.send({type:"markdown"});
  }

  private fail(message:string) {
    if (this.closed) return;
    this.destroy();
    const detail=message==="Canvas 2D unavailable"?"无法创建 Canvas 2D 绘图环境":String(message).slice(0,300);
    this.options.onStartupIssue(this.phase+"失败 · "+detail);
  }

  destroy() {
    if (this.closed) return;
    this.closed = true;
    this.options.workbench.release();
    this.endHandshake();
    this.initial = undefined;
    this.win.clearTimeout(this.startup);
    this.win.removeEventListener("message", this.connect);
    this.iframe.removeEventListener("load",this.checkDocument);
    this.connectedWindow=undefined;
    for (const id of this.pending.keys()) this.take(id)?.reject(new Error("画板已关闭。"));
    for (const cancel of this.queries) cancel();
    this.port?.close();
    this.port = undefined;
    this.iframe.remove();
    if (this.url) URL.revokeObjectURL(this.url);
  }
}
