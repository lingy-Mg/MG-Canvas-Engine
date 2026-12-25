import {tr} from "../i18n.ts";
import {useState} from "react";
import {soundPresetIds,soundStyles,type SoundCue,type SoundPreset} from "../sound-effects.ts";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";

const waveforms={
  wood:[2,5,10,7,4,3,2,1,1],
  water:[1,2,4,7,9,7,4,2,1],
  chime:[2,7,4,9,3,6,2,4,1],
  pixel:[3,3,8,8,2,2,6,6,3],
};

function PlayIcon(){
  return <svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M4 2.8q0-1.1 1-.5l8 5q1 .7 0 1.4l-8 5q-1 .6-1-.5z"/></svg>;
}

function SoundActions(){
  const ui=useWorkspace();
  const preset=useView(ui.control("sound-preset")).value as SoundPreset|"custom";
  const paperVolume=useView(ui.control("sound-paper-volume")).value;
  const levels:Record<SoundPreset,string>={
    basic:tr("极简"),light:tr("轻量"),rich:tr("丰富"),all:tr("完整"),
  };
  const hints={
    basic:tr("仅在放置和移除元素时播放。"),
    light:tr("增加连线、手写、擦除和插入脑图主题。"),
    rich:tr("在轻量基础上增加编辑、折叠展开、完成任务和撤销重做。"),
    all:tr("所有操作都有音效，包括移动、调整大小、复制和保存。"),
    custom:tr("仅播放下方勾选的操作音效。"),
  };
  const names:Record<SoundCue,string>={
    place:tr("放置元素"),remove:tr("移除元素"),connect:tr("绘制连线"),ink:tr("手写摩擦声"),erase:tr("橡皮擦声"),
    move:tr("移动元素"),resize:tr("缩放和旋转"),adjust:tr("调整属性"),
    edit:tr("开始编辑"),finish:tr("完成编辑"),cancel:tr("取消编辑"),
    child:tr("插入子主题"),sibling:tr("插入同级主题"),fold:tr("折叠或隐藏"),unfold:tr("展开或显示"),complete:tr("完成任务"),
    group:tr("创建分组"),ungroup:tr("取消分组"),lock:tr("锁定元素"),unlock:tr("解锁元素"),
    undo:tr("撤销"),redo:tr("重做"),copy:tr("复制"),save:tr("手动保存"),
  };
  const paper=[
    {cue:"ink",hint:tr("随书写速度和压感变化，普通笔和荧光笔各有专属声音。"),preview:tr("试听普通笔和荧光笔，每支笔先轻慢、再重快")},
    {cue:"erase",hint:tr("随擦动速度和压感变化，擦到笔迹时声音更厚。"),preview:tr("试听橡皮擦声，先轻擦空白，再用力擦过笔迹")},
  ] as const;
  const groups:[string,SoundCue[]][]=[
    [tr("画布操作"),["place","remove","connect","move","resize","adjust"]],
    [tr("编辑"),["edit","finish","cancel"]],
    [tr("脑图"),["child","sibling","fold","unfold","complete"]],
    [tr("分组与锁定"),["group","ungroup","lock","unlock"]],
    [tr("常用命令"),["undo","redo","copy","save"]],
  ];
  return <>
    <div className="sound-preset-title">
      {tr("音效丰富度")}
      {preset==="custom"&&<span>{tr("自定义操作")}</span>}
    </div>
    <div className="sound-presets" role="radiogroup" aria-label={tr("音效丰富度")} aria-describedby="sound-preset-hint">
      {soundPresetIds.map(key=><label key={key} title={hints[key]}>
        <Control as="input" id={"sound-preset-"+key} type="radio" name="sound-preset" value={key}/>
        {levels[key]}
      </label>)}
    </div>
    <div id="sound-preset-hint">{hints[preset]}</div>
    <details className="sound-actions">
      <summary>{tr("逐项设置")}<Control as="span" id="sound-count"/><HeaderGlyph name="chevron"/></summary>
      <div className="sound-groups">
        <Control as="button" id="sound-clear" type="button">{tr("清空选择")}</Control>
        <fieldset>
          <legend>{tr("纸笔音效")}</legend>
          <div className="paper-options">{paper.map(({cue,hint,preview})=><div key={cue} className="sound-paper">
            <label title={hint}><Control as="input" type="checkbox" id={"sound-cue-"+cue}/>{names[cue]}</label>
            <Control as="button" id={"sound-preview-"+cue} type="button" aria-label={preview} title={preview}>
              <PlayIcon/>
            </Control>
          </div>)}</div>
        </fieldset>
        <div className="sound-level paper-level" title={tr("单独调节书写和擦除的相对音量，连续书写时自动放轻。")}>
          <span>{tr("纸笔音量")}</span>
          <Control as="input" id="sound-paper-volume" type="range" aria-label={tr("纸笔音量")} min={0} max={100} step={1}/>
          <output htmlFor="sound-paper-volume">{paperVolume}%</output>
        </div>
        {groups.map(([label,cues])=><fieldset key={label}>
          <legend>{label}</legend>
          <div>{cues.map(cue=><label key={cue}>
            <Control as="input" type="checkbox" id={"sound-cue-"+cue}/>{names[cue]}
          </label>)}</div>
        </fieldset>)}
      </div>
    </details>
  </>;
}

export function SoundSettings({searching}:{searching:boolean}){
  const ui=useWorkspace(),enabled=useView(ui.control("canvas-sounds"))["aria-checked"];
  const volume=useView(ui.control("sound-volume")).value;
  const [expanded,setExpanded]=useState(!enabled);
  const open=searching||expanded;
  const names={wood:tr("轻木"),water:tr("水滴"),chime:tr("风铃"),pixel:tr("像素")};
  return <>
    <div className="sound-heading">
      <button id="canvas-sounds" className="settings-row view-snap" type="button" role="switch"
        aria-label={tr("画布音效")} aria-checked={enabled===true}
        onClick={event=>{setExpanded(true);ui.dispatch("canvas-sounds","click",event.nativeEvent);}}>
        <svg className="ui-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 9h4l5-4v14l-5-4H3zM16 9a5 5 0 0 1 0 6M19 6a9 9 0 0 1 0 12"/>
        </svg>
        <span>{tr("画布音效")}</span>
        <span className="view-switch" aria-hidden="true"/>
      </button>
      {enabled&&!searching&&<button type="button" className="sound-expand" aria-expanded={open}
        aria-controls="sound-options" onClick={()=>setExpanded(!expanded)}>
        {tr("调整音效")}<HeaderGlyph name="chevron"/>
      </button>}
    </div>
    {enabled&&<div className="sound-options" id="sound-options" hidden={!open}>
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
        <Control as="button" id="sound-preview" type="button" title={tr("试听已开启的操作，最多播放三种音效")}>
          <PlayIcon/>
          {tr("试听")}
        </Control>
      </div>
      <SoundActions/>
    </div>}
  </>;
}
