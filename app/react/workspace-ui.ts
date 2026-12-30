import {tr} from "../i18n.ts";
import {SharedPreferences} from "../shared-preferences.ts";
import {webGuestBlocked} from "../web-guest.ts";
import {appleShortcuts,loadShortcuts,Shortcuts} from "../shortcuts.ts";
import type {DockStyle} from "../dock-style.ts";
import type {SettingsPage} from "../settings-catalog.ts";
import type {CanvasBackground} from "../../platform/theme.ts";
import type {SurfaceState,resolveSurface} from "../canvas-surface.ts";
import {defaultPressure,loadPressureSettings} from "../ink-pressure.ts";
import {defaultLatex,loadLatexSettings} from "../latex.ts";
import {defaultDockLayout,loadDockPreferences,type DockSettings} from "../dock-preferences.ts";
import {liteCommand,readMode} from "../workspace-mode.ts";
import type {ShortcutPlatform} from "../shortcut-commands.ts";
import type {FrameMeterView} from "../frame-meter.ts";
import type {CSSProperties,ReactNode,SyntheticEvent} from "react";
import type {TopicTreeView} from "../topic-tree.ts";
import type {GanttTaskProps} from "./GanttTaskDialog.tsx";
import type {GanttView} from "./GanttDialog.tsx";
import type {TimelineView} from "./TimelineDialog.tsx";
import type {MindOutlineView} from "../mind-outline-editor.ts";
import type {ElementNoteView} from "../element-note-view.ts";
import type {PracticeStep} from "../book-swap-practice.ts";
import type {DesktopMenu} from "../desktop-menus.ts";
import type {BoardSearchView,BoardSearchReturn} from "./BoardSearch.tsx";

// Both browser file menus expose the same set of versioned local copies.
export const alternateCopyButtons=["open-other","open-legacy","open-fourth","open-fifth","open-sixth","open-seventh","open-eighth","open-ninth","open-tenth","open-eleventh"] as const;

export type ControlState = {
  caption?:string; selected?:boolean; hidden?:boolean; disabled?:boolean; inert?:boolean;
  title?:string; value?:string; checked?:boolean; max?:string; tabIndex?:number;
  placeholder?:string; href?:string; style?:CSSProperties; shortcut?:boolean;
  "aria-pressed"?:boolean|"true"|"false"|"mixed";
  "aria-expanded"?:boolean|"true"|"false";
  [attribute:`aria-${string}`]:string|boolean|undefined;
  [attribute:`data-${string}`]:string|undefined;
};
const empty:Readonly<ControlState>=Object.freeze({});

/** Per-view subscriptions keep camera/selection changes local to affected controls. */
export class ViewState<T>{
  private value:T;
  private listeners=new Set<()=>void>();
  constructor(initial:T){this.value=initial;}
  read=()=>this.value;
  subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn);};};
  set(next:T){if(Object.is(next,this.value))return;this.value=next;for(const fn of this.listeners)fn();}
}
export type LayerEntry={outside:boolean;id:string;key:number;kind:string;glyph:string;label:string;title:string;group?:string;
  accessible:string;locked:boolean;hidden:boolean;visibility:string;selected:boolean};
export type MenuEntry={key:string;label?:string;shortcut?:string;disabled?:boolean;hidden?:boolean;description?:string;
  quick?:"copy"|"cut"|"paste"|"lock"|"unlock";danger?:boolean;swatch?:{fill:string;stroke:string};pageTitle?:string;
  dropNode?:string;arrange?:string;group?:string;flowLayout?:string;separator?:boolean;status?:boolean;checked?:boolean;
  children?:MenuEntry[];run?:()=>void};
