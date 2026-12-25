import {tr} from "../i18n.ts";
import {soundStyles} from "../sound-effects.ts";
import {Control,useView,useWorkspace} from "./Controls.tsx";

const waveforms={
  wood:[2,5,10,7,4,3,2,1,1],
  water:[1,2,4,7,9,7,4,2,1],
  chime:[2,7,4,9,3,6,2,4,1],
  pixel:[3,3,8,8,2,2,6,6,3],
};

export function SoundSettings({compact=false}:{compact?:boolean}){
  const ui=useWorkspace(),enabled=useView(ui.control("canvas-sounds"))["aria-checked"];
  const volume=useView(ui.control("sound-volume")).value;
  const names={wood:tr("轻木"),water:tr("水滴"),chime:tr("风铃"),pixel:tr("像素")};
  return <>
    <Control as="button" id="canvas-sounds" className="settings-row view-snap" type="button" role="switch"
      aria-label={tr("画布音效")} aria-checked={false} aria-describedby={compact?undefined:"sound-hint"}>
      {compact&&<svg className="ui-icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 9h4l5-4v14l-5-4H3zM16 9a5 5 0 0 1 0 6M19 6a9 9 0 0 1 0 12"/>
      </svg>}
      <span>{tr("画布音效")}{!compact&&<small id="sound-hint">{tr("放置、删除、编辑元素和插入脑图主题时播放短音。")}</small>}</span>
      <span className="view-switch" aria-hidden="true"/>
    </Control>
    {enabled&&<div className="sound-options">
      <div className="sound-styles" role="radiogroup" aria-label={tr("音效风格")}>
        {soundStyles.map(style=><label key={style}>
          <Control as="input" id={"sound-"+style} type="radio" name="sound-style" value={style}/>
          <svg viewBox="0 0 36 22" aria-hidden="true" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
            {waveforms[style].map((height,i)=><path key={i} d={`M${2+4*i} ${11-height}v${height*2}`}/>)}
          </svg>
          {names[style]}
        </label>)}
      </div>
      <div className="sound-level">
        <span>{tr("音量")}</span>
        <Control as="input" id="sound-volume" type="range" aria-label={tr("音量")} min={0} max={100} step={1}/>
        <output htmlFor="sound-volume">{volume}%</output>
        <Control as="button" id="sound-preview" type="button" title={tr("试听放置、插入子主题和删除")}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M4 2.8q0-1.1 1-.5l8 5q1 .7 0 1.4l-8 5q-1 .6-1-.5z"/></svg>
          {tr("试听")}
        </Control>
      </div>
    </div>}
  </>;
}
