import {Control,useView,useWorkspace} from "./Controls.tsx";
import type {PracticeStep} from "../book-swap-practice.ts";

const instructions:Record<PracticeStep,string>={
  select:"点选画布上标出的「人手 / People」。",
  add:"点「人手」旁标出的＋，或按 Tab 添加一项准备工作。",
  write:"写下要做的事，例如「补充书券」，按 Enter 确认。",
  save:"准备工作已加到「人手」下面。点顶部的保存按钮，或按 Ctrl+S 保存练习。",
  done:"练习已保存。下次双击这个文件，就能接着编辑。",
  missing:"练习里的「人手」主题已移除。可以撤销修改，或重新开始练习。",
};

export function DesktopOnboarding(){
  const ui=useWorkspace(),step=useView(ui.onboarding);
  if(!step)return null;
  if(step==="welcome")return <section className="practice-welcome" aria-labelledby="practice-welcome-title">
    <h2 id="practice-welcome-title">试着做一张活动筹备图</h2>
    <p>给换书日加一项任务，再保存画板。约 2 分钟。</p>
    <div className="practice-actions">
      <Control as="button" type="button" id="practice-start" className="practice-primary">开始练习</Control>
      <Control as="button" type="button" id="practice-dismiss">直接使用空白画板</Control>
    </div>
  </section>;
  return <section className="practice-guide" aria-label="换书日入门练习" data-practice-step={step}>
    <div className="practice-copy" role="status">
      <strong>{step==="done"?"练习完成":"换书日练习"}</strong>
      <span>{instructions[step]}</span>
      {step==="done"&&<Control as="span" id="practice-saved-path"/>}
    </div>
    <div className="practice-actions">
      {step==="select"&&<Control as="button" type="button" id="practice-locate">定位到人手</Control>}
      {step==="missing"&&<Control as="button" type="button" id="practice-start">重新开始练习</Control>}
      {step==="done"&&<Control as="button" type="button" id="practice-new" className="practice-primary">新建自己的画板</Control>}
      <Control as="button" type="button" id="practice-dismiss">{step==="done"?"继续编辑这张图":"退出引导"}</Control>
    </div>
  </section>;
}
