import React from "react";
import {isMindLayout,type SelectableMindLayout} from "../../core/document.ts";
import {MAX_MIND_GRID_COLUMNS} from "../../core/mind-structure.ts";

type Box=[x:number,y:number,width:number,height:number];

// The first box is the parent. Lighter descendants keep the hierarchy legible at 1×.
function branch(index:number,links:string,...boxes:Box[]){
  const color=index?`var(--mi-b${index},currentColor)`:"var(--mi-root,currentColor)";
  return <g key={index} fill={color}>
    {links&&<path d={links} fill="none" stroke={color} strokeOpacity=".86"/>}
    {boxes.map(([x,y,width,height],i)=><rect key={i} x={x} y={y} width={width} height={height}
      rx="3" fillOpacity={i?0.58:1}/>)}
  </g>;
}

// A parent data-flow switches variants without replacing the focused summary.
function fishbone(single:boolean){
  const y=single?41:27;
  return <>
    {branch(0,`M5 ${y}H92`,[90,y-7,22,14])}
    {[12,40,68].map((x,i)=><g key={x} transform={`translate(${x} 0)`}>
      {single?branch(i+1,"M0 12L15 41 M-4 22H5 M0 31H10",[-8,5,19,10]):<>
        {branch(i*2+1,"M0 10L13 27 M-4 18H6",[-8,4,17,8])}
        {branch(i*2+2,"M0 44L13 27 M-4 36H6",[-8,42,17,8])}
      </>}
    </g>)}
  </>;
}

function timeline(single:boolean){
  const y=single?44:27;
  return <>
    {branch(0,`M5 ${y}H111`)}
    {[14,36,58,80,102].map((x,i)=><g key={x} transform={`translate(${x} ${y}) scale(1 ${!single&&i%2?-1:1})`}>
      {single?branch(i+1,"M0 0V-25",[-9,-38,18,14]):branch(i+1,"M0 0V-14",[-10,-23,20,11])}
      <circle r="3.5" fill={`var(--mi-b${i+1},currentColor)`}/>
    </g>)}
  </>;
}

// A one-column grid still has a header, a rail and individual cards.
// Keep cards bounded so a single column never turns into three full-width bars.
function grid(preview:boolean){
  const columns=preview?MAX_MIND_GRID_COLUMNS:3;
  return <>
    {branch(0,"",[43,2,30,10])}
    <g className="mi-grid-cards">
      <path d="M0 14H-5V42H0 M-5 25H0" stroke="var(--mi-root,currentColor)" strokeOpacity=".6" fill="none"/>
      {Array.from({length:columns},(_,i)=>
        <g key={i} style={{transform:`translateX(calc(${i} * var(--mi-column,32px)))`}}>
          {[0,1].map(row=>
            <g key={row} transform={`translate(0 ${18+row*18})`}>
              <rect height="14" rx="2.5" fill={`var(--mi-b${(i+row*3)%6+1},currentColor)`}
                style={{width:"calc(var(--mi-column,32px) - 4px)"}}/>
              {preview&&<rect y="5.5" height="3" rx="1.5" fill="white" opacity=".75"
                style={{width:"calc((var(--mi-column) - 4px) * .48)",x:"var(--mi-inset)"}}/>}
            </g>)}
        </g>)}
    </g>
  </>;
}