export type DesktopFilePage="start"|"recover"|"export"|"ai";
type AndroidMenuPage="menu"|"settings"|"tablet-settings";
// Keep one set of handlers per workspace. Changing labels must not allocate
// new functions for every toolbar, menu and form control.
function controlEvents(ui:WorkspaceUI){
  const dispatch=(name:string)=>(e:SyntheticEvent)=>ui.dispatch(e.currentTarget.id,name,e.nativeEvent);
  return {
    onClick:dispatch("click"),onKeyDown:dispatch("keydown"),onInput:dispatch("input"),
    onChange:dispatch("change"),onCompositionStart:dispatch("compositionstart"),onCompositionEnd:dispatch("compositionend"),
    onContextMenu:dispatch("contextmenu"),onPointerLeave:dispatch("pointerleave"),onBlur:dispatch("focusout"),
  };
}

declare const __DESKTOP_LAYOUT__:boolean;

export class WorkspaceUI {
  readonly preferences=new SharedPreferences();
  readonly stickers=new ViewState<import("../sticker-tool.ts").StickerView|undefined>(undefined);
  readonly mode:ViewState<ReturnType<typeof readMode>>;
  readonly compactSettings=new ViewState<HTMLElement|undefined>(undefined);
  lite=()=>this.mode.read()==="lite";
  readonly controlEvents=controlEvents(this);
  readonly shortcuts:ViewState<ReturnType<typeof loadShortcuts>>;
  readonly settingsPage=new ViewState<SettingsPage|undefined>(undefined);
  readonly canvasBackground=new ViewState<CanvasBackground>("dots");
  readonly canvasSurface=new ViewState<(SurfaceState&ReturnType<typeof resolveSurface>)|undefined>(undefined);
  refreshSettings?:(resource:"project"|"drafts")=>void;
  readonly shortcutDialog=new ViewState(false);
  readonly printSource=new ViewState<import("../print-artwork.ts").PrintSource|undefined>(undefined);
  readonly pngSource=new ViewState<import("../png-export.ts").PngSource|undefined>(undefined);
  readonly dockStyle=new ViewState<DockStyle>("icons");
  readonly dockPreferences:ViewState<DockSettings>;
  readonly desktop:boolean;
  readonly offline:boolean;
  readonly windows:boolean;
  readonly webGuest:boolean;
  readonly mac:boolean;
  readonly projectFiles:boolean;
  readonly android:boolean;
  readonly phoneView?:MediaQueryList;
  readonly phone:ViewState<boolean>;
  customizeInterface(){
    if(this.webGuest||this.lite())return;
    if(this.desktop)this.dispatch("customize-interface","click",new Event("click"));
    else this.dockDialog.set(true);
  }
  readonly dockDialog=new ViewState(false);
  readonly inkPressure:ViewState<ReturnType<typeof loadPressureSettings>>;
  readonly pressureDialog=new ViewState(false);
  readonly latex:ViewState<ReturnType<typeof loadLatexSettings>>;
  readonly latexDialog=new ViewState(false);
  readonly latexStatus=new ViewState<"off"|"loading"|"ready"|"failed">("off");
  constructor(platform:ShortcutPlatform="web",webGuest=false){
    this.webGuest=webGuest;
    this.mode=new ViewState(webGuest?"lite":readMode());
    this.inkPressure=new ViewState(webGuest?defaultPressure:loadPressureSettings());
    this.latex=new ViewState(webGuest?defaultLatex:loadLatexSettings());
    this.shortcuts=new ViewState(webGuest?new Shortcuts(platform,typeof navigator!=="undefined"&&appleShortcuts(navigator)):loadShortcuts(platform));
    this.offline=platform==="offline";
    this.windows=platform==="desktop";
    this.mac=platform==="mac";
    this.projectFiles=this.windows||this.mac;
    this.android=platform==="android";
    if(this.android)this.phoneView=window.matchMedia("(max-width: 720px), (max-height: 500px)");
    this.phone=new ViewState(!!this.phoneView?.matches);
    this.desktop=(this.projectFiles||this.offline||webGuest)&&typeof __DESKTOP_LAYOUT__!=="undefined"&&__DESKTOP_LAYOUT__;
    // Windows loads the active workspace snapshot separately from the preset library.
    this.dockPreferences=new ViewState<DockSettings>(this.desktop?{...defaultDockLayout(false),layouts:[]}:loadDockPreferences(this.android));
  }
  readonly androidBoards=new ViewState<readonly import("../../platform/android-boards.ts").AndroidBoard[]>([]);
  readonly shareButton=new ViewState<{caption:string;active?:boolean;panel?:ReactNode}>({caption:tr("共享")});
  readonly frameMeter=new ViewState<FrameMeterView|undefined>(undefined);
  readonly isolation=new ViewState<{path:readonly string[];back:(level?:number)=>void}|undefined>(undefined);
  readonly layers=new ViewState<readonly LayerEntry[]>([]);
  readonly boardSearch=new ViewState<BoardSearchView|undefined>(undefined);
  readonly boardSearchReturn=new ViewState<BoardSearchReturn|undefined>(undefined);
  focusBoardSearch?:()=>void;
  readonly searchVersion=new ViewState(0);
  readonly topics=new ViewState<TopicTreeView|undefined>(undefined);
  readonly chartTask=new ViewState<GanttTaskProps|undefined>(undefined);
  readonly gantt=new ViewState<GanttView|undefined>(undefined);
  readonly timeline=new ViewState<TimelineView|undefined>(undefined);
  readonly mindOutline=new ViewState<MindOutlineView|undefined>(undefined);
  readonly summarySources=new ViewState<import("../mind-summary-editor.ts").SourcePickerView|undefined>(undefined);
  readonly summaryDirectory=new ViewState<import("../mind-summary-editor.ts").SummaryDirectoryView|undefined>(undefined);
  readonly elementNotes=new ViewState<ElementNoteView|undefined>(undefined);
  readonly desktopDrafts=new ViewState<readonly {
    id:string;modified:number;size?:number;deleted?:number;title?:string;thumbnail?:string;
    restore:()=>void;move:()=>void;
  }[]|undefined>(undefined);
  readonly desktopNoteMessage=new ViewState("");
  readonly desktopFilePage=new ViewState<DesktopFilePage|undefined>(undefined);
  readonly desktopMenu=new ViewState<DesktopMenu|undefined>(undefined);
  readonly onboarding=new ViewState<"welcome"|PracticeStep|undefined>(undefined);
  readonly androidMenuPage=new ViewState<AndroidMenuPage>("menu");
  readonly desktopRecent=new ViewState<readonly string[]|undefined>(undefined);
  readonly menu=new ViewState<readonly MenuEntry[]>([]);
  readonly submenu=new ViewState<readonly MenuEntry[]>([]);
  private controls=new Map<string,ViewState<Readonly<ControlState>>>();
  private actions=new Map<string,Map<string,(event:Event)=>void>>();
  control(id:string){
    let entry=this.controls.get(id);
    if(!entry){entry=new ViewState(empty);this.controls.set(id,entry);}
    return entry;
  }
  patch(id:string,changes:ControlState){
    const entry=this.control(id),before=entry.read();
    if(Object.keys(changes).some(key=>!Object.is(Reflect.get(before,key),Reflect.get(changes,key))))entry.set({...before,...changes});
  }
  on<K extends keyof HTMLElementEventMap>(id:string,event:K,action:(e:HTMLElementEventMap[K])=>void){
    let events=this.actions.get(id);if(!events){events=new Map();this.actions.set(id,events);}
    events.set(event,action as (e:Event)=>void);
  }
  hasAction(id:string,event:string){return this.actions.get(id)?.has(event)??false;}
  dispatch(id:string,event:string,native:Event){
    if(this.webGuest&&webGuestBlocked(id))return;
    if(this.lite()&&event==="click"&&!liteCommand(id))return;
    this.actions.get(id)?.get(event)?.(native);
  }
  reset(){this.actions.clear();this.refreshSettings=undefined;}
}
