import {tr} from "../i18n.ts";
import {connectionMenus} from "../connector-options.ts";
import {Control,useView,useWorkspace} from "./Controls.tsx";

const paths:Record<string,string>={
  auto:"M3 12H11C18 12 18 4 25 4H33M29 1L33 4 29 7",
  orthogonal:"M2 13H18V3H34",curve:"M2 13C19 13 17 3 34 3",
  open:"M2 8H33M23 2L33 8 23 14",
};
const tips:Record<string,string>={
  triangle:"M34 8L21 2V14Z",stealth:"M34 8L19 1 23 8 19 15Z",diamond:"M34 8L26 2 18 8 26 14Z"
};
const dashes:Record<string,string>={dashed:"6 6",dotted:".1 5",dashDot:"7 4 .1 4"};
export function ConnectorSample({value}:{value:string}){
  const start=value==="start"||value==="both",end=value==="end"||value==="both";
  return <svg viewBox="0 0 36 16" className="connector-sample" aria-hidden="true" fill="none"
    stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[value]??("M"+(start?9:2)+" 8H"+(end?27:tips[value]?24:34))} strokeDasharray={dashes[value]}/>
    {start&&<path d="M2 8L12 3V13Z" fill="currentColor" stroke="none"/>}
    {end&&<path d="M34 8L24 3V13Z" fill="currentColor" stroke="none"/>}
    {tips[value]&&<path d={tips[value]} fill="currentColor" stroke="none"/>}
  </svg>;
}

function ConnectionMenu({menu:[key,title,options]}:{menu:typeof connectionMenus[number]}){
  const id="connect-"+key;
  const state=useView(useWorkspace().control(id));
  const [value,label]=options.find(([option])=>option===state.value)??options[0];
  return <label className="connect-choice" title={title+" · "+label}>
    <ConnectorSample value={value}/><span>{label}</span>
    <Control as="select" id={id} aria-label={title} value={value}>
      {options.map(([option,text])=><option key={option} value={option}>{text}</option>)}
    </Control>
  </label>;
}
export function ConnectorTools(){
  return <Control id="connect-tools" deferChildren className="tool-strip secondary-tools" role="group" aria-label={tr("连线与箭头")} hidden>
    <Control as="button" id="connect-snap" type="button" title={tr("吸附到对象或节点端口，靠近边框优先贴边")} aria-pressed="true">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
        <path d="M5 4h5v9a2 2 0 0 0 4 0V4h5v9a7 7 0 0 1-14 0ZM5 8h5m4 0h5"/>
      </svg><span>{tr("吸附")}</span>
    </Control>
    <span className="tool-sep" aria-hidden="true"/>
    {connectionMenus.map(menu=><ConnectionMenu key={menu[0]} menu={menu}/>)}
  </Control>;
}
