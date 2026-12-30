import {FuzzySuggestModal, Notice, Platform, Plugin, PluginSettingTab, requestUrl, requireApiVersion, Setting, TFile, TFolder} from "obsidian";
import {createPluginUpdateCheck} from "./plugin-update.ts";
import {importCopy, boardLinkReader} from "./interchange.ts";
import {registerBacklinks} from "./backlinks.ts";
import {IndexNotes} from "./index-notes.ts";
import {registerNoteCommands} from "./note-commands.ts";
import {registerBoardBases} from "./bases.ts";
import {blankBoard} from "../../platform/project-format.ts";
import {BOARD_VIEW, BoardView} from "./host-view.ts";
import {registerNotes} from "./notes.ts";
import {Workbench} from "./workbench.ts";
import {LocalVersions} from "./versions.ts";
import {boardSnapshots,createBoard,recoverBoard,recoverSnapshot,type BoardSnapshot} from "./storage.ts";
import {isPreference,readPreferences} from "../../platform/obsidian/board-preferences.ts";
import type {PreferenceChange} from "../../platform/obsidian/protocol.ts";

const delays = {"500": "0.5 秒", "1000": "1 秒", "3000": "3 秒"};
const themes = {system: "跟随 Obsidian", light: "浅色", dark: "深色"};

export default class MapItOut extends Plugin {
  readonly workbench = new Workbench(this);
  readonly versions = new LocalVersions(this.app);
  readonly indexes = new IndexNotes(this);
  searchBoards?:()=>void;
  private *openViews() {
    for (const leaf of this.app.workspace.getLeavesOfType(BOARD_VIEW))
      if (leaf.view instanceof BoardView) yield leaf.view;
  }
  settings = {theme:"system" as keyof typeof themes, autosave:1000, mode:"lite" as "lite"|"pro",
    includeNoteMedia:false, noteAliases:[] as [string,string][], preferences:readPreferences(null)};
  private saving = Promise.resolve();

