import {defaultToolbox,sameOrder} from "../toolbox.ts";
import {autoPopup} from "../popovers.ts";
import {language,tr} from "../i18n.ts";
import {useLayoutEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {allCreationTools,commandOf,creationSections,dockBox,dockCommands,isDockHidden,primaryTools,phoneTools,toolboxTools} from "../dock-preferences.ts";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {ConnectorTools} from "./ConnectorTools.tsx";
import {StickerPanel} from "./StickerPanel.tsx";
import {DockRail,InkSwatches,PaperSwatches,useActiveDock} from "./DockPalettes.tsx";
import {defaultPenColor,inkButtons,inkOptions} from "../ink-toolbar.ts";
import {gridColumnChoices} from "../mind-structure-options.ts";
import {MindSummaryTools} from "./MindSummaryTools.tsx";
import {MindCreateButton,MindCreateMenu} from "./MindCreation.tsx";
import {HeaderGlyph} from "./HeaderCanvasActions.tsx";

function DockSymbol({name}:{name:string}){
  const classic=useView(useWorkspace().dockStyle)==="classic";
  const shared=classic&&name!=="more"||name==="undo"||name==="redo"||name==="plus"||name==="ink-pen";
  return <svg className="ui-icon dock-symbol" aria-hidden="true" viewBox="0 0 24 24">
    <use href={(shared?"#glyph-":"#dock-")+name}/>
  </svg>;
}

// Mirrors have no command IDs of their own. The original controls keep their
// subscriptions when a phone shortcut or the collapsed rail represents them.
function InkMirror(){
  const ui=useWorkspace(),tip=useView(ui.control("ink-main-icon")),chip=useView(ui.control("ink-main-color"));
  return <><svg className="ui-icon dock-symbol" aria-hidden="true" viewBox="0 0 24 24">
    <use href={tip.href??"#glyph-ink-pen"}/>
  </svg><i className="ink-mirror" aria-hidden="true" hidden={chip.hidden} style={chip.style}/></>;
}

function MirroredSymbol({icon}:{icon:string}){
  return icon==="ink-pen"?<InkMirror/>:<DockSymbol name={icon}/>;
}

function ToolboxLauncher({omitted,label,title}:{omitted:boolean;label:string;title:string}){
  const state=useView(useWorkspace().control("tool-table"));
  const current=dockCommands.find(item=>item.id===state["data-box-command"]);
  const name=current?label+" · "+current.label:label;
  return <div className="table-tool-group">
    <Control as="button" dock id="tool-table" type="button" className="tool" data-omitted={omitted||undefined}
      aria-controls="table-options" popoverTarget="table-options" aria-expanded={false} aria-pressed={false}
      title={current?name:title} aria-label={name}>
      <MirroredSymbol icon={current?.icon??"toolbox"}/><span>{label}</span>
    </Control>
    <button type="button" id="table-picker" popoverTarget="table-options" tabIndex={-1} aria-label={title} data-dock-hint={title}>
      <svg aria-hidden="true" viewBox="0 0 16 16"><path d="m4 10 4-4 4 4"/></svg>
    </button>
  </div>;
}

function CreationToggle({empty,phone,label}:{empty:boolean;phone:boolean;label:string}){
  const ui=useWorkspace(),mode=useView(ui.mode),host=useRef<HTMLSpanElement>(null);
  const [active,setActive]=useState<string>();
  useLayoutEffect(()=>{
    const rail=host.current?.closest("#main-tools"),workspace=rail?.closest("#workspace");
    if(!rail||!workspace||mode==="lite")return;
    // Keep the launcher informative only when the selected command is folded
    // away. A visible phone shortcut already carries its own active state.
    function update(){
      const compact=workspace!.hasAttribute("data-compact-tools")||workspace!.hasAttribute("data-phone");
      const current=compact&&!rail!.querySelector('.phone-quick-tools [aria-pressed=true]')?
        rail!.querySelector('#creation-tools .tool[aria-pressed=true]'):null;
      setActive(current?.getAttribute("data-box-command")??current?.id);
    }
    const observer=new MutationObserver(update);
    observer.observe(workspace,{attributeFilter:["data-compact-tools","data-phone"]});
    observer.observe(rail,{subtree:true,attributeFilter:["aria-pressed","data-box-command"],childList:true});
    update();
    return ()=>observer.disconnect();
  },[mode]);
  const tool=active?dockCommands.find(t=>t.id===active):undefined;
  const name=empty?tr("自定义"):phone?tr("添加"):label;
  return <Control as="button" dock id="toggle-creation" className="tool" type="button" aria-expanded={empty?undefined:false}
    aria-controls={empty?undefined:"creation-tools"} aria-haspopup={empty?"dialog":undefined} data-current-tool={active}
    aria-label={tool?name+" · "+tool.label:name} title={empty?tr("自定义底部工具栏"):tool?name+" · "+tool.label:label}>
    <MirroredSymbol icon={empty?"sliders":tool?tool.icon:phone?"plus":"more"}/>
    <span ref={host}>{name}</span>
  </Control>;
}

function ToolboxArt({id}:{id:string}){
  switch(id){
    case "place-table":return <svg className="toolbox-art" aria-hidden="true" viewBox="0 0 64 40">
        <rect x="3" y="3" width="58" height="34" rx="4"/>
        <path className="sample-head" d="M3 7q0-4 4-4h50q4 0 4 4v6H3Z"/>
        <path d="M3 13h58M3 25h58M23 13v24M42 13v24"/>
      </svg>;
    case "tool-gantt":return <svg className="toolbox-art" aria-hidden="true" viewBox="0 0 64 40">
        <rect x="3" y="3" width="58" height="34" rx="4"/>
        <path d="M20 3v34M34 3v34M48 3v34M8 11h7M8 20h7M8 29h7"/>
        <path className="sample-bars" d="M25 11h11M31 20h17M45 29h10"/>
      </svg>;
    case "tool-calendar":return <svg className="toolbox-art" aria-hidden="true" viewBox="0 0 64 40">
        <rect x="6" y="5" width="52" height="32" rx="4"/>
        <path className="sample-head" d="M6 9q0-4 4-4h44q4 0 4 4v6H6Z"/>
        <path d="M17 2v7M47 2v7M6 15h52M15 22h2m9 0h1m10 0h1m9 0h2M15 30h2m9 0h1m20 0h2"/>
        <circle cx="37.5" cy="30" r="3"/>
      </svg>;
    case "tool-todo":return <svg className="toolbox-art" aria-hidden="true" viewBox="0 0 64 40">
        <rect x="7" y="3" width="50" height="34" rx="4"/>
        <path d="M28 13h21M14 23h7v7h-7zM28 26h16"/>
        <path style={{stroke:"var(--brand)",strokeWidth:3}} d="M13 12l3 3 6-7"/>
      </svg>;
    case "tool-calculator":return <svg className="toolbox-art" aria-hidden="true" viewBox="0 0 64 40">
        <rect x="7" y="3" width="50" height="34" rx="4"/>
        <path d="M14 12h12m-12 8h17m-17 8h22M38 11h5m-5 3h5m-5 6h5m-5 3h5"/>
        <path className="sample-bars" d="M48 13h2m-2 9h2m-5 7h5"/>
      </svg>;
    case "tool-timer":return <svg className="toolbox-art" aria-hidden="true" viewBox="0 0 64 40">
        <path d="M27 3h10m-5 0v6m10 4 4-4M32 9a14 14 0 1 1 0 28 14 14 0 1 1 0-28Z"/>
        <path d="M32 14v9l6 3" stroke="var(--brand)" strokeWidth="2.5"/>
        <circle cx="32" cy="23" r="2"/>
      </svg>;
    case "tool-stickers":return <svg className="toolbox-art" aria-hidden="true" viewBox="0 0 64 40">
        <path d="M34 36H23A15 15 0 0 1 8 21 15 15 0 0 1 23 6h9a14 14 0 0 1 14 14v4Z"/>
        <path className="sample-head" d="M34 36v-7q0-5 5-5h7Z"/>
        <path d="M20 16v2m12-2v2m-12 5q6 7 12 0" strokeWidth="2"/>
        <path fill="var(--brand)" stroke="none" d="m49 1 2.6 5.5 6 .8-4.4 4.2 1.1 6-5.3-2.9-5.3 2.9 1.1-6-4.4-4.2 6-.8Z"/>
      </svg>;
  }
}

function ToolboxItem({tool,omitted,lite}:{tool:typeof toolboxTools[number];omitted:boolean;lite:boolean}){
  const {command,label,icon,title}=tool;
  // The layout manager needs the same button across mode switches.
  // Lite never opens the toolbox, so defer its artwork and labels.
  if(lite)return <Control as="button" dock id={command} className="tool toolbox-item" type="button" aria-label={label} title={title}/>;
  return <Control as="button" dock id={command} data-omitted={omitted||undefined} className="tool toolbox-item" type="button" aria-label={command==="board-gantt"||command==="place-task-gantt"?title:label} title={title}
    aria-controls={"controls" in tool?tool.controls:undefined} aria-expanded={command==="tool-stickers"?false:undefined}>
    <DockSymbol name={icon}/><span>{label}</span>
    <ToolboxArt id={command}/>{command!=="board-gantt"&&command!=="place-task-gantt"&&<strong>{label}</strong>}<small>{title}</small>
  </Control>;
}
function Toolbox(){
  const layout=useActiveDock(),ui=useWorkspace();
  // Windows projects these same controls out of their original DOM slots.
  const commands=ui.desktop?defaultToolbox:dockBox(layout).filter(id=>!isDockHidden(layout,id));
  const standard=sameOrder(commands,defaultToolbox);
  function item(id:string){
    const tool=allCreationTools.find(t=>commandOf(t)===id);
    if(tool)return <CreationButton key={id} tool={tool} omitted={false}/>;
    const action=dockCommands.find(t=>t.id===id);
    return action&&<Control as="button" dock id={id} key={id} type="button" className="tool" title={action.label}>
      <DockSymbol name={action.icon}/><span>{action.label}</span>
    </Control>;
  }
  return <div id="table-options" {...autoPopup} role="group" aria-label={tr("工具箱")} tabIndex={-1}
    data-arranged={!standard||undefined}>
    {(standard?commands.slice(0,-2):commands).map(item)}
    <div className="toolbox-tasks">{standard&&commands.slice(-2).map(item)}</div>
    <p className="toolbox-empty">{tr("工具箱已空，可在「自定义」中添加工具。")}</p>
  </div>;
}

function CustomizeDock({compact=false}:{compact?:boolean}){
  const ui=useWorkspace();
  const label=ui.desktop?tr("自定义界面"):tr("自定义底部工具栏");
  return <button type="button" className="tool" id={compact?"customize-compact-dock":"customize-dock"}
    aria-haspopup={ui.desktop?undefined:"dialog"} aria-label={label} data-dock-hint={label}
    onClick={event=>{
      // The compact menu closes when the dialog opens. Restore focus to its lasting trigger.
      if(compact)event.currentTarget.closest("#main-tools")?.querySelector<HTMLElement>("#toggle-creation")?.focus({preventScroll:true});
      ui.customizeInterface();
    }}>
    <DockSymbol name="sliders"/><span>{tr("自定义")}</span>
  </button>;
}

const shortEnglishLabels:Partial<Record<typeof allCreationTools[number]["id"],string>>={
  sticky:"Note",shapes:"Shape",mind:"Mind",connect:"Link",
};
function CreationButton({tool,omitted}:{tool:typeof allCreationTools[number];omitted:boolean}){
  const {id,label,icon,title}=tool;
  const ui=useWorkspace(),lite=useView(ui.mode)==="lite",style=useView(ui.dockStyle);
  const shortLabel=lite&&style==="classic"&&language()==="en"?shortEnglishLabels[id]:undefined;
  if("command" in tool)return <ToolboxItem tool={tool} omitted={omitted} lite={lite}/>;
  if(id==="table")return <ToolboxLauncher omitted={omitted} label={label} title={title}/>;
  return <Control as="button" dock id={"tool-"+id} type="button" className="tool" title={title}
    data-omitted={omitted||undefined} aria-controls={"controls" in tool?tool.controls:undefined}
    aria-expanded={id==="shapes"?false:undefined} aria-pressed={id==="image"||id==="interactions"?undefined:false}>
    {id==="ink"?<>
      <svg className="ui-icon dock-symbol" aria-hidden="true" viewBox="0 0 24 24"><Control as="use" id="ink-main-icon" href="#glyph-ink-pen"/></svg>
      {lite?<span>{tr("画笔")}</span>:<Control as="span" id="ink-main-label">{tr("手写")}</Control>}<Control as="i" id="ink-main-color" aria-hidden="true"/>
    </>:<><DockSymbol name={icon}/><span>{shortLabel??(lite&&id==="connect"?tr("连线"):label)}</span></>}
  </Control>;
}

function CreationTools(){
  const layout=useActiveDock(),{hidden,order}=layout;
  // The Windows layout manager can temporarily move these DOM nodes into slots.
  const desktop=useWorkspace().desktop;
  const sections=(order.length||layout.toolbox)&&!desktop?[primaryTools(layout)]:creationSections;
  const visible=sections.map(section=>section.some(tool=>!hidden.includes(tool.id)));
  // Keep one keyed list across section boundaries. The editor holds DOM references to the picker and component opener.
  const buttons=sections.flatMap((section,index)=>{
    const tools=section.map(tool=><CreationButton key={tool.id} tool={tool} omitted={hidden.includes(tool.id)}/>);
    if(visible[index]&&index>visible.indexOf(true))tools.unshift(<div key={"separator-"+index} className="tool-sep" aria-hidden="true"/>);
    return tools;
  });
  return <Control as="div" id="creation-tools" className="dock-group dock-creation" role="group" aria-label={tr("创作工具")}>
    {buttons}
    <CustomizeDock compact/>
  </Control>;
}

function PhoneQuickTool({tool}:{tool:typeof allCreationTools[number]}){
  const ui=useWorkspace(),command=commandOf(tool),state=useView(ui.control(command));
  const current=dockCommands.find(item=>item.id===state["data-box-command"]);
  const name=current?tool.label+" · "+current.label:undefined;
  return <button id={"phone-"+tool.id} type="button" className="tool" aria-label={name}
    data-box-command={current?.id} data-dock-hint={name??state.title??tool.title} disabled={state.disabled}
    aria-pressed={state.selected??state["aria-pressed"]} aria-expanded={state["aria-expanded"]}
    aria-controls={"controls" in tool?tool.controls:undefined}
    onClick={event=>ui.dispatch(command,"click",event.nativeEvent)}>
    <MirroredSymbol icon={current?.icon??tool.icon}/><span>{tool.label}</span>
  </button>;
}

function PhoneQuickTools(){
  const layout=useActiveDock(),tools=phoneTools(layout);
  const host=useRef<HTMLDivElement>(null);
  const [count,setCount]=useState(0);
  useLayoutEffect(()=>{
    const group=host.current,dock=group?.closest("#main-tools");
    const workspace=dock?.closest("[data-android]"),add=dock?.querySelector<HTMLButtonElement>("#toggle-creation");
    if(!group||!dock||!workspace||!add)return;
    const reserved=[...dock.querySelectorAll("#tool-select,#tool-hand,#tool-multi"),add];
    const measure=()=>{
      if(!workspace.hasAttribute("data-phone")){setCount(0);return;}
      const style=getComputedStyle(dock);
      const usableWidth=dock.getBoundingClientRect().width
        -parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)
        -parseFloat(style.borderLeftWidth)-parseFloat(style.borderRightWidth);
      const gap=parseFloat(style.columnGap),minWidth=parseFloat(getComputedStyle(add).minWidth);
      const slots=Math.floor((usableWidth+gap)/(minWidth+gap));
      const occupied=reserved.filter(button=>button.getClientRects().length>0).length;
      const next=Math.max(0,slots-occupied);
      if([...group.children].slice(next).some(button=>button.contains(document.activeElement)))add.focus({preventScroll:true});
      setCount(next);
    };
    // The navigation buttons can appear during editing even when the rail stays the same width.
    const observer=new ResizeObserver(measure);
    observer.observe(dock);
    for(const button of reserved)observer.observe(button);
    measure();
    return ()=>observer.disconnect();
  },[layout]);
  return <div ref={host} className="phone-quick-tools">
    {tools.slice(0,count).map(tool=><PhoneQuickTool key={tool.id} tool={tool}/>)}
  </div>;
}

