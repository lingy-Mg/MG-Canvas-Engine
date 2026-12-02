import {Control,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./HeaderCanvasActions.tsx";
import {BrandMark} from "./BrandMark.tsx";
import {frameRates} from "../frame-pace.ts";

const recoveryCopies=["other","legacy","fourth","fifth","sixth","seventh","eighth","ninth"];

export function PhoneMenuButtons(){
  return <>
    <Control as="button" id="phone-file" type="button" className="tool phone-dock-menu" aria-haspopup="dialog" aria-controls="phone-menu">
      <HeaderGlyph name="file"/><span>文件</span>
    </Control>
    <Control as="button" id="phone-view" type="button" className="tool phone-dock-menu" aria-haspopup="dialog" aria-controls="phone-menu">
      <HeaderGlyph name="display"/><span>画布</span>
    </Control>
  </>;
}

function PhoneAction({command,label,icon,keepOpen=false}:{
  command:string;label:string;icon:string;keepOpen?:boolean;
}){
  const ui=useWorkspace(),state=useView(ui.control(command));
  return <button type="button" className="phone-action" disabled={state.disabled}
    hidden={state.hidden} aria-pressed={state["aria-pressed"]??state.selected}
    onClick={event=>{
      if(!keepOpen)event.currentTarget.closest("dialog")?.close();
      ui.dispatch(command,"click",event.nativeEvent);
    }}><HeaderGlyph name={icon}/><span>{state.caption??label}</span></button>;
}

function PhoneAppearance(){
  return <div className="workspace-theme" role="group" aria-label="外观">
    {([["light","浅色","sun"],["dark","深色","moon"],["system","跟随系统","display"]] as const).map(([mode,label,icon])=>
      <PhoneTheme key={mode} setting={"theme-"+mode} label={label} icon={icon}/>)}
  </div>;
}

function PhoneTheme({setting,label,icon}:{setting:string;label:string;icon:string}){
  const {checked}=useView(useWorkspace().control(setting));
  return <button type="button" className="phone-action" aria-pressed={checked??setting==="theme-dark"}
    onClick={()=>document.getElementById(setting)?.click()}><HeaderGlyph name={icon}/><span>{label}</span></button>;
}

export function PhoneCommandSheet(){
  const ui=useWorkspace(),zoom=useView(ui.control("zoom-read"));
  const history=useView(ui.control("file-recovery"));
  return <dialog id="phone-menu" className="phone-sheet" aria-label="文件">
    <div className="phone-sheet-heading">
      <BrandMark/>
      <Control as="h2" id="phone-menu-title">文件</Control>
      <Control as="button" id="phone-menu-close" type="button" className="workspace-command"
        aria-label="关闭面板" autoFocus><HeaderGlyph name="close"/></Control>
    </div>
    <div className="phone-sheet-body" data-phone-page="file">
      <PhoneAction command="project-new" label="新建画板" icon="plus"/>
      <PhoneAction command="project-open" label="打开文件…" icon="import"/>
      <PhoneAction command="project-export" label="导出工程…" icon="upload"/>
      <details className="phone-file-group">
        <summary><HeaderGlyph name="upload"/>其他导出格式<HeaderGlyph name="chevron"/></summary>
        <PhoneAction command="project-export-png" label="导出为 PNG…" icon="upload"/>
        <PhoneAction command="project-export-markdown" label="导出为 Markdown…" icon="upload"/>
        <PhoneAction command="project-export-editable" label="导出易读工程…" icon="upload"/>
      </details>
      <details className="phone-file-group" hidden={history.hidden}>
        <summary><HeaderGlyph name="history"/>本地保存历史<HeaderGlyph name="chevron"/></summary>
        <PhoneAction command="open" label="重开最近保存" icon="history"/>
        {recoveryCopies.map(copy=><PhoneAction key={copy} command={"open-"+copy} label="打开已保存的画板" icon="history"/>)}
      </details>
    </div>
    <div className="phone-sheet-body" data-phone-page="view">
      <div className="phone-zoom" role="group" aria-label="缩放">
        <PhoneAction command="zoom-out" label="缩小" icon="minus" keepOpen/>
        <output aria-label="当前缩放比例">{zoom.caption??"100%"}</output>
        <PhoneAction command="zoom-in" label="放大" icon="plus" keepOpen/>
      </div>
      <PhoneAction command="fit" label="回到画布内容" icon="fit"/>
      <PhoneAction command="toggle-layers" label="图层" icon="layers"/>
      <PhoneAction command="phone-object-actions" label="所选对象的操作" icon="settings"/>
      <PhoneAction command="phone-copy" label="复制所选对象" icon="copy"/>
      <PhoneAction command="phone-paste" label="粘贴" icon="import"/>
      <PhoneAction command="redo" label="重做" icon="history"/>
    </div>
    <div className="phone-sheet-body" data-phone-page="settings">
      <PhoneAction command="drag-snap" label="拖动吸附" icon="snap" keepOpen/>
      <PhoneAppearance/>
      <label className="phone-frame-rate">最大帧率
        <Control as="select" id="phone-frame-rate" defaultValue="unlimited">
          {frameRates.map(rate=><option key={rate} value={rate}>{rate==="unlimited"?"无限制":rate+" FPS"}</option>)}
        </Control>
      </label>
    </div>
  </dialog>;
}