  async onload() {
    const saved = await this.loadData();
    this.settings.preferences=readPreferences(saved?.preferences);
    this.settings.includeNoteMedia=saved?.includeNoteMedia===true;
    if (saved?.mode === "pro") this.settings.mode = "pro";
    if (Array.isArray(saved?.noteAliases)) this.settings.noteAliases = saved.noteAliases;
    if (typeof saved?.theme === "string" && Object.hasOwn(themes, saved.theme)) this.settings.theme = saved.theme;
    if (typeof saved?.autosave === "number" && Object.hasOwn(delays, saved.autosave)) this.settings.autosave = saved.autosave;
    this.registerView(BOARD_VIEW, leaf => new BoardView(leaf, this));
    this.registerExtensions(["mgcanvas"], BOARD_VIEW);
    this.registerHoverLinkSource("map-it-out",{display:"图个明白画板出链",defaultMod:true});
    this.addSettingTab(new BoardSettings(this));
    this.addRibbonIcon("layout-dashboard", "新建画板", () => this.create());
    this.addCommand({id: "new-board", name: "新建画板", callback: () => this.create()});
    this.addCommand({id:"recover-board", name:"从快照找回画板", callback:()=>this.recover()});
    this.addCommand({id:"local-versions", name:"从本机历史版本找回画板", callback:()=>this.versions.recover()});
    this.boardAction("board-history", "画板内历史版本", view => view.history());
    this.boardAction("save-board", "保存画板", view => void view.save());
    this.boardAction("insert-vault-file", "插入库内笔记、图片或附件", view => view.insertVaultFile());
    this.boardAction("insert-note-section","插入笔记标题或块",view=>view.insertVaultFile(true));
    this.boardAction("insert-live-note","插入实时笔记",view=>view.noteAction("insert-live"));
    this.boardAction("toggle-note-excerpt","跟随或停止跟随选中笔记",view=>view.noteAction("follow"));
    this.boardAction("read-live-note","实时阅读选中的笔记",view=>view.noteAction("read"));
    this.boardAction("manage-live-notes","管理实时笔记",view=>view.noteAction("manage"));
    this.boardAction("board-outgoing","查看画板出链",view=>view.noteAction("outgoing"));
    this.boardAction("copy-object-link","复制选中对象链接",view=>view.noteAction("link"));
    this.boardAction("copy-object-embed","复制选中对象嵌入语法",view=>view.noteAction("embed"));
    this.boardAction("board-index-note","生成并随保存更新画板索引笔记",view=>view.indexNote());
    this.boardAction("stop-board-index","停止更新画板索引笔记",view=>view.indexNote(true));
    this.boardAction("export-markdown", "导出为 Markdown 笔记", view => view.markdown());
    this.boardAction("export-canvas", "导出为 JSON Canvas 副本", view => view.exportCanvas());
    this.addCommand({id:"import-canvas", name:"从当前 JSON Canvas 导入副本", checkCallback: checking => {
      const file = this.app.workspace.getActiveFile();
      if (file?.extension !== "canvas") return false;
      if (!checking) void importCopy(this, file);
      return true;
    }});
    this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
      if (file instanceof TFile && file.extension === "canvas") menu.addItem(item =>
        item.setTitle("导入为图个明白画板副本").setIcon("file-input").onClick(() => importCopy(this,file)));
      if (file instanceof TFile && file.extension === "mgcanvas") menu.addItem(item =>
        item.setTitle("将写入前的备份另存为画板副本").setIcon("history").onClick(async () => {
          try {
            const copy = await recoverBoard(this.app.vault,file);
            new Notice("已将备份保存到 " + copy.path);
            await this.app.workspace.getLeaf("tab").openFile(copy);
          } catch (error) { new Notice("恢复备份失败 · " + String(error)); }
        }));
      if (file instanceof TFolder) menu.addItem(item => item.setTitle("新建图个明白画板")
        .setIcon("layout-dashboard").onClick(() => this.create(file)));
    }));
    registerNotes(this);
    registerNoteCommands(this);
    registerBoardBases(this);
    this.searchBoards=registerBacklinks(this, boardLinkReader(this), {
      aliases:this.settings.noteAliases, save:() => this.persist(),
    });
  }

  private boardAction(id: string, name: string, run: (view: BoardView) => void) {
    this.addCommand({id, name, checkCallback: checking => {
      const view = this.app.workspace.getActiveViewOfType(BoardView);
      if (view && !checking) run(view);
      return !!view;
    }});
  }

  private async recover() {
    const app=this.app;
    try {
      const snapshots=await boardSnapshots(app.vault);
      if (!snapshots.length) { new Notice("当前库没有可用的画板快照。"); return; }
      const picker=new class extends FuzzySuggestModal<BoardSnapshot> {
        getItems(){return snapshots;}
        getItemText(item:BoardSnapshot) {
          return item.name+" · "+(item.edit?"最近编辑":"写入前")+" · "+new Date(item.time).toLocaleString();
        }
        async onChooseItem(item:BoardSnapshot){
          try{
            const copy=await recoverSnapshot(app.vault,item);
            new Notice("已将快照保存到 "+copy.path);
            await app.workspace.getLeaf("tab").openFile(copy);
          }catch(error){new Notice("恢复快照失败 · "+String(error));}
        }
      }(app);
      picker.setPlaceholder("搜索画板快照，另存到库根目录");
      picker.open();
    } catch (error) { new Notice("读取快照失败 · "+String(error)); }
  }

  private async create(folder?: TFolder) {
    try {
      const {fileManager, workspace, vault} = this.app;
      const dir = folder ?? fileManager.getNewFileParent(workspace.getActiveFile()?.path ?? "");
      const file = await createBoard(vault, dir.path, "未命名画板", blankBoard);
      await workspace.getLeaf("tab").openFile(file);
    } catch (error) {
      new Notice("新建画板失败 · " + String(error));
    }
  }

  // Serialize writes from different panes, including mode and rename updates.
  persist() {
    const write=this.saving.then(()=>this.saveData(this.settings));
    this.saving=write.catch(()=>{new Notice("画板设置未能写入当前库。");});
    return this.saving;
  }

  updatePreference({key,value}:PreferenceChange) {
    const values=this.settings.preferences;
    if(!isPreference(key,value)||(values[key]??null)===value)return;
    if(value===null)delete values[key];
    else values[key]=value;
    for(const view of this.openViews())view.preferenceChanged({type:"preference",key,value});
    void this.persist();
  }

  async preferences() {
    for (const view of this.openViews()) view.settingsChanged();
    await this.persist();
  }

  onunload() {
    this.indexes.close();
    for (const view of this.openViews()) void view.disposeBoard();
    this.workbench.clear();
  }
}

