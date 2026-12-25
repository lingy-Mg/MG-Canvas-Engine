import {FileView, Notice, type Menu, type TFile, type WorkspaceLeaf} from "obsidian";
import type MapItOut from "./main.ts";
import {BoardFrame} from "./frame.ts";
import {editorStartups} from "./startup-queue.ts";
import type {PreferenceChange} from "../../platform/obsidian/protocol.ts";
import {BoardSnapshots} from "./host-snapshots.ts";
import {bindNoteDrop, chooseVaultFile, exportNote, openNote} from "./notes.ts";
import {BoardStorage, readBoard} from "./storage.ts";
import {exportCopy} from "./interchange.ts";

export const BOARD_VIEW = "mgcanvas-board";
// Learn only from a completed startup. Never persist an environment-specific
// workaround in the vault or carry it into another window.
const compatibilityWindows = new WeakSet<Document>();

function describe(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/** One file and frame per instance. Late replies always belong to this session. */
class BoardSession {
  readonly frame: BoardFrame;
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

  constructor(view: BoardView, panel: HTMLElement, file: TFile, data: ArrayBuffer, release: () => void, reconnect?: () => void) {
    this.view = view;
    const plugin = view.plugin;
    this.storage = new BoardStorage(plugin.app.vault, file, data);
    this.snapshots = new BoardSnapshots(flush => this.frame.snapshot(flush));
    this.frame = new BoardFrame(panel, data, {
      workbench: plugin.workbench,
      compatibility: !reconnect,
      onMissingConnection: reconnect,
      title: file.basename, dark: view.dark(), preview: false,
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
      onReady: () => {
        release();
        if (!reconnect && !this.closing) compatibilityWindows.add(panel.ownerDocument);
        this.ready = true;
        this.report();
      },
      onChange: revision => {
        this.snapshots.change(revision);
        this.schedule();
        this.report();
      },
      onSave: () => void this.save(),
      onBeforeClose: async () => {
        return await this.save() && !this.snapshots.dirty && !this.closing;
      },
      onOpen: link => void openNote(plugin, this.storage.target, link).catch(error => new Notice(describe(error))),
      onMarkdown: (title, text) => void exportNote(plugin, this.storage.target, title, text)
        .catch(error => new Notice(describe(error))),
      onError: message => view.status(message, true),
      onStartupIssue: message => {
        release();
        if(this.closing||this.ready)return;
        view.status(message,true,"重试",()=>{
          if(this.ready||this.closing)return;
          compatibilityWindows.delete(panel.ownerDocument);
          void view.reload();
        });
      },
    });
    this.unbind = bindNoteDrop(plugin, this.frame, file);
  }

  schedule() {
    clearTimeout(this.timer);
    if (this.closing || !this.snapshots.dirty) return;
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

  // Serialize *captures* too. A slow encoder must not overwrite a later save.
  save(flush = true): Promise<boolean> {
    if (this.closing) return this.closing.then(() => false);
    if (!this.ready) return Promise.resolve(false);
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
      const snapshot = await snapshots.read(flush).catch(error => {
        // A detached iframe cannot answer. The last archive still goes through
        // the same conflict check, never through an unconditional write.
        if (this.closing && snapshots.cached) return snapshots.cached;
        throw error;
      });
      if (!snapshots.dirty) {
        snapshots.saved(snapshot.revision);
        this.report();
        return true;
      }
      const previous = this.storage.target;
      const file = await this.storage.write(snapshot.data);
      this.stale = false;
      snapshots.saved(snapshot.revision);
      if (file !== previous) {
        new Notice("原文件已变更，编辑已保留到 " + file.path, 10000);
        this.frame.rename(file.basename);
      }
      this.frame.saved(snapshot.revision, "");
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
    this.snapshots.stop();
    this.frame.iframe.inert = true;
    // Start flushing synchronously while the frame may still be attached.
    const flush = this.save();
    this.closing = flush.then(async () => {
      if (!this.snapshots.dirty) return;
      const snapshot = this.snapshots.cached;
      if (snapshot) {
        const target = await this.storage.copy(snapshot.data, "恢复副本");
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
  private cancelStartup?: () => void;
  private version = 0;

  constructor(leaf: WorkspaceLeaf, plugin: MapItOut) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType() { return BOARD_VIEW; }
  getIcon() { return "layout-dashboard"; }
  canAcceptExtension(extension: string) { return extension === "mgcanvas"; }

  onPaneMenu(menu:Menu,source:string) {
    super.onPaneMenu(menu,source);
    menu.addItem(item=>item.setTitle("插入库内笔记、图片或附件").setIcon("paperclip").onClick(()=>this.insertVaultFile()));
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
    this.registerEvent(this.app.workspace.on("quit", tasks => tasks.addPromise(this.save())));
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

  async onLoadFile(file: TFile) {
    await this.loadBoard(file, !compatibilityWindows.has(this.panel.ownerDocument));
  }

  private async loadBoard(file: TFile, mayReconnect: boolean) {
    const version = ++this.version;
    this.cancelStartup?.();
    await this.session?.close();
    if (this.version !== version) return;
    this.session = undefined;
    this.panel.empty();
    this.status(mayReconnect ? "正在载入画板…" : "正在切换到兼容连接…");
    // Obsidian may wait for onLoadFile before making a leaf visible.
    this.startWhenVisible(file, version, mayReconnect);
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
        const data = await readBoard(this.app.vault, file);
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
        this.session = new BoardSession(this, panel, file, data, release, mayReconnect ? reconnect : undefined);
      } catch (error) {
        clearTimeout(slowRead);
        release();
        if (this.version === version)
          this.status("无法打开画板 · " + describe(error), true, "重试", () => void this.reload());
      }
    });
    this.cancelStartup = () => { clearTimeout(slowRead); unwatch(); cancel(); };
  }

  async reload() { if (this.file) await this.onLoadFile(this.file); }
  async onRename(file: TFile) {
    await super.onRename(file);
    this.session?.rename(file);
  }
  async save() { await this.session?.save(); }
  insertVaultFile() {
    const session=this.session;
    if(session)chooseVaultFile(this.plugin,session.frame,session.storage.target);
  }
  markdown() { this.session?.frame.markdown(); }
  exportCanvas() {
    if (this.session) void exportCopy(this.plugin, this.session.storage.target, this.session.frame.snapshot(true));
  }

  async disposeBoard() {
    const version = ++this.version;
    this.cancelStartup?.();
    this.cancelStartup = undefined;
    await this.session?.close();
    if (this.version === version) this.session = undefined;
  }

  async onUnloadFile(_file: TFile) { await this.disposeBoard(); }
  protected async onClose() {
    await this.disposeBoard();
  }
}