function drawing(layout:SelectableMindLayout,preview:boolean){
  // Small toolbar and gallery icons only have room for the first level.
  if(!preview){
    switch(layout){
      case "left":
      case "right":return <g transform={layout==="left"?"translate(116 0) scale(-1 1)":undefined}>
        {branch(0,"M34 27C64 27 53 9 79 9 M34 27C64 27 53 45 79 45",[8,16,29,22],[78,2,28,14],[78,38,28,14])}
      </g>;
      case "logic":return branch(0,"M31 27H52V8H71 M52 27H71 M52 27V46H71",
        [5,18,28,18],[70,2,39,12],[70,21,32,12],[70,40,39,12]);
      case "org":return branch(0,"M58 12V40 M18 40V25H98V40",
        [41,2,34,14],[5,38,26,14],[45,38,26,14],[85,38,26,14]);
      case "bracket":return branch(0,"M61 4C44 4 61 27 40 27C61 27 44 50 61 50",
        [4,20,30,14],[70,2,40,12],[70,21,31,12],[70,40,40,12]);
      case "fishbone":return branch(0,"M6 27H82 M14 6L31 27 14 48 M46 6L63 27 46 48",
        [81,17,28,20],[6,1,17,10],[38,1,17,10],[6,43,17,10],[38,43,17,10]);
      case "timeline":return branch(0,"M4 27H112 M18 27V9 M58 27V45 M98 27V9",
        [5,1,26,12],[45,41,26,12],[85,1,26,12]);
    }
  }
  switch(layout){
    case "left":
    case "right":return <g transform={layout==="left"?"translate(116 0) scale(-1 1)":undefined}>
      {branch(1,"M26 24C40 24 38 11 52 11 M76 11C85 11 84 7 92 7 M76 11C85 11 84 16 92 16",
        [51,6,26,10],[91,4,21,6],[91,13,16,6])}
      {branch(2,"M26 27H92",[51,22,30,10],[91,24,21,6])}
      {branch(3,"M26 30C40 30 38 43 52 43 M76 43C85 43 84 38 92 38 M76 43C85 43 84 47 92 47",
        [51,38,26,10],[91,35,16,6],[91,44,21,6])}
      {branch(0,"",[4,19,25,16])}
    </g>;
    case "balanced":return <>
      {branch(1,"M47 24C35 24 38 9 24 9",[4,4,21,10])}
      {branch(2,"M47 27H24",[7,22,18,10])}
      {branch(3,"M47 30C35 30 38 45 24 45",[4,40,21,10])}
      {branch(4,"M69 24C81 24 78 9 92 9",[91,4,21,10])}
      {branch(5,"M69 27H92",[91,22,18,10])}
      {branch(6,"M69 30C81 30 78 45 92 45",[91,40,21,10])}
      {branch(0,"",[45,19,26,16])}
    </>;
    case "tree":return <>
      {branch(0,"M16 12V41Q16 46 21 46H34 M16 23H34",[4,4,48,10])}
      {branch(1,"M43 26V30Q43 34 47 34H62",[33,19,54,8],[61,31,51,6])}
      {branch(2,"",[33,42,63,8])}
    </>;
    case "logic":return <>
      {branch(0,"M26 27H39 M39 27V14Q39 10 43 10H52 M39 27H52 M39 27V40Q39 44 43 44H52",[4,20,24,14])}
      {branch(1,"M74 10H85V7H94 M85 10V15H94",[51,5,24,10],[93,4,19,6],[93,12,16,6])}
      {branch(2,"M74 27H94",[51,22,24,10],[93,24,19,6])}
      {branch(3,"M74 44H85V39H94 M85 44V47H94",[51,39,24,10],[93,36,16,6],[93,44,19,6])}
    </>;
    case "org":return <>
      {branch(0,"M58 14V25 M18 25V22Q18 19 21 19H95Q98 19 98 22V25",[42,4,32,11])}
      {[18,58,98].map((x,i)=><g key={x} transform={`translate(${x} 25)`}>
        {branch(i+1,"M0 7V11 M-8 17V14Q-8 11 -5 11H5Q8 11 8 14V17",[-13,0,26,9],[-15,16,13,8],[2,16,13,8])}
      </g>)}
    </>;
    case "bracket":return <>
      {branch(0,"M47 6C36 6 46 27 32 27C46 27 36 48 47 48",[4,20,24,14])}
      {branch(1,"M89 5C82 5 88 11 80 11C88 11 82 17 89 17",[53,6,23,10],[94,4,18,6],[94,13,15,6])}
      {branch(2,"",[53,22,37,10])}
      {branch(3,"M89 37C82 37 88 43 80 43C88 43 82 49 89 49",[53,38,23,10],[94,35,15,6],[94,44,18,6])}
    </>;
    case "grid":return grid(preview);
    case "fishbone":return <>
      <g className="mi-flow-default">{fishbone(false)}</g>
      <g className="mi-flow-above" display="none">{fishbone(true)}</g>
      <g className="mi-flow-below" display="none" transform="translate(0 54) scale(1 -1)">{fishbone(true)}</g>
    </>;
    case "timeline":return <>
      <g className="mi-flow-default">{timeline(false)}</g>
      <g className="mi-flow-horizontal" display="none">{timeline(true)}</g>
      <g className="mi-flow-vertical" display="none">
        {branch(0,"M58 5V49")}
        {[8,18,27,36,46].map((y,i)=><g key={y} transform={`translate(58 ${y}) scale(${i%2?-1:1} 1)`}>
          {branch(i+1,"M0 0H19",[18,-4,36,8])}
          <circle r="3.5" fill={`var(--mi-b${i+1},currentColor)`}/>
        </g>)}
      </g>
    </>;
  }
}

export function MindLayoutGlyph({layout,preview=false}:{layout:string;preview?:boolean}){
  if(!isMindLayout(layout))return null;
  return <svg className={preview?"mind-layout-glyph mi-layout-preview":"mind-layout-glyph"} aria-hidden="true"
    width={preview?116:46} height={preview?54:24} viewBox="0 0 116 54"
    strokeWidth={preview?2:4.5} strokeLinecap="round" strokeLinejoin="round">
    {drawing(layout,preview)}
  </svg>;
}
