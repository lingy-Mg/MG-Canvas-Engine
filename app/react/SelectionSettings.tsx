import {tr} from "../i18n.ts";
import {Control,useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";

function MarqueeSample({mode}:{mode:string}){
  return <svg viewBox="0 0 112 64" fill="none" aria-hidden="true">
    {mode==="direction"?<>
      <rect x="12" y="16" width="38" height="32" rx="3" stroke="#488bde" fill="#488bde" fillOpacity=".12"/>
      <rect x="62" y="16" width="38" height="32" rx="3" stroke="#20a273" strokeDasharray="4 2" fill="#20a273" fillOpacity=".12"/>
      <path d="M21 32h20l-6-6m6 6-6 6m56-6H71l6-6m-6 6 6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
    </>:<>
      <rect x="15" y="10" width="55" height="44" rx="2" stroke="var(--focus)" fill="var(--brand)" fillOpacity=".08" strokeDasharray="4 3"/>
      {[{x:23,y:21,selected:true},{x:51,y:32,selected:mode!=="contain"},{x:66,y:14,selected:mode==="intersect"}].map(({x,y,selected})=>
        <g key={x}>
          <rect x={x} y={y} width="26" height="16" rx="4" fill={selected?"var(--brand)":"var(--surface)"} stroke={selected?"var(--brand)":"var(--muted)"}/>
          {mode==="center"&&<circle cx={x+13} cy={y+8} r="2" fill={selected?"var(--on-brand)":"var(--muted)"}/>}
        </g>)}
    </>}
  </svg>;
}

export function MarqueeChoices({label,directionHint}:{label:string;directionHint:string}){
  const ui=useWorkspace(),value=useView(ui.control("marquee-mode")).value;
  const modes=[
    ["intersect",tr("相交选中"),tr("拖框碰到对象就选中。")],
    ["contain",tr("完全包含"),tr("整个对象都在框内才选中。")],
    ["center",tr("中心点包含"),tr("对象的中心点在框内就选中。")],
    ["direction",tr("按方向"),directionHint],
  ];
  return <div className="marquee-options">
    <span>{label}</span>
    <div className="settings-themes" id="marquee-mode" role="radiogroup" aria-label={label} aria-describedby="marquee-hint">
      {modes.map(([mode,title,hint])=><label key={mode} title={hint}>
        <input type="radio" name="marquee-mode" value={mode} checked={value===mode}
          onChange={event=>ui.dispatch("marquee-mode","change",event.nativeEvent)}/>
        <span className="marquee-preview">
          <MarqueeSample mode={mode}/>
          <span className="theme-check"><HeaderGlyph name="check"/></span>
        </span>
        <span className="theme-label">{title}</span>
      </label>)}
    </div>
    <small id="marquee-hint" role="status">{modes.find(([mode])=>mode===value)?.[2]}</small>
  </div>;
}

export function IsolationOpacity({label}:{label:string}){
  const opacity=useView(useWorkspace().control("group-outside-opacity")).value;
  return <label className="settings-row isolation-opacity">
    <span>{label}</span>
    <svg viewBox="0 0 104 42" aria-hidden="true">
      <rect x="24" y="3" width="56" height="36" rx="6" stroke="var(--focus)" strokeDasharray="4 2" fill="none"/>
      <g fill="var(--brand)"><rect x="30" y="13" width="20" height="16" rx="3"/><circle cx="65" cy="21" r="9"/></g>
      <g fill="currentColor" opacity={Number(opacity)/100}><circle cx="10" cy="14" r="8"/><rect x="86" y="19" width="16" height="16" rx="3"/></g>
    </svg>
    <Control as="input" id="group-outside-opacity" aria-label={label} type="range" min={0} max={100} step={5}/>
    <Control as="output" id="group-outside-opacity-readout" htmlFor="group-outside-opacity"/>
  </label>;
}
