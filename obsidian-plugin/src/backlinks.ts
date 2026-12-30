import {MarkdownView, Modal, Notice, parseFrontMatterAliases, TFile, TFolder, type Plugin} from "obsidian";
import {BacklinkIndex, NoteAliases} from "./backlinks-index.ts";
import {BacklinkScanner} from "./backlinks-scan.ts";
import {openSource, registerBoardSearch, type BoardReader} from "./backlinks-search.ts";
import {boardModified} from "./storage.ts";

const indexes = new WeakMap<Plugin, BacklinkIndex<TFile>>();
type Preferences = {aliases: [string, string][]; save: () => Promise<void>};

function lookup(plugin: Plugin, board: TFile, path: string) {
  const {vault, metadataCache} = plugin.app;
  // Dragged cards retain their full vault path, including for files at root.
  return vault.getFileByPath(path) ?? vault.getFileByPath(path + ".md") ??
    metadataCache.getFirstLinkpathDest(path, board.path);
}

export function resolveBoardNote(plugin: Plugin, board: TFile, path: string) {
  const index = indexes.get(plugin);
  return index ? index.resolve(path, board) : lookup(plugin, board, path) ?? undefined;
}

type Sources=ReturnType<BacklinkIndex<TFile>["sources"]>;
function boardButtons(plugin: Plugin, host: HTMLElement, boards: Sources, modal?: Modal) {
  const list = host.createDiv({cls: "mgc-backlinks-list"});
  let row=0, column=0;
  function showMore() {
    for (let count=0; row<boards.length && count<40; count++) {
      const {board,ids}=boards[row], id=ids[column];
      const text=board.path+(ids.length>1?" · 对象 "+(column+1)+"/"+ids.length:"");
      const button=list.createEl("button",{text,type:"button"});
      if (id) button.title="定位到 "+board.path+"#^"+id;
      button.onclick=event=>{
        modal?.close();
        openSource(plugin,board,id,event.ctrlKey||event.metaKey);
      };
      if (++column>=ids.length) { column=0; row++; }
    }
    if (row>=boards.length) return;
    const more=list.createEl("button",{text:"显示更多引用",type:"button"});
    more.onclick=()=>{more.remove();showMore();};
  }
  showMore();
}

/** Board references are plugin-owned. Neither note text nor Obsidian's internal
 * Markdown cache is modified. The same index serves all windows and panes. */