class BoardSettings extends PluginSettingTab {
  private readonly owner: MapItOut;
  private readonly checkUpdate = createPluginUpdateCheck(requestUrl, requireApiVersion);
  constructor(plugin: MapItOut) {
    super(plugin.app, plugin);
    this.owner = plugin;
  }

  display() {
    const {containerEl, owner} = this;
    containerEl.empty();
    new Setting(containerEl).setName("工作台模式").setDesc("用于新打开的画板。画布齿轮中的偏好只保存在当前库。")
      .addDropdown(control=>control.addOptions({lite:"轻量模式",pro:"专业模式"}).setValue(owner.settings.mode)
        .onChange(value=>{
          owner.settings.mode=value==="pro"?"pro":"lite";
          return owner.persist();
        }));
    new Setting(containerEl).setName("复制含附件笔记的全文")
      .setDesc("插入含可读取附件的笔记时，将完整 Markdown（包括属性和注释）与附件一起存入画板。分享画板也会分享这些内容。默认只插入链接和摘录。")
      .addToggle(control=>control.setValue(owner.settings.includeNoteMedia).onChange(value=>{
        owner.settings.includeNoteMedia=value;
        return owner.persist();
      }));
    new Setting(containerEl).setName("画板主题").addDropdown(control => control
      .addOptions(themes).setValue(owner.settings.theme).onChange(value => {
        owner.settings.theme = value==="dark"||value==="light"?value:"system";
        return owner.preferences();
      }));
    new Setting(containerEl).setName("自动保存").setDesc("停止编辑后写入库中。原件有外部修改时另存副本。")
      .addDropdown(control => control.addOptions(delays).setValue(String(owner.settings.autosave)).onChange(value => {
        owner.settings.autosave = Number(value);
        return owner.preferences();
      }));
    new Setting(containerEl).setName("在本机保留画板历史版本")
      .setDesc("开启后，按库内路径保留最近 10 个不同的保存版本，含附件。关闭后已有版本仍保留。可用「从本机历史版本找回画板」另存副本。")
      .addToggle(control=>control.setValue(owner.versions.enabled()).onChange(value=>{
        control.setValue(owner.versions.setEnabled(value));
      }));
    if (!Platform.isDesktopApp || !owner.manifest.isDesktopOnly) return;
    const update = new Setting(containerEl).setName("插件更新 · "+owner.manifest.version)
      .setDesc("仅在点击检查时连接 GitHub，更新需手动安装。");
    update.descEl.setAttribute("aria-live","polite");
    update.addButton(button=>button.setButtonText("检查更新").onClick(async()=>{
      button.setDisabled(true).setButtonText("检查中…");
      update.setDesc("正在检查 GitHub 上的插件版本…");
      const result = await this.checkUpdate(owner.manifest.version);
      if (!containerEl.contains(update.settingEl)) return;
      update.setDesc(result.message);
      if (result.release) update.descEl.createEl("a", {
        text:"查看 GitHub 发布页", cls:"external-link",
        attr:{href:result.release, target:"_blank", rel:"noopener noreferrer"},
      });
      button.setDisabled(false).setButtonText("重新检查");
    }));
  }
}