function PhoneCanvasCommand({command,label}:{
  command:"undo"|"redo";label:string;
}){
  const ui=useWorkspace(),{disabled}=useView(ui.control(command));
  return <button id={"phone-"+command} type="button" className="workspace-command" aria-label={label}
    title={label} disabled={disabled??true} onClick={event=>ui.dispatch(command,"click",event.nativeEvent)}>
    <HeaderGlyph name={command}/>
  </button>;
}

function PhoneCanvasChrome(){
  const ui=useWorkspace(),layout=useView(ui.dockPreferences);
  const history=(id:"undo"|"redo")=>!dockBox(layout).includes(id)&&!isDockHidden(layout,id);
  const title=useView(ui.control("project-title")).caption??tr("画板");
  const status=useView(ui.control("status"));
  return <>
    <div id="phone-canvas-safe-area" aria-hidden="true"/>
    <div className="phone-canvas-bar">
      <Control as="button" id="phone-menu-open" type="button" className="workspace-command phone-menu-open"
        aria-label={tr("菜单")} aria-describedby="phone-board-context" title={tr("菜单")}
        aria-haspopup="dialog" aria-controls="phone-menu" data-canvas-top>
        <HeaderGlyph name="menu"/>
        <span id="phone-board-context" className="phone-board-context">
          <strong dir="auto">{title}</strong>
          <span className="phone-board-save" data-state={status["data-workspace"]}>
            {status.caption===tr("已自动保存到此设备")?tr("已自动保存"):status.caption??tr("未保存")}
          </span>
        </span>
      </Control>
    </div>
    <div id="phone-history" className="phone-canvas-controls" role="group" aria-label={tr("编辑历史")} hidden={!history("undo")&&!history("redo")} data-canvas-bottom>
      {history("undo")&&<PhoneCanvasCommand command="undo" label={tr("撤销")}/>}
      {history("redo")&&<PhoneCanvasCommand command="redo" label={tr("重做")}/>}
    </div>
  </>;
}

