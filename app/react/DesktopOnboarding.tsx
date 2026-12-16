import {useLayoutEffect,useRef} from "react";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import type {PracticeStep} from "../book-swap-practice.ts";
import {placePracticeGuide} from "../practice-guide-placement.ts";
import {BrandDiagram} from "./BrandMark.tsx";
import {HeaderGlyph} from "./HeaderCanvasActions.tsx";

const steps:Record<PracticeStep,{number?:number;title:string;instruction:string}>={
  select:{number:1,title:"选中「人手」分支",instruction:"在画布上点一下橙色框里的「人手 / People」。"},
  add:{number:2,title:"给「人手」加一项任务",instruction:"点击圈出的加号，或按 Tab 新建子主题。"},
  write:{number:2,title:"写下你的任务",instruction:"输入一件要准备的事，例如「补充书券」，再按 Enter 确认。"},
  save:{number:3,title:"保存你的第一张画板",instruction:"任务已加到「人手」下面。点「保存练习」选择文件位置。"},
  done:{title:"画板已保存",instruction:"下次打开这个文件，就能接着编辑。"},
  missing:{title:"找回练习分支",instruction:"「人手」主题已移除。按 Ctrl+Z 撤销，或重新开始练习。"},
};

export function DesktopOnboarding(){
  const ui=useWorkspace(),step=useView(ui.onboarding),keys=useView(ui.shortcuts),save=useView(ui.control("save"));
  const guide=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    const host=guide.current?.closest("#workspace");
    if(host)placePracticeGuide(host);
  },[step]);
  if(!step)return null;
  if(step==="welcome")return <section className="practice-welcome" aria-labelledby="practice-welcome-title">
    <BrandDiagram/>
    <h2 id="practice-welcome-title">试着做一张活动筹备图</h2>
    <p>用 3 步给脑图添加任务并保存画板，约需 2 分钟。</p>
    <div className="practice-actions">
      <Control as="button" type="button" id="practice-start" className="practice-primary">开始练习</Control>
      <Control as="button" type="button" id="practice-dismiss">直接使用空白画板</Control>
      <Control as="button" type="button" id="practice-hide-welcome" className="practice-quiet">不再显示</Control>
    </div>
  </section>;
  const {number,title}=steps[step];
  const instruction=step==="add"&&keys.changed("mind-child")?
    "点击圈出的加号"+(keys.label("mind-child")?"，或按 "+keys.label("mind-child")+" ":"")+"新建子主题。":
    step==="missing"&&keys.changed("undo")?"「人手」主题已移除。可撤销操作或重新开始练习。":steps[step].instruction;
  return <section ref={guide} className="practice-guide" aria-label="换书日入门练习" data-practice-step={step}>
    <div className="practice-copy" role="status" aria-atomic="true">
      <div className="practice-progress">{number?`换书日练习 · 第 ${number} 步，共 3 步`:step==="done"?"练习完成":"换书日练习"}</div>
      <h2>{title}</h2><p>{instruction}</p>
      {step==="done"&&<Control as="span" id="practice-saved-path"/>}
    </div>
    <div className="practice-actions">
      {step==="select"&&<Control as="button" type="button" id="practice-locate">定位到人手</Control>}
      {step==="missing"&&<Control as="button" type="button" id="practice-start">重新开始练习</Control>}
      {step==="save"&&<button type="button" className="practice-primary" disabled={save.disabled}
        onClick={event=>ui.dispatch("workbench-command-save","click",event.nativeEvent)}>
        <HeaderGlyph name="save"/>保存练习
      </button>}
      {step==="done"&&<Control as="button" type="button" id="practice-new" className="practice-primary">新建自己的画板</Control>}
      <Control as="button" type="button" id="practice-dismiss">{step==="done"?"继续编辑这张图":"退出引导"}</Control>
    </div>
  </section>;
}
