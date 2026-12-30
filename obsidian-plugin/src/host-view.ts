import {FileView, Menu, Notice, type TFile, type WorkspaceLeaf} from "obsidian";
import type MapItOut from "./main.ts";
import {BoardFrame} from "./frame.ts";
import {editorStartups} from "./startup-queue.ts";
import type {PreferenceChange} from "../../platform/obsidian/protocol.ts";
import type {RescueIssue} from "../../core/document-rescue.ts";
import {BoardSnapshots} from "./host-snapshots.ts";
import {bindNoteDrop, chooseVaultFile, exportNote, openNote} from "./notes.ts";
import {BoardStorage, readBoard} from "./storage.ts";
import {exportCopy,intactBoard} from "./interchange.ts";
import {isId} from "../../core/id.ts";
import {copyObjectLink,showOutgoing} from "./board-actions.ts";
import {LiveNotes} from "./live-notes.ts";
import {LiveReader} from "./live-reader.ts";

import {BOARD_VIEW} from "./open-board.ts";
export {BOARD_VIEW};
const recentLoads=new WeakMap<WorkspaceLeaf,number>();
// Learn only from a completed startup. Never persist an environment-specific
// workaround in the vault or carry it into another window.
const compatibilityWindows = new WeakSet<Document>();
// A renamed file keeps its identity, but an external write can change its
// contents before the newly created leaf becomes visible. Match both.
const reports = new WeakMap<TFile,{hash:string;issues:readonly RescueIssue[]}>();
async function reportHash(data:ArrayBuffer){
  try{return new Uint8Array(await crypto.subtle.digest("SHA-256",data)).join(".");}
  catch{return undefined;} // Missing diagnostics must never prevent a verified copy.
}