function MindDockAction({id,glyph,label,compact=label,title=label,hidden}:{
  id:string;glyph:string;label:string;compact?:string;title?:string;hidden?:boolean;
}){
  return <Control as="button" id={id} className="tool" type="button" title={title} aria-label={label}
    data-mind-caption={compact} hidden={hidden}><HeaderGlyph name={glyph}/><span>{label}</span></Control>;
}

export function ToolDock({phoneMenus=false}:{phoneMenus?:boolean}){
  const ui=useWorkspace(),layout=useActiveDock(),{hidden}=layout,lite=useView(ui.mode)==="lite";
  const phone=useView(ui.phone);
  const creationLabel=ui.desktop||ui.android&&!phone?tr("更多"):tr("创作工具");
  const outside=(id:string)=>ui.desktop||!dockBox(layout).includes(id)&&!isDockHidden(layout,id);
  const empty=primaryTools(layout).every(tool=>hidden.includes(tool.id));
  return (
<>
    {phoneMenus&&<PhoneCanvasChrome/>}
    <Control as="div" id="path-tools" className="tool-strip secondary-tools" role="group" aria-label={tr("路径操作")} hidden>
      <Control as="label" id="path-segment-label" className="dock-control" hidden><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-point"/></svg><span>{tr("段")}</span> <Control as="input" id="path-segment" type="number" inputMode="numeric" min="1" step="1" aria-label={tr("选中路径段")}/></Control>
      <Control as="button" id="path-insert" className="tool" type="button" aria-pressed="false" title={tr("点路径插入，Enter 在选中段的参数中点插入")} hidden><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-insert"/></svg><span>{tr("插入顶点")}</span></Control>
      <Control as="button" id="path-convert" className="tool" type="button" hidden><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-curve"/></svg><span>{tr("转为曲线")}</span></Control>
      <label className="dock-control part-control"><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-point"/></svg><span>{tr("目标")}</span><Control as="select" id="path-part" aria-label={tr("重叠时选择拖动目标")} title={tr("重叠时选择拖动目标")} hidden><option value="auto">{tr("自动选点")}</option><option value="vertex">{tr("顶点")}</option><option value="out">{tr("起点柄")}</option><option value="in">{tr("终点柄")}</option></Control></label>
      <Control as="button" id="path-finish" className="tool" type="button"><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-check"/></svg><span>{tr("完成开放路径")}</span></Control>
      <Control as="button" id="path-close" className="tool" type="button"><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-loop"/></svg><span>{tr("闭合路径")}</span></Control>
      <Control as="button" id="path-cancel" className="tool" type="button"><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-close"/></svg><span>{tr("取消")}</span></Control>
    </Control>
    <MindCreateMenu/>
    <Control as="div" id="mind-tools" className="tool-strip secondary-tools" role="group" aria-label={tr("脑图主题操作")} hidden>
      <div className="mind-dock-group" role="group" aria-label={tr("编辑主题")}>
        <MindSummaryTools/>
        <MindCreateButton/>
        <Control as="label" id="mind-example-control" className="dock-control" hidden>
          <Control as="input" id="mind-use-example" type="checkbox" defaultChecked={false}/>{tr("带示例")}
        </Control>
        <MindDockAction id="mind-child" glyph="child" title={tr("添加子主题")} label={tr("子主题")}/>
        <MindDockAction id="mind-sibling" glyph="sibling" title={tr("添加同级主题")} label={tr("同级主题")} compact={tr("同级")}/>
        <Control as="label" id="mind-grid-column-control" className="dock-control" hidden>
          <span>{tr("网格")}</span>
          <Control as="select" id="mind-grid-columns" value="" aria-label={tr("网格列数")}>
            {gridColumnChoices.map(([value,label])=><option key={value} value={value}>{label}</option>)}
          </Control>
        </Control>
        <MindDockAction id="mind-add-time" glyph="plus" label={tr("新增时间点")} compact={tr("加时间点")} hidden/>
        <MindDockAction id="mind-schedule" glyph="calendar" label={tr("排期管理")} compact={tr("排期")} hidden/>
        <MindDockAction id="mind-edit" glyph="edit" title={tr("编辑主题文字")} label={tr("编辑文字")} compact={tr("编辑")}/>
        <Control as="button" id="mind-fold" className="tool" type="button"><HeaderGlyph name="fold"/><span>{tr("折叠")}</span></Control>
      </div>
      <div className="mind-dock-group" role="group" aria-label={tr("脑图属性")}>
        <div id="mind-panel-toggle-slot"/>
        <Control id="mind-format-tools" hidden/>
      </div>
      <div className="mind-dock-group" role="group" aria-label={tr("导入与退出")}>
        <MindDockAction id="mind-outline" glyph="import" title={tr("粘贴导入脑图")} label={tr("粘贴导入")} compact={tr("粘贴")}/>
        <MindDockAction id="mind-import-file" glyph="file" title={tr("从 Markdown、OPML 或 Word 创建脑图")} label={tr("从文件导入…")} compact={tr("导入")}/>
        <MindDockAction id="mind-done" glyph="check" title={tr("退出脑图编辑")} label={tr("退出编辑")} compact={tr("退出")}/>
      </div>
    </Control>
    <ConnectorTools/>
    <Control as="div" id="shape-palette" className="tool-strip secondary-tools" role="group" aria-label={tr("形状工具")} hidden>
      <Control as="button" id="shape-rectangle" className="tool" type="button"><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14"/></svg><span>{tr("矩形")}</span></Control>
      <Control as="button" id="shape-circle" className="tool" type="button"><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/></svg><span>{tr("圆形")}</span></Control>
      <Control as="button" id="shape-triangle" className="tool" type="button"><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-triangle"/></svg><span>{tr("三角形")}</span></Control>
      <Control as="button" id="shape-capsule" className="tool" type="button"><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><rect x="2" y="7" width="20" height="10" rx="5"/></svg><span>{tr("胶囊")}</span></Control>
      <Control as="button" id="shape-solid" className="tool" type="button"><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M3 19 21 5"/></svg><span>{tr("直线")}</span></Control>
      <Control as="button" id="shape-dashed" className="tool" type="button"><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M3 19 21 5" strokeDasharray="4 5"/></svg><span>{tr("虚线")}</span></Control>
      <span className="tool-sep" aria-hidden="true"/>
      <Control as="button" id="shape-process" className="tool" type="button"><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-rect"/></svg><span>{tr("矩形 · 流程")}</span></Control>
      <Control as="button" id="shape-decision" className="tool" type="button"><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-diamond"/></svg><span>{tr("菱形 · 判断")}</span></Control>
      <Control as="button" id="shape-line" className="tool" type="button"><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-line"/></svg><span>{tr("自由直线")}</span></Control>
      <Control as="button" id="shape-arrow" className="tool" type="button"><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-arrow"/></svg><span>{tr("箭头")}</span></Control>
      <span className="tool-sep" aria-hidden="true"/>
      <Control as="button" id="shape-outline" className="tool" type="button" title={tr("新图形使用虚线边框")}><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" strokeDasharray="3 5"/></svg><span>{tr("虚线边框")}</span></Control>
      {lite&&<Control as="button" id="shape-stickers" className="tool" type="button" aria-controls="sticker-picker" aria-expanded={false}>
        <svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-sticker"/></svg><span>{tr("贴画")}</span>
      </Control>}
    </Control>
    <StickerPanel/>
    <Control as="div" id="ink-tools" deferChildren className="tool-strip secondary-tools ink-tools" role="group" aria-label={tr("手写工具设置")} hidden>
      {inkButtons.map(tool=>{
        const {name,icon}=inkOptions[tool];
        return <Control key={tool} as="button" id={"ink-"+tool} className="tool ink-tool" type="button"
          title={tool==="eraser"?tr("笔迹橡皮（擦除整笔）"):tool==="laser"?name+" · "+tr("按住拖动指示，松开后轨迹自动消失"):name}
          aria-label={name} aria-pressed={tool==="pen"}>
          <svg aria-hidden="true" viewBox="0 0 24 24"><use href={"#"+icon}/></svg><span>{name}</span>
        </Control>;
      })}
      <span className="tool-sep" aria-hidden="true"></span>
      {["ink-thin","ink-thick"].map((id,i)=><Control key={id} as="button" id={id} className={i?"tool ink-weight thick":"tool ink-weight"} type="button">
        <svg aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-ink-stroke"/><circle cx="12" cy="12" r={i?9:4}/></svg>
      </Control>)}
      <label className="ink-size"><span>{tr("直径")}</span>
        <Control as="input" id="ink-width" type="range" min="1" step="1" defaultValue="4" aria-label={tr("笔触粗细")}/>
        <Control as="output" id="ink-width-value" htmlFor="ink-width">4</Control></label>
      <span className="tool-sep ink-palette-sep" aria-hidden="true"></span>
      <Control as="div" id="ink-swatches" className="ink-swatches" role="group" aria-label={tr("预设颜色")}><InkSwatches/></Control>
      <Control as="label" id="ink-custom" className="ink-custom" title={tr("自选颜色")}><Control as="span" id="ink-custom-chip" aria-hidden="true"></Control><Control as="input" id="ink-color" type="color" defaultValue={defaultPenColor} aria-label={tr("自选颜色")}/></Control>
      <span className="tool-sep" aria-hidden="true"></span>
      <Control as="button" id="ink-finger" className="tool ink-tool" type="button" title={tr("手指书写")} aria-label={tr("手指书写")} aria-pressed="false"><svg aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-hand"/></svg></Control>
    </Control>
    <div id="ink-eraser-ring" hidden aria-hidden="true"/>
    <div id="ink-laser-dot" hidden aria-hidden="true"/>
    <div id="placement-preview" aria-hidden="true" hidden>
      <canvas className="mind-example-preview" hidden/>
      <svg className="placement-shape" viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
        <rect width="100" height="100" vectorEffect="non-scaling-stroke"/>
        <polygon className="diamond" points="50,0 100,50 50,100 0,50" vectorEffect="non-scaling-stroke"/>
        <polygon className="triangle" points="50,0 100,100 0,100" vectorEffect="non-scaling-stroke"/>
      </svg>
    </div>
    <Control as="div" id="sticky-palette" deferChildren className="tool-strip secondary-tools sticky-palette" role="radiogroup" aria-label={tr("便签底色")} hidden><PaperSwatches/></Control>
    <Control as="div" id="document-tools" className="tool-strip secondary-tools" role="group" aria-label={tr("文档操作")} hidden>
      <Control as="button" id="import-markdown" className="tool" type="button" title={tr("导入 Markdown 文件")}><svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href="#glyph-file"/></svg><span>{tr("导入 .md")}</span></Control>
    </Control>
    <DockRail>
      <div className="dock-group dock-navigation" role="group" aria-label={tr("导航")}>
        {(lite||outside("tool-select"))&&<Control as="button" dock id="tool-select" className="tool selected" type="button" title={lite?tr("按住右键拖动画布"):tr("选择")} aria-pressed="true">
          <DockSymbol name="pointer"/>
          <span>{tr("选择")}</span>
        </Control>}
        {(lite&&phoneMenus||outside("tool-hand"))&&<Control as="button" dock id="tool-hand" className="tool" type="button" title={tr("平移")} aria-pressed="false">
          <DockSymbol name="hand"/>
          <span>{tr("平移")}</span>
        </Control>}
      </div>
      {outside("tool-multi")&&<Control as="button" dock id="tool-multi" className="tool" type="button" aria-pressed="false" title={tr("多选")}>
        <DockSymbol name="select"/><span>{tr("多选")}</span>
      </Control>}
      {phoneMenus&&<PhoneQuickTools/>}
      <CreationToggle empty={empty} phone={phone} label={creationLabel}/>
      <CreationTools/>
      {outside("tool-element-notes")&&<Control as="button" dock id="tool-element-notes" className="tool" type="button" disabled aria-controls="element-note-editor">
        <DockSymbol name="note"/><span>{tr("备注")}</span>
      </Control>}
      <div className="dock-group dock-history" role="group" aria-label={tr("编辑历史")} hidden={!outside("undo")&&!outside("redo")}>
        {outside("undo")&&<Control as="button" dock id="undo" className="tool" type="button" title={tr("撤销")} disabled>
          <DockSymbol name="undo"/>
          <span>{tr("撤销")}</span>
        </Control>}
        {outside("redo")&&<Control as="button" dock id="redo" className="tool" type="button" title={tr("重做")} disabled>
          <DockSymbol name="redo"/>
          <span>{tr("重做")}</span>
        </Control>}
      </div>
      {!phone&&<CustomizeDock/>}
    </DockRail>
    <Toolbox/>
    <CalendarSurface/>
</>
  );
}

