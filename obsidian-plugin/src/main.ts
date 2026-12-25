import {Notice, Plugin, PluginSettingTab, Setting, TFile, TFolder} from "obsidian";
import {importCopy, readBoardLinks} from "./interchange.ts";
import {registerBacklinks} from "./backlinks.ts";
import {blankBoard} from "./blank.ts";
import {BOARD_VIEW, BoardView} from "./host-view.ts";
import {registerNotes} from "./notes.ts";
import {createBoard} from "./storage.ts";

const delays = {"500": "0.5 秒", "1000": "1 秒", "3000": "3 秒"};
const themes = {system: "跟随 Obsidian", light: "浅色", dark: "深色"};

export default class MapItOut extends Plugin {
  readonly views = new Set<BoardView>();
  settings = {theme: "system", autosave: 1000, mode:"lite" as "lite"|"pro", noteAliases: [] as [string,string][]};

  async onload() {
    const saved = await this.loadData();
    if (saved?.mode === "pro") this.settings.mode = "pro";
    if (Array.isArray(saved?.noteAliases)) this.settings.noteAliases = saved.noteAliases;
    if (typeof saved?.theme === "string" && Object.hasOwn(themes, saved.theme)) this.settings.theme = saved.theme;
    if (typeof saved?.autosave === "number" && Object.hasOwn(delays, saved.autosave)) this.settings.autosave = saved.autosave;
    this.registerView(BOARD_VIEW, leaf => new BoardView(leaf, this));
    this.registerExtensions(["mgcanvas"], BOARD_VIEW);
    this.addSettingTab(new BoardSettings(this));
    this.addRibbonIcon("layout-dashboard", "新建画板", () => this.create());
    this.addCommand({id: "new-board", name: "新建画板", callback: () => this.create()});
    this.boardAction("save-board", "保存画板", view => void view.save());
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
      if (file instanceof TFolder) menu.addItem(item => item.setTitle("新建图个明白画板")
        .setIcon("layout-dashboard").onClick(() => this.create(file)));
    }));
    registerNotes(this);
    registerBacklinks(this, file => readBoardLinks(this, file), {
      aliases:this.settings.noteAliases, save:() => this.saveData(this.settings),
    });
  }

  private boardAction(id: string, name: string, run: (view: BoardView) => void) {
    this.addCommand({id, name, checkCallback: checking => {
      const view = this.app.workspace.getActiveViewOfType(BoardView);
      if (view && !checking) run(view);
      return !!view;
    }});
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

  async preferences() {
    for (const view of this.views) view.settingsChanged();
    await this.saveData(this.settings);
  }

  onunload() {
    for (const view of this.views) void view.disposeBoard();
    this.views.clear();
  }
}

class BoardSettings extends PluginSettingTab {
  private readonly owner: MapItOut;
  constructor(plugin: MapItOut) {
    super(plugin.app, plugin);
    this.owner = plugin;
  }

  display() {
    const {containerEl, owner} = this;
    containerEl.empty();
    new Setting(containerEl).setName("画板主题").addDropdown(control => control
      .addOptions(themes).setValue(owner.settings.theme).onChange(value => {
        owner.settings.theme = value;
        return owner.preferences();
      }));
    new Setting(containerEl).setName("自动保存").setDesc("停止编辑后写入库中。原件有外部修改时另存副本。")
      .addDropdown(control => control.addOptions(delays).setValue(String(owner.settings.autosave)).onChange(value => {
        owner.settings.autosave = Number(value);
        return owner.preferences();
      }));
  }
}