export function registerBacklinks(plugin: Plugin, readLinks: BoardReader,
    preferences: Preferences) {
  const {workspace, vault, metadataCache} = plugin.app;
  const search=registerBoardSearch(plugin,readLinks);
  const aliases = new NoteAliases<TFile>(()=>vault.getMarkdownFiles(),
    file=>parseFrontMatterAliases(metadataCache.getFileCache(file)?.frontmatter??null));
  const index = new BacklinkIndex<TFile>(
    (path, board) => lookup(plugin, board, path),
    path => vault.getFileByPath(path), preferences.aliases, aliases);
  indexes.set(plugin, index);
  const panels = new Map<MarkdownView, HTMLDetailsElement>();
  const displayed = new WeakMap<HTMLDetailsElement,Sources>();
  const scanner = new BacklinkScanner(index, plugin.app, async (file,source)=>
    (await readLinks(file,source)).filter(ref=>"target" in ref),
    file => file.extension === "mgcanvas" && vault.getFileByPath(file.path) === file, refreshIndex);
  let disposed = false, started = false;
  let resolvePending = false, resolveAll = false, awaitMetadata = true;
  let refresh: ReturnType<typeof setTimeout> | undefined;
  let pendingViews: ReturnType<typeof setTimeout> | undefined;
  let dialog: {modal: Modal; note: TFile} | undefined;

  // One tab switch can emit all three workspace events in the same turn.
  // No board-only activation needs to scan all of the Markdown panes.
  function updateViews(){
    if(disposed||pendingViews!==undefined)return;
    pendingViews=setTimeout(render,0);
  }

  function render() {
    clearTimeout(pendingViews);
    pendingViews=undefined;
    if (disposed) return;
    const previous = new Set(panels.keys());
    for (const leaf of workspace.getLeavesOfType("markdown")) {
      const view = leaf.view;
      if (!(view instanceof MarkdownView) || !view.file) continue;
      const boards = index.sources(view.file);
      if (!boards.length) continue;
      previous.delete(view);
      let panel = panels.get(view);
      if (!panel) {
        panel = view.contentEl.ownerDocument.createElement("details");
        panel.className = "mgc-backlinks";
        panel.open = true;
        panels.set(view, panel);
      }
      if (panel.parentElement !== view.contentEl) view.contentEl.appendChild(panel);
      if (displayed.get(panel)===boards) continue;
      displayed.set(panel,boards);
      panel.empty();
      panel.createEl("summary", {text: "引用这篇笔记的画板 (" + boards.length + ")"});
      boardButtons(plugin, panel, boards);
    }
    for (const view of previous) {
      panels.get(view)?.remove();
      panels.delete(view);
    }
    if (dialog) {
      const {busy: scanning, failed} = scanner;
      const {note, modal} = dialog;
      const boards = index.sources(note);
      modal.contentEl.empty();
      if (!boards.length && !scanning) modal.contentEl.createEl("p", {text: "没有画板引用这篇笔记。"});
      else boardButtons(plugin, modal.contentEl, boards, modal);
      if (scanning) modal.contentEl.createEl("p", {text: "正在检查画板…"});
      if (failed.size) modal.contentEl.createEl("p", {text: failed.size + " 个画板暂时无法读取。"});
    }
  }

  function rebuild() {
    resolveAll=true;
    awaitMetadata=true;
    refreshIndex(true);
  }

  function refreshIndex(resolve: boolean) {
    resolvePending ||= resolve;
    if (!started || disposed || refresh !== undefined) return;
    refresh = setTimeout(() => {
      refresh = undefined;
      const scanning = scanner.busy;
      if (!scanning) scanner.flush();
      if (resolvePending) {
        const aliases = resolveAll ? index.rebuild(!scanning) : index.sync(!scanning);
        resolveAll=false;
        resolvePending = scanning && aliases.length > 0;
        if (!scanning && JSON.stringify(aliases) !== JSON.stringify(preferences.aliases)) {
          preferences.aliases.length = 0;
          for (const pair of aliases) preferences.aliases.push(pair);
          void preferences.save().catch(error => new Notice("无法保存笔记改名记录 · " + String(error)));
        }
      }
      render();
    }, 100);
  }

  workspace.onLayoutReady(() => {
    if (disposed) return;
    started = true;
    void scanner.start(vault.getFiles());
  });
  plugin.addCommand({id: "rebuild-board-backlinks", name: "重新索引画板引用", callback: () => {
    resolveAll=true;
    void scanner.start(vault.getFiles(), true);
    new Notice("已开始重新索引画板引用");
  }});
  plugin.registerEvent(vault.on("create", file => {
    if (!started || !(file instanceof TFile)) return;
    if (file.extension === "md") rebuild();
    else scanner.update(file);
  }));
  plugin.registerEvent(vault.on("modify", file => {
    if (!(file instanceof TFile) || file.extension !== "mgcanvas") return;
    const saved = boardModified(file);
    if (started) scanner.update(file, saved);
  }));
  plugin.registerEvent(vault.on("delete", file => {
    if (file instanceof TFile && file.extension === "mgcanvas") scanner.remove(file);
    if (file instanceof TFile) aliases.remove(file);
    rebuild();
  }));
  plugin.registerEvent(vault.on("rename", (file, old) => {
    if (file instanceof TFolder) {
      const prefix = file.path + "/";
      for (const note of vault.getMarkdownFiles())
        if (note.path.startsWith(prefix)) index.rename(old + note.path.slice(file.path.length), note.path);
    } else if (file instanceof TFile) {
      aliases.update(file);
      index.rename(old, file.path);
      if (file.extension === "mgcanvas") scanner.update(file);
      else if (old.endsWith(".mgcanvas")) scanner.remove(file);
    }
    rebuild();
  }));
  // Editing ordinary note prose also emits "resolved". Only path changes,
  // metadata startup and a change in aliases can alter a board's targets.
  plugin.registerEvent(metadataCache.on("changed",file=>{if (aliases.update(file)) rebuild();}));
  plugin.registerEvent(metadataCache.on("resolved", ()=>{
    if (!awaitMetadata) return;
    awaitMetadata=false;
    resolveAll=true;
    refreshIndex(true);
  }));
  plugin.registerEvent(workspace.on("file-open",file=>{
    if(file?.extension==="md"||panels.size)updateViews();
  }));
  plugin.registerEvent(workspace.on("layout-change",updateViews));
  plugin.registerEvent(workspace.on("active-leaf-change",leaf=>{
    if(leaf?.view instanceof MarkdownView)updateViews();
  }));
  plugin.addCommand({id: "show-board-backlinks", name: "查看引用当前笔记的画板", checkCallback: checking => {
    const note = workspace.getActiveViewOfType(MarkdownView)?.file;
    if (!note) return false;
    if (!checking) {
      dialog?.modal.close();
      const modal = new Modal(plugin.app);
      modal.setTitle("引用「" + note.basename + "」的画板");
      modal.onClose = () => { if (dialog?.modal === modal) dialog = undefined; };
      dialog = {modal, note};
      modal.open();
      render();
    }
    return true;
  }});
  plugin.register(() => {
    disposed = true;
    clearTimeout(refresh);
    clearTimeout(pendingViews);
    scanner.dispose();
    dialog?.modal.close();
    indexes.delete(plugin);
    for (const panel of panels.values()) panel.remove();
    panels.clear();
  });
  return search;
}
