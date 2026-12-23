import {localized,tr} from "../i18n.ts";
import {useLayoutEffect,useRef} from "react";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import type {PracticeStep} from "../book-swap-practice.ts";
import {placePracticeGuide} from "../practice-guide-placement.ts";
import {BrandDiagram} from "./BrandMark.tsx";
import {HeaderGlyph} from "./HeaderCanvasActions.tsx";

const steps:Record<PracticeStep,{number?:number;title:string;instruction:string}>=localized(()=>({
  select:{number:1,title:tr("选中「人手」分支"),instruction:tr("在画布上点一下橙色框里的「人手 / People」。")},
  add:{number:2,title:tr("给「人手」加一项任务"),instruction:tr("点击圈出的加号，或按 Tab 新建子主题。")},
  write:{number:2,title:tr("写下你的任务"),instruction:tr("输入一件要准备的事，例如「补充书券」，再按 Enter 确认。")},
  save:{number:3,title:tr("保存你的第一张画板"),instruction:tr("任务已加到「人手」下面。点「保存练习」选择文件位置。")},
  done:{title:tr("画板已保存"),instruction:tr("下次打开这个文件，就能接着编辑。")},
  missing:{title:tr("找回练习分支"),instruction:tr("「人手」主题已移除。按 Ctrl+Z 撤销，或重新开始练习。")},
}));

export function DesktopOnboarding(){
  const ui=useWorkspace(),step=useView(ui.onboarding),keys=useView(ui.shortcuts),save=useView(ui.control(ui.offline?"project-export":"save"));
  const guide=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    const host=guide.current?.closest("#workspace");
    if(host)placePracticeGuide(host);
  },[step]);
  if(!step)return null;
  if(step==="welcome")return <section className="practice-welcome" aria-labelledby="practice-welcome-title">
    <BrandDiagram/>
    <h2 id="practice-welcome-title">{tr("试着做一张活动筹备图")}</h2>
    <p>{tr("用 3 步给脑图添加任务并保存画板，约需 2 分钟。")}</p>
    <div className="practice-actions">
      <Control as="button" type="button" id="practice-start" className="practice-primary">{tr("开始练习")}</Control>
      <Control as="button" type="button" id="practice-dismiss">{tr("直接使用空白画板")}</Control>
      <Control as="button" type="button" id="practice-hide-welcome" className="practice-quiet">{tr("不再显示")}</Control>
    </div>
  </section>;
  const {number,title}=steps[step];
  const instruction=step==="save"&&ui.offline?tr("任务已加到「人手」下面。点「保存练习」下载工程文件。"):
    step==="add"&&keys.changed("mind-child")?
    tr("点击圈出的加号")+(keys.label("mind-child")?tr("，或按 ")+keys.label("mind-child")+" ":"")+tr("新建子主题。"):
    step==="missing"&&keys.changed("undo")?tr("「人手」主题已移除。可撤销操作或重新开始练习。"):steps[step].instruction;
  return <section ref={guide} className="practice-guide" aria-label={tr("换书日入门练习")} data-practice-step={step}>
    <div className="practice-copy" role="status" aria-atomic="true">
      <div className="practice-progress">{number?`${tr("换书日练习 · 第 ")}${number}${tr(" 步，共 3 步")}`:step==="done"?tr("练习完成"):tr("换书日练习")}</div>
      <h2>{title}</h2><p>{instruction}</p>
      {step==="done"&&<Control as="span" id="practice-saved-path"/>}
    </div>
    <div className="practice-actions">
      {step==="select"&&<Control as="button" type="button" id="practice-locate">{tr("定位到人手")}</Control>}
      {step==="missing"&&<Control as="button" type="button" id="practice-start">{tr("重新开始练习")}</Control>}
      {step==="save"&&<button type="button" className="practice-primary" disabled={save.disabled}
        onClick={event=>ui.dispatch(ui.offline?"workbench-command-project-export":"workbench-command-save","click",event.nativeEvent)}>
        <HeaderGlyph name="save"/>{tr("保存练习")}</button>}
      {step==="done"&&<Control as="button" type="button" id="practice-new" className="practice-primary">{tr("新建自己的画板")}</Control>}
      <Control as="button" type="button" id="practice-dismiss">{step==="done"?tr("继续编辑这张图"):tr("退出引导")}</Control>
    </div>
  </section>;
}