function describe(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/** One file and frame per instance. Late replies always belong to this session. */
class BoardSession {
  readonly frame: BoardFrame;
  readonly notes: LiveNotes;
  readonly reader: LiveReader;
  readonly storage: BoardStorage;
  private readonly snapshots: BoardSnapshots;
  private readonly unbind: () => void;
  private readonly view: BoardView;
  private timer?: ReturnType<typeof setTimeout>;
  private deadline?: number;
  private ready = false;
  private closing?: Promise<void>;
  private pending?: Promise<boolean>;
  private stale = false;
  private recovering = false;

  constructor(view: BoardView, panel: HTMLElement, file: TFile, data: ArrayBuffer, release: () => void, reconnect?: () => void,
              rescueIssues?:readonly RescueIssue[]) {
    this.view = view;
    const plugin = view.plugin;
    this.storage = new BoardStorage(plugin.app.vault, file, data);
    this.snapshots = new BoardSnapshots((flush,saved) => this.frame.snapshot(flush,saved));
    let restoring=false;
    const protectOriginal=()=>{
      this.recovering=true;
      this.ready=false;
      clearTimeout(this.timer);
      this.frame.iframe.inert=true;
      view.status("正在恢复画板副本，原件保持不变…");
    };
    this.frame = new BoardFrame(panel, data, {
      workbench: plugin.workbench,
      compatibility: !reconnect,
      onMissingConnection: reconnect,
      onInterrupted:()=>{
        release();
        if(!this.closing&&!this.recovering)void view.reconnect(this);
      },
      title: file.basename, dark: view.dark(), preview: false,
      rescueIssues,
      mode: plugin.settings.mode,
      preferences:plugin.settings.preferences,
      theme:plugin.settings.theme,
      onPreference:change=>plugin.updatePreference(change),
      onTheme:theme=>{
        plugin.settings.theme=theme;
        void plugin.preferences();
      },
      onMode: mode => {
        plugin.settings.mode = mode;
        void plugin.persist();
      },
      onReady: recovered => {
        release();
        if(this.recovering)return;
        if(recovered){protectOriginal();return;}
        if(!this.closing)reports.delete(file);
        if (!reconnect && !this.closing) compatibilityWindows.add(panel.ownerDocument);
        this.ready = true;
        if(!this.closing)this.frame.iframe.classList.add("mgc-ready");
        void this.notes.restore();
        this.report();
      },
      onChange: revision => {
        if(this.recovering)return;
        this.snapshots.change(revision);
        this.schedule();
        this.report();
      },
      onSave: () => void this.save(),
      onMenu:(x,y,noteId)=>{
        if(this.ready&&!this.closing&&this.frame.iframe.isConnected)view.vaultMenu(x,y,noteId);
      },
      onRestoreCopy:(bytes,automatic,issues)=>{
        if(this.closing||restoring||this.recovering&&!automatic)return;
        restoring=true;
        if(automatic){
          // A fallback can arrive before "loaded". It must never become
          // an editable session whose save target is the damaged original.
          protectOriginal();
          release();
        }
        void this.restoreCopy(bytes,automatic,issues).finally(()=>{if(!automatic)restoring=false;});
      },
      onBeforeClose: async () => {
        return await this.save() && !this.snapshots.dirty && !this.closing;
      },
      onOpen: link => void openNote(plugin, this.storage.target, link).catch(error => new Notice(describe(error))),
      onMarkdown: (title, text) => void exportNote(plugin, this.storage.target, title, text)
        .catch(error => new Notice(describe(error))),
      onError: message => {
        if(!this.recovering){view.status(message,true);return;}
        view.status(message,true,"重试",()=>void view.reload());
        view.offerVersions(file);
      },
      onStartupIssue: message => {
        release();
        if(this.closing||this.ready||this.recovering)return;
        view.status(message,true,"重试",()=>{
          if(this.ready||this.closing)return;
          compatibilityWindows.delete(panel.ownerDocument);
          void view.reload();
        });
        view.offerVersions(file);
      },
    });
    this.unbind = bindNoteDrop(plugin, this.frame, file);
    this.notes = new LiveNotes(plugin,this.frame,file);
    this.reader = new LiveReader(plugin,this.frame);
  }

  canReveal(file:TFile){
    return !this.closing&&!this.recovering&&!this.stale&&!this.frame.disposed&&this.storage.target===file;
  }

  private async restoreCopy(data:ArrayBuffer,automatic:boolean,issues?:readonly RescueIssue[]){
    const {plugin}=this.view;
    const original=this.storage.target;
    try{
      if(!await intactBoard(new Blob([data])))throw new Error("画板版本不完整。");
      const hash=issues&&await reportHash(data);
      // Do not redirect a still-editable original when picking an old version.
      const copy=await new BoardStorage(plugin.app.vault,original,data).copy(data,"恢复副本");
      if(hash&&issues)reports.set(copy,{hash,issues});
      plugin.versions.remember(copy,data);
      const message=(automatic?"已保留受损原件，恢复副本已保存到 ":"已将所选版本另存到 ")+copy.path;
      new Notice(message,10000);
      if(this.closing)return;
      const open=async()=>{
        try{await plugin.app.workspace.getLeaf("tab").openFile(copy);}
        catch{new Notice("副本已保存到 "+copy.path+"，请从库中打开。",10000);}
      };
      if(automatic)this.view.status(message,true,"打开副本",()=>void open());
      await open();
    }catch(error){
      const message="恢复副本失败，原件未改动 · "+describe(error);
      if(automatic&&!this.closing){
        this.view.status(message,true,"重试",()=>void this.restoreCopy(data,true,issues));
        this.view.offerVersions(original);
      }else new Notice(message,10000);
    }
  }

  schedule() {
    clearTimeout(this.timer);
    if (this.closing || this.recovering || !this.snapshots.dirty) return;
    // Continuous pen strokes must not keep postponing the next write.
    const now = performance.now();
    this.deadline ??= now + 5000;
    const delay = Math.min(this.view.plugin.settings.autosave, this.deadline - now);
    this.timer = setTimeout(() => void this.save(false), Math.max(0, delay));
  }

  private report() {
    if (this.closing || !this.ready) return;
    const file = this.storage.target;
    if (this.stale) {
      this.view.status("库中的画板已更改。继续编辑将另存副本。", true, "重新载入", () => void this.view.reload());
    } else if (file !== this.storage.original) {
      this.view.status((this.snapshots.dirty ? "正在编辑副本 · " : "已保存到副本 · ") + file.name,
        true, "打开副本", () => void this.view.leaf.openFile(file));
    } else {
      this.view.status("");
    }
  }

  async checkExternal(file: TFile) {
    if (file !== this.storage.target || this.closing) return;
    try {
      const changed = await this.storage.changed();
      if (file === this.storage.target && !this.closing && changed !== this.stale) {
        this.stale = changed;
        this.report();
      }
    } catch (error) {
      if (!this.closing) this.view.status("无法检查外部修改 · " + describe(error), true);
    }
  }

  rename(file: TFile) {
    if (file !== this.storage.target || this.closing) return;
    this.frame.rename(file.basename);
    this.report();
  }

  exportCanvas(){
    if(!this.ready||this.closing||this.recovering)return;
    // Export must share the encoder queue. An out-of-order reply from a
    // second encoder could otherwise displace the pending save receipt.
    void exportCopy(this.view.plugin,this.storage.target,this.snapshots.read(true));
  }

  // Serialize *captures* too. A slow encoder must not overwrite a later save.
  save(flush = true): Promise<boolean> {
    if (this.closing) return this.closing.then(() => false);
    if (!this.ready || this.recovering) return Promise.resolve(false);
    clearTimeout(this.timer);
    this.deadline = undefined;
    const run = () => this.persist(flush);
    const request = this.pending ? this.pending.then(run) : run();
    this.pending = request;
    return request.finally(() => { if (this.pending === request) this.pending = undefined; });
  }

  private async persist(flush: boolean): Promise<boolean> {
    const snapshots = this.snapshots;
    if (!flush && !snapshots.dirty) return true;
    try {
      const snapshot = await snapshots.read(flush,this.storage.savedBytes).catch(error => {
        // A detached iframe cannot answer. The last archive still goes through
        // the same conflict check, never through an unconditional write.
        if (this.closing && snapshots.currentBackup) return snapshots.currentBackup;
        throw error;
      });
      if(this.recovering)return false;
      if (!snapshots.dirty) {
        snapshots.saved(snapshot.revision);
        this.report();
        return true;
      }
      const previous = this.storage.target;
      const file = await this.storage.write(snapshot.data);
      this.view.plugin.versions.remember(file,snapshot.data);
      this.view.plugin.indexes.saved(file);
      this.stale = false;
      snapshots.saved(snapshot.revision);
      if (file !== previous) {
        this.notes.close();
        this.reader.close();
        new Notice("原文件已变更，编辑已保留到 " + file.path, 10000);
        this.frame.rename(file.basename);
      }
      this.frame.saved(snapshot.revision, "",snapshot.data);
      this.report();
      if (snapshots.dirty) this.schedule();
      return true;
    } catch (error) {
      if (!this.closing) this.view.status("保存失败 · " + describe(error), true, "重试", () => void this.save());
      return false;
    }
  }

  close() {
    if (this.closing) return this.closing;
    clearTimeout(this.timer);
    this.unbind();
    this.notes.close();
    this.reader.close();
    this.snapshots.stop();
    this.frame.iframe.inert = true;
    // Start flushing synchronously while the frame may still be attached.
    const flush = this.save();
    this.closing = flush.then(async () => {
      if (!this.snapshots.dirty) return;
      const snapshot = this.snapshots.cached;
      if (snapshot) {
        const target = await this.storage.copy(snapshot.data, "恢复副本");
        this.view.plugin.versions.remember(target,snapshot.data);
        this.snapshots.saved(snapshot.revision);
        new Notice("关闭时未能写回原件，已保留 " + target.path, 10000);
      }
      if (this.snapshots.dirty) throw new Error("未取得最后一次修改，请检查画板。");
    }).catch(error => {
      new Notice(this.storage.target.name + " 关闭时保存失败 · " + describe(error), 0);
    }).finally(() => this.frame.destroy());
    return this.closing;
  }
}

export class BoardView extends FileView {
  readonly plugin: MapItOut;
  private panel!: HTMLElement;
  private statusEl!: HTMLElement;
  private session?: BoardSession;
  private targetId?:string;
  private cancelStartup?: () => void;
  private version = 0;
  private requested?:TFile;
  private interrupts:number[]=[];

  constructor(leaf: WorkspaceLeaf, plugin: MapItOut) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType() { return BOARD_VIEW; }
  getIcon() { return "layout-dashboard"; }
  canAcceptExtension(extension: string) { return extension === "mgcanvas"; }

  onPaneMenu(menu:Menu,source:string) {
    super.onPaneMenu(menu,source);
    this.addNoteActions(menu);
  }

  vaultMenu(x:number,y:number,noteId?:string){
    const menu=new Menu();
    this.addNoteActions(menu,noteId);
    menu.addItem(item=>item.setTitle("导出为 Markdown 笔记").setIcon("file-output").onClick(()=>this.markdown()));
    menu.addItem(item=>item.setTitle("导出为 JSON Canvas 副本").setIcon("layout-dashboard").onClick(()=>this.exportCanvas()));
    this.session?.frame.iframe.blur();
    menu.showAtPosition({x,y,left:true},this.contentEl.ownerDocument);
  }

  private addNoteActions(menu:Menu,noteId?:string){
    menu.addItem(item=>item.setTitle("搜索库内画板正文和标签").setIcon("search").onClick(()=>this.plugin.searchBoards?.()));
    menu.addItem(item=>item.setTitle("查看画板出链").setIcon("external-link").onClick(()=>this.noteAction("outgoing")));
    menu.addSeparator();
    menu.addItem(item=>item.setTitle("插入库内笔记、图片或附件").setIcon("paperclip").onClick(()=>this.insertVaultFile()));
    menu.addItem(item=>item.setTitle("插入笔记标题或块").setIcon("heading").onClick(()=>this.insertVaultFile(true)));
    menu.addItem(item=>item.setTitle("插入实时笔记").setIcon("file-sync").onClick(()=>this.noteAction("insert-live")));
    const follow=noteId&&this.session?.notes.followLabel(noteId);
    menu.addItem(item=>item.setTitle(follow||"跟随或停止跟随选中笔记").setIcon("refresh-cw").onClick(()=>this.noteAction("follow")));
    menu.addItem(item=>item.setTitle("实时阅读选中的笔记").setIcon("book-open").onClick(()=>this.noteAction("read")));
    menu.addItem(item=>item.setTitle("管理实时笔记").setIcon("list-checks").onClick(()=>this.noteAction("manage")));
    menu.addSeparator();
    menu.addItem(item=>item.setTitle("复制选中对象链接").setIcon("link").onClick(()=>this.noteAction("link")));
    menu.addItem(item=>item.setTitle("复制选中对象嵌入语法").setIcon("code").onClick(()=>this.noteAction("embed")));
    menu.addSeparator();
    menu.addItem(item=>item.setTitle("生成并随保存更新画板索引笔记").setIcon("file-search").onClick(()=>this.indexNote()));
  }

  setEphemeralState(state:unknown) {
    super.setEphemeralState(state);
    if(!state||typeof state!=="object"||!("subpath" in state)||typeof state.subpath!=="string")return;
    const id=state.subpath.startsWith("#^")&&state.subpath.slice(2);
    if(!isId(id))return;
    this.targetId=id;
    this.session?.frame.focusObject(id);
  }

  protected async onOpen() {
    this.contentEl.addClass("mgc-view");
    this.panel = this.contentEl.createDiv({cls: "mgc-panel"});
    this.statusEl = this.contentEl.createDiv({cls: "mgc-status", attr: {role: "status"}});
    const doc=this.contentEl.ownerDocument;
    this.registerDomEvent(doc,"visibilitychange",()=>{
      // Minimized windows can throttle the autosave timer.
      if(doc.hidden&&this.contentEl.getClientRects().length)void this.session?.save(false);
    });
    this.registerEvent(this.app.vault.on("modify", file => {
      if (this.session?.storage.target === file) void this.session.checkExternal(this.session.storage.target);
    }));
    this.registerEvent(this.app.workspace.on("css-change", () => this.session?.frame.theme(this.dark(),this.plugin.settings.theme)));
    this.registerEvent(this.app.workspace.on("quit", tasks => tasks.addPromise(this.save().then(()=>this.plugin.versions.pending))));
  }

  dark() {
    const value = this.plugin.settings.theme;
    return value === "dark" || value === "system" && this.contentEl.ownerDocument.body.classList.contains("theme-dark");
  }

  preferenceChanged(change:PreferenceChange) {
    this.session?.frame.preference(change);
  }

  settingsChanged() {
    this.session?.frame.theme(this.dark(),this.plugin.settings.theme);
    this.session?.schedule();
  }

  status(text: string, warning = false, button?: string, action?: () => void) {
    this.statusEl.setText(text);
    this.statusEl.toggleClass("is-warning", warning);
    if (button && action) this.statusEl.createEl("button", {text: button}).onclick = action;
  }

  offerVersions(file:TFile){
    this.statusEl.createEl("button",{text:"从本机历史恢复"}).onclick=()=>void this.plugin.versions.recover(file.path);
  }

  async onLoadFile(file: TFile) {
    if(this.requested===file&&!this.session?.frame.disposed)return;
    this.interrupts=[];
    // Do not delay the first open or switching back to a mounted tab.
    // During rapid file navigation, wait for the selection to settle before
    // reading another archive and parsing the entire editor in a new iframe.
    const now=performance.now(),last=recentLoads.get(this.leaf);
    recentLoads.set(this.leaf,now);
    await this.loadBoard(file,!compatibilityWindows.has(this.panel.ownerDocument),last!==undefined&&now-last<600);
  }

  canReveal(file:TFile){
    return this.requested===file&&this.file===file&&(!this.session||this.session.canReveal(file));
  }

  async reconnect(session:BoardSession){
    const version=this.version,file=this.requested;
    if(!file||this.session!==session||file!==session.storage.original)return;
    this.status("正在重新连接画板…");
    // Destroying the lost channel rejects captures immediately. Wait for any
    // write in flight, including its conflict checks, before reopening.
    await session.close();
    if(version!==this.version||this.session!==session)return;
    const target=session.storage.target;
    try{
      if(target!==file){
        await this.leaf.openFile(target);
        return;
      }
      const now=performance.now();
      this.interrupts=this.interrupts.filter(time=>now-time<10000);
      if(this.interrupts.length>=3)throw new Error("画板窗口多次断开，已暂停自动重连");
      this.interrupts.push(now);
      await this.loadBoard(file,!compatibilityWindows.has(this.panel.ownerDocument),true);
    }catch(error){
      if(this.version===version)this.status(describe(error),true,"重试",()=>void this.reload());
    }
  }

  private async loadBoard(file: TFile, mayReconnect: boolean, defer=false) {
    const version = ++this.version;
    this.requested=file;
    this.cancelStartup?.();
    await this.session?.close();
    if (this.version !== version) return;
    this.session = undefined;
    this.panel.empty();
    this.status(mayReconnect ? "正在载入画板…" : "正在切换到兼容连接…");
    // Obsidian may wait for onLoadFile before making a leaf visible.
    if(!defer)return this.startWhenVisible(file, version, mayReconnect);
    const timer=setTimeout(()=>{
      if(this.version===version)this.startWhenVisible(file,version,mayReconnect);
    },140);
    this.cancelStartup=()=>clearTimeout(timer);
  }

  private startWhenVisible(file: TFile, version: number, mayReconnect: boolean) {
    const panel = this.panel, doc = panel.ownerDocument;
    const queue = editorStartups(doc);
    const priority = () => {
      if (doc.hidden || !panel.isConnected || !panel.clientWidth || !panel.clientHeight) return 0;
      return this.app.workspace.getActiveViewOfType(BoardView) === this ? 2 : 1;
    };
    const wake = () => queue.wake();
    const observer = new ResizeObserver(wake);
    observer.observe(panel);
    // During workspace restoration the first two paints can both see a
    // zero-height leaf. Some Electron builds then omit the resize notification.
    const workspace = this.app.workspace;
    const layout = workspace.on("layout-change", wake);
    const active = workspace.on("active-leaf-change", wake);
    const settled = setTimeout(wake, 500);
    doc.addEventListener("visibilitychange", wake);
    const unwatch = () => {
      clearTimeout(settled);
      workspace.offref(layout);
      workspace.offref(active);
      observer.disconnect();
      doc.removeEventListener("visibilitychange", wake);
    };
    let slowRead: ReturnType<typeof setTimeout> | undefined;
    const cancel = queue.enqueue(priority, async release => {
      unwatch();
      slowRead = setTimeout(() => {
        if (this.version === version)
          this.status("读取画板文件较慢，可继续等待或重试。", true, "重试", () => void this.reload());
      }, 15000);
      try {
        const reading = readBoard(this.app.vault, file);
        this.plugin.workbench.prepare();
        const data = await reading;
        const report=reports.get(file);
        const issues=report&&report.hash===await reportHash(data)?report.issues:undefined;
        clearTimeout(slowRead);
        if (this.version !== version) return; // Already cancelled by unload or reload.
        if (!priority()) {
          // Re-read on activation instead of retaining stale, potentially large bytes.
          release();
          this.startWhenVisible(file, version, mayReconnect);
          return;
        }
        this.status(mayReconnect ? "正在载入编辑器…" : "正在通过兼容方式连接编辑器…");
        const reconnect = () => {
          if (this.version === version) void this.loadBoard(file, false);
        };
        this.session = new BoardSession(this, panel, file, data, release, mayReconnect ? reconnect : undefined,issues);
        if(this.targetId)this.session.frame.focusObject(this.targetId);
      } catch (error) {
        clearTimeout(slowRead);
        release();
        if (this.version === version){
          this.requested=undefined;
          this.status("无法打开画板 · " + describe(error), true, "重试", () => void this.reload());
          this.offerVersions(file);
        }
      }
    });
    this.cancelStartup = () => { clearTimeout(slowRead); unwatch(); cancel(); };
  }

  async reload() {
    this.interrupts=[];
    if (this.file) await this.loadBoard(this.file,!compatibilityWindows.has(this.panel.ownerDocument));
  }
  async onRename(file: TFile) {
    await super.onRename(file);
    this.session?.rename(file);
  }
  async save() { await this.session?.save(); }
  async indexNote(stop=false){
    const session=this.session;
    if(!session)return;
    if(stop){
      this.plugin.indexes.stop(session.storage.target.path);
      new Notice("已停止更新，现有索引笔记仍保留在库中。");
      return;
    }
    if(await session.save()&&this.session===session)this.plugin.indexes.run(session.storage.target,true);
  }
  insertVaultFile(section=false) {
    const session=this.session;
    if(session)chooseVaultFile(this.plugin,session.frame,session.storage.target,section);
  }
  async noteAction(action:"link"|"embed"|"outgoing"|"follow"|"read"|"insert-live"|"manage"){
    const session=this.session;
    if(!session){new Notice("请等画板打开后再试。");return;}
    const {frame,storage,notes,reader}=session;
    try{
      if(action==="follow")await notes.choose();
      else if(action==="read")await reader.open(storage.target);
      else if(action==="manage")notes.manage();
      else if(action==="insert-live")chooseVaultFile(this.plugin,frame,storage.target,false,
        (file,subpath)=>notes.confirm(file,subpath));
      else if(action==="outgoing")await showOutgoing(this.plugin,frame,storage.target);
      else await copyObjectLink(frame,storage.target,action==="embed");
    }catch(error){new Notice(describe(error));}
  }
  markdown() { this.session?.frame.markdown(); }
  history() { this.session?.frame.history(); }
  exportCanvas() { this.session?.exportCanvas(); }

  async disposeBoard() {
    this.targetId=undefined;
    this.requested=undefined;
    const version = ++this.version;
    this.cancelStartup?.();
    this.cancelStartup = undefined;
    await this.session?.close();
    if (this.version === version) this.session = undefined;
  }

  async onUnloadFile(file: TFile) {
    if(this.requested&&this.requested!==file)return;
    await this.disposeBoard();
  }
  protected async onClose() {
    await this.disposeBoard();
  }
}
