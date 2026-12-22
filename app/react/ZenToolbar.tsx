import {useRef} from "react";
import {creationSections} from "../dock-preferences.ts";
import {useShortcut,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";

const tools=[
  {id:"select",label:"选择",icon:"pointer"},
  {id:"hand",label:"平移",icon:"hand"},
  {id:"multi",label:"多选",icon:"select"},
  {id:"text",label:"文字",icon:"text"},
  ...creationSections.flat().filter(tool=>tool.id!=="interactions"),
];

function Action({command,label,icon,menu=false,active,busy=false}:{
  command:string;label:string;icon:string;menu?:boolean;active?:boolean;busy?:boolean;
}){
  const ui=useWorkspace(),binding=useShortcut(command);
  const {disabled,hidden}=useView(ui.control(command));
  const hint=binding?label+"（"+binding.label+"）":label;
  if(hidden)return null;
  return <button type="button" className="workspace-command" data-zen-command={command}
    aria-label={label} aria-keyshortcuts={binding?.keys} aria-pressed={active} aria-busy={busy||undefined}
    disabled={disabled} data-hint={menu?undefined:hint} title={menu?hint:undefined}
    onClick={event=>{
      event.currentTarget.closest<HTMLElement>(":popover-open")?.hidePopover();
      ui.dispatch("zen-action","click",event.nativeEvent);
    }}>
    <HeaderGlyph name={icon}/>
    {menu&&<><span>{label}</span>{binding&&<kbd>{binding.keycap}</kbd>}</>}
  </button>;
}

function ZenActions({menu=false,saving=false}:{menu?:boolean;saving?:boolean}){
  return <div className="zen-actions">
    <Action command="undo" label="撤销" icon="undo" menu={menu}/>
    <Action command="redo" label="重做" icon="redo" menu={menu}/>
    {menu&&<Action command="save" label="保存" icon="save" menu busy={saving}/>}
  </div>;
}

function Toolbar({desktop}:{desktop:boolean}){
  const ui=useWorkspace(),menu=useRef<HTMLDivElement>(null);
  const fullscreen=useView(ui.control("fullscreen"))["aria-pressed"]===true;
  const saving=useView(ui.control("zen-save"));
  const current=useView(ui.control("zen-tools")).value;
  const tool=tools.find(t=>t.id===current)??tools[0];
  const key=useShortcut("tool-"+tool.id);
  return <header id="zen-toolbar" aria-label="禅模式">
    <button id="zen-tool-picker" type="button" className="workspace-command" popoverTarget="zen-tools"
      aria-label={"选择工具，当前为"+tool.label} data-hint={key?tool.label+"（"+key.label+"）":tool.label}>
      <HeaderGlyph name={tool.icon}/><HeaderGlyph name="chevron"/>
    </button>
    <div id="zen-tools" ref={menu} popover="auto" role="group" aria-label="禅模式工具"
      onToggle={event=>{
        if(event.newState==="open")menu.current?.querySelector<HTMLButtonElement>("[aria-pressed=true]")?.focus();
      }}
      onKeyDown={event=>{
        if(event.isDefaultPrevented()||event.nativeEvent.isComposing)return;
        if(event.key==="Escape"){
          event.preventDefault();menu.current?.hidePopover();ui.dispatch("zen-focus","click",event.nativeEvent);return;
        }
        const step=({ArrowRight:1,ArrowLeft:-1,ArrowDown:2,ArrowUp:-2} as Record<string,number>)[event.key];
        if(!step)return;
        const buttons=[...event.currentTarget.querySelectorAll("button:enabled")].filter(b=>b.getClientRects().length);
        event.preventDefault();
        buttons[(buttons.indexOf(event.target as HTMLButtonElement)+step+buttons.length)%buttons.length]?.focus();
      }}>
      {tools.map(item=><Action key={item.id} command={"tool-"+item.id} label={item.label} icon={item.icon}
        active={item===tool} menu/>)}
      <ZenActions menu saving={saving["aria-busy"]===true}/>
    </div>
    <ZenActions/>
    <div className="zen-space" data-tauri-drag-region={desktop&&!fullscreen?"":undefined}/>
    <Action command="save" label="保存" icon="save" busy={saving["aria-busy"]===true}/>
    <Action command="fullscreen" label={fullscreen?"退出全屏":"进入全屏"} icon={fullscreen?"exit-fullscreen":"fullscreen"}/>
    <Action command="zen-mode" label="退出禅模式" icon="zen" active/>
    {saving.caption&&<output role="alert">{saving.caption}</output>}
  </header>;
}

export function ZenToolbar({desktop}:{desktop:boolean}){
  const {selected}=useView(useWorkspace().control("zen-mode"));
  return selected?<Toolbar desktop={desktop}/>:null;
}