// One editor and draft for the desktop inspector and the floating/mobile view.
// Only the portal host moves. React retains ownership of the input nodes.
function CalendarSurface(){
  const home=useRef<HTMLDivElement>(null);
  const [host]=useState(()=>document.createElement("div"));
  useLayoutEffect(()=>{
    host.className="day-host";home.current!.append(host);
    return ()=>host.remove();
  },[host]);
  return <><div ref={home} className="day-home"/>{createPortal(
    <div id="calendar-editor" role="dialog" aria-labelledby="calendar-edit-day" hidden>
      <div className="day-context">
        <svg className="ui-icon date-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#glyph-date"/></svg>
        <svg className="ui-icon event-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#glyph-event"/></svg>
        <strong/><button type="button" data-calendar-parent="">{tr("选择日历")}</button>
      </div>
      <div className="day-heading">
        <button type="button" data-prev="" aria-label={tr("上一天")} title={tr("上一天")}>‹</button>
        <h3><button type="button" id="calendar-edit-day" aria-label={tr("跳转日期")} title={tr("选择日期")} aria-expanded="false"/></h3>
        <button type="button" data-next="" aria-label={tr("下一天")} title={tr("下一天")}>›</button>
      </div>
      <div className="day-jump" hidden>
        <input type="date" min="0001-01-01" max="9999-12-31" aria-label={tr("跳转到日期")}/>
        <button type="button" data-today="">{tr("今天")}</button><button type="button" data-go="">{tr("前往")}</button>
      </div>
      <div className="day-modes" role="group" aria-label={tr("日程视图")}>
        <button type="button" data-mode="list">{tr("清单")}</button>
        <button type="button" data-mode="write">{tr("批量编辑")}</button>
        <button type="button" data-mode="search">{tr("搜索")}</button>
      </div>
      <section className="day-month" aria-label={tr("选择日期")} hidden/>
      <button type="button" data-label="" aria-expanded="false" hidden>{tr("＋ 日期标注")}</button>
      <div className="day-holiday">
        <label htmlFor="calendar-holiday">{tr("标注")}</label>
        <input id="calendar-holiday" type="text" aria-label={tr("日期标注")} placeholder={tr("可选，显示在日期右侧")} autoComplete="off"/>
        <button type="button" data-reset-holiday="" title={tr("清空日期标注")}>{tr("清空")}</button>
      </div>
      <textarea aria-label={tr("当天日程")} placeholder={tr("写下当天安排，每行一条")} rows={5}/>
      <section className="day-list" aria-label={tr("当天清单")} hidden/>
      <button type="button" data-add-note="" hidden>{tr("＋ 添加日程")}</button>
      <section className="day-quick" hidden>
        <label><span/><input type="text" aria-label={tr("单条日程")} autoComplete="off" placeholder={tr("输入时间或安排")}/></label>
        <div className="day-mark"><label><input type="checkbox" data-quick-done=""/>{tr("已完成")}</label>
          <select data-quick-color="" aria-label={tr("日程颜色")}/></div>
        <div className="day-actions"><button type="button" data-quick-transfer="">{tr("改期")}</button>
          <button type="button" data-quick-delete="">{tr("删除此条")}</button></div>
        <div><small>{tr("Enter 保存并继续")}</small><button type="button" data-dismiss-note="">{tr("取消")}</button>
          <button type="button" data-submit-note="">{tr("保存")}</button></div>
      </section>
      <section className="day-transfer" hidden>
        <strong/><input type="date" min="0001-01-01" max="9999-12-31" aria-label={tr("目标日期")}/>
        <div className="day-shortcuts"><button type="button" data-offset="1">{tr("次日")}</button>
          <button type="button" data-offset="7">{tr("一周后")}</button></div>
        <div><button type="button" data-back="">{tr("返回")}</button><button type="button" data-copy="">{tr("复制")}</button>
          <button type="button" data-move="">{tr("移到该日")}</button></div>
      </section>
      <section className="day-search" hidden>
        <input type="search" aria-label={tr("搜索日程")} placeholder={tr("搜索所有月份的日程或日期")}/>
        <div className="day-results"/>
      </section>
      <output aria-live="polite"/>
      <div className="day-receipt" hidden><span role="status"/><button type="button" data-undo-note="">{tr("撤销")}</button></div>
      <div className="day-footer"><span/><button type="button" data-cancel="">{tr("取消")}</button><button type="button" data-save="">{tr("完成")}</button></div>
    </div>,host)}</>;
}
