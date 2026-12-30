import {autoPopup,hidePopup,openPopover} from "../popovers.ts";
import {localized,tr} from "../i18n.ts";
import {useRef} from "react";
import {creationSections} from "../dock-preferences.ts";
import {webGuestBlocked} from "../web-guest.ts";
import {liteCommand} from "../workspace-mode.ts";
import {useShortcut,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";

const tools=localized(()=>([
  {id:"select",label:tr("选择"),icon:"pointer"},
  {id:"hand",label:tr("平移"),icon:"hand"},
  {id:"multi",label:tr("多选"),icon:"select"},
  {id:"text",label:tr("文字"),icon:"text"},
  ...creationSections.flat().filter(tool=>tool.id!=="interactions"),
]));

function Action({command,label,icon,menu=false,active,busy=false}:{
  command:string;label:string;icon:string;menu?:boolean;active?:boolean;busy?:boolean;
}){
  const ui=useWorkspace(),binding=useShortcut(command);
  const {disabled,hidden}=useView(ui.control(command));
  const hint=binding?label+"（"+binding.label+"）":label;
  if(hidden||ui.webGuest&&webGuestBlocked(command))return null;
  return <button type="button" className="workspace-command" data-zen-command={command}
    aria-label={label} aria-keyshortcuts={binding?.keys} aria-pressed={active} aria-busy={busy||undefined}
    disabled={disabled} data-hint={menu?undefined:hint} title={menu?hint:undefined}
    onClick={event=>{
      hidePopup(event.currentTarget.closest<HTMLElement>(openPopover));
      ui.dispatch("zen-action","click",event.nativeEvent);
    }}>
    <HeaderGlyph name={icon}/>
    {menu&&<><span>{label}</span>{binding&&<kbd>{binding.keycap}</kbd>}</>}
  </button>;
}

function ZenActions({menu=false}:{menu?:boolean}){
  return <div className="zen-actions">
    <Action command="undo" label={tr("撤销")} icon="undo" menu={menu}/>
    <Action command="redo" label={tr("重做")} icon="redo" menu={menu}/>
  </div>;
}

function Toolbar({desktop}:{desktop:boolean}){
  const ui=useWorkspace(),menu=useRef<HTMLDivElement>(null);
  const lite=useView(ui.mode)==="lite";
  const fullscreen=useView(ui.control("fullscreen"))["aria-pressed"]===true;
  const saving=useView(ui.control("zen-save"));
  const current=useView(ui.control("zen-tools")).value;
  const tool=tools.find(t=>t.id===current)??tools[0];
  const key=useShortcut("tool-"+tool.id);
  return <header id="zen-toolbar" aria-label={tr("禅模式")} onKeyDown={event=>{
    // A native popover opens before its toggle event moves focus off the trigger.
    if(event.key!=="Escape"||event.isDefaultPrevented()||event.nativeEvent.isComposing||!menu.current?.matches(openPopover))return;
    event.preventDefault();hidePopup(menu.current);ui.dispatch("zen-focus","click",event.nativeEvent);
  }}>
    <button id="zen-tool-picker" type="button" className="workspace-command" popoverTarget="zen-tools"
      aria-label={tr("选择工具，当前为")+tool.label} data-hint={key?tool.label+"（"+key.label+"）":tool.label}>
      <HeaderGlyph name={tool.icon}/><HeaderGlyph name="chevron"/>
    </button>
    <div id="zen-tools" ref={menu} {...autoPopup} role="group" aria-label={tr("禅模式工具")}
      onToggleCapture={event=>{
        if(event.newState==="open")menu.current?.querySelector<HTMLButtonElement>("[aria-pressed=true]")?.focus();
      }}
      onKeyDown={event=>{
        if(event.isDefaultPrevented()||event.nativeEvent.isComposing)return;
        const step=({ArrowRight:1,ArrowLeft:-1,ArrowDown:2,ArrowUp:-2} as Record<string,number>)[event.key];
        if(!step)return;
        const buttons=[...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled")].filter(b=>b.getClientRects().length);
        event.preventDefault();
        buttons[(buttons.indexOf(event.target as HTMLButtonElement)+step+buttons.length)%buttons.length]?.focus();
      }}>
      {tools.filter(item=>!lite||liteCommand("tool-"+item.id)).map(item=><Action key={item.id} command={"tool-"+item.id} label={item.label} icon={item.icon}
        active={item===tool} menu/>)}
      <ZenActions menu/>
      <Action command="board-find" label={tr("查找画板")} icon="search" menu/>
      <Action command="save" label={tr("保存")} icon="save" menu busy={saving["aria-busy"]===true}/>
    </div>
    <ZenActions/>
    <div className="zen-space" data-tauri-drag-region={desktop&&!fullscreen?"":undefined}/>
    <Action command="fullscreen" label={fullscreen?tr("退出全屏"):tr("进入全屏")} icon={fullscreen?"exit-fullscreen":"fullscreen"}/>
    {desktop&&<Action command="desktop-settings-open" label={tr("设置")} icon="settings"/>}
    <Action command="zen-mode" label={tr("退出禅模式")} icon="zen" active/>
    {saving.caption&&<output role="alert">{saving.caption}</output>}
  </header>;
}

export function ZenToolbar({desktop}:{desktop:boolean}){
  const {selected}=useView(useWorkspace().control("zen-mode"));
  return selected?<Toolbar desktop={desktop}/>:null;
}
