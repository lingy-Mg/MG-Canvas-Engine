import {tr} from "../i18n.ts";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import type {PracticeStep} from "../book-swap-practice.ts";
import {BrandMark} from "./BrandMark.tsx";
import {HeaderGlyph} from "./HeaderCanvasActions.tsx";
import {PracticeIllustration} from "./PracticeIllustration.tsx";

function Welcome(){
  return <section className="practice-welcome" aria-labelledby="practice-welcome-title">
    <PracticeIllustration cover/>
    <div className="practice-intro">
      <div className="practice-byline"><BrandMark/>{tr("入门练习")}<span>{tr("3 步 · 约 2 分钟")}</span></div>
      <h2 id="practice-welcome-title">{tr("一起筹备换书日")}</h2>
      <p>{tr("周六，社区阅览室要办一场换书会。在脑图里给志愿者加一项任务，保存你的第一张画板。")}</p>
      <div className="practice-actions">
        <Control as="button" type="button" id="practice-start" className="practice-primary">
          {tr("开始练习")}<HeaderGlyph name="forward"/>
        </Control>
        <Control as="button" type="button" id="practice-dismiss">{tr("直接使用空白画板")}</Control>
      </div>
      <Control as="button" type="button" id="practice-hide-welcome" className="practice-quiet">{tr("不再显示")}</Control>
    </div>
  </section>;
}

function Instruction({step}:{step:PracticeStep}){
  const ui=useWorkspace(),keys=useView(ui.shortcuts);
  switch(step){
    case "select":return tr("点击画布上橙色框内的「人手」。");
    case "add":{
      const shortcut=keys.label("mind-child");
      return <>{tr("点击圈出的加号")}{shortcut&&<>{tr("，或按 ")}<kbd>{shortcut}</kbd></>}{tr("新建子主题。")}</>;
    }
    case "write":return <>{tr("输入任务，例如「补充书券」，按 ")}<kbd>Enter</kbd>{tr(" 确认。")}</>;
    case "save":return ui.offline?tr("任务已添加。下载画板文件，下次可以接着改。"):tr("任务已添加。选择一个位置，保存这张画板。");
    case "done":return tr("下次打开这个文件，就能接着编辑。");
    case "missing":return keys.changed("undo")?tr("「人手」主题已移除。可撤销操作或重新开始练习。"):
      tr("「人手」主题已移除。按 Ctrl+Z 撤销，或重新开始练习。");
  }
}

function PracticeActions({step}:{step:PracticeStep}){
  const ui=useWorkspace(),command=ui.offline?"project-export":"save",save=useView(ui.control(command));
  return <div className="practice-actions">
    {step==="select"&&<Control as="button" type="button" id="practice-locate" className="practice-assist">
      <HeaderGlyph name="locate"/>{tr("定位到人手")}
    </Control>}
    {step==="add"&&<button type="button" className="practice-assist"
      onClick={event=>ui.dispatch("mind-child","click",event.nativeEvent)}>
      <HeaderGlyph name="plus"/>{tr("新增子主题")}
    </button>}
    {step==="write"&&<span className="practice-cancel"><kbd>Esc</kbd>{tr("取消编辑")}</span>}
    {step==="missing"&&<Control as="button" type="button" id="practice-start" className="practice-assist">
      <HeaderGlyph name="reset"/>{tr("重新开始练习")}
    </Control>}
    {step==="save"&&<button type="button" className="practice-primary" disabled={save.disabled}
      onClick={event=>ui.dispatch("workbench-command-"+command,"click",event.nativeEvent)}>
      <HeaderGlyph name="save"/>{tr("保存练习")}</button>}
    {step==="done"&&<Control as="button" type="button" id="practice-new" className="practice-primary">
      <HeaderGlyph name="plus"/>{tr("新建自己的画板")}
    </Control>}
    <Control as="button" type="button" id="practice-dismiss" className="practice-quiet">
      {step==="done"?tr("继续编辑这张图"):tr("退出引导")}
    </Control>
  </div>;
}

export function DesktopOnboarding(){
  const ui=useWorkspace(),step=useView(ui.onboarding);
  if(!step)return null;
  if(step==="welcome")return <Welcome/>;
  const done=step==="done",missing=step==="missing";
  const number=step==="select"?1:step==="add"||step==="write"?2:step==="save"?3:0;
  const titles=[tr("选中「人手」分支"),step==="write"?tr("写下你的任务"):tr("给「人手」加一项任务"),tr("保存你的第一张画板")];
  const progress=number?tr("换书日练习 · 第 ")+number+tr(" 步，共 3 步"):done?tr("练习完成"):tr("换书日练习");
  return <section className="practice-guide" aria-label={tr("换书日入门练习")} data-practice-step={step}>
    <PracticeIllustration complete={done}/>
    <div className="practice-copy" role="status" aria-atomic="true">
      <div className="practice-progress">
        {done?<HeaderGlyph name="check"/>:<HeaderGlyph name="mind"/>}{progress}
      </div>
      {done||missing?<div className="practice-result">
        <h2>{done?tr("画板已保存"):tr("找回练习分支")}</h2>
        <p><Instruction step={step}/></p>
        {done&&<Control as="span" id="practice-saved-path"/>}
      </div>:<ol className="practice-steps">
        {titles.map((title,index)=>{
          const current=number===index+1,complete=index+1<number;
          return <li key={index} aria-current={current?"step":undefined} data-complete={complete||undefined}>
            <span className="practice-index" aria-hidden="true">{complete?<HeaderGlyph name="check"/>:index+1}</span>
            <div>{current?<><h2>{title}</h2><p key={step}><Instruction step={step}/></p></>:title}</div>
          </li>;
        })}
      </ol>}
    </div>
    <PracticeActions step={step}/>
  </section>;
}
