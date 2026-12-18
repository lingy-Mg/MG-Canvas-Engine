import {setTypesetter,type Typesetter} from "../platform/formulas.ts";
import type {TexPackage} from "../platform/latex.ts";
import type {WorkspaceUI} from "./react/workspace-ui.ts";

export const latexStorageKey="mg-canvas:latex:v1";
export const texPackages={
  ams:["常用公式","矩阵、对齐与多行公式"],
  mhchem:["常用公式","化学式与反应方程式"],
  cancel:["常用公式","约分线与消去标记"],
  physics:["常用公式","向量、微分与偏导数"],
  mathtools:["常用公式","分段公式与对齐增强"],
  boldsymbol:["常用公式","加粗数学符号"],
  braket:["科学记号","量子态与内积"],
  units:["科学记号","单位与斜分数"],
  gensymb:["科学记号","度、摄氏度与欧姆"],
  upgreek:["科学记号","正体希腊字母"],
  extpfeil:["科学记号","长箭头与长等号"],
  centernot:["科学记号","居中否定斜线"],
  amscd:["方程与推导","交换图"],
  cases:["方程与推导","带编号的分段公式"],
  empheq:["方程与推导","方程组括号与标注"],
  bussproofs:["方程与推导","逻辑证明树"],
  color:["颜色与标记","文字和背景颜色"],
  colortbl:["颜色与标记","表格行列着色"],
  bbox:["颜色与标记","带底色或边框的公式"],
  enclose:["颜色与标记","圈注与框线"],
  bbm:["字体与文字","双线体数字与字母"],
  bboldx:["字体与文字","双线体希腊字母等"],
  dsfont:["字体与文字","双线体数学字体"],
  unicode:["字体与文字","按编码插入字符"],
  textcomp:["字体与文字","补充文字符号"],
  textmacros:["字体与文字","文字中的格式命令"],
  verb:["字体与文字","原样显示文字"],
  newcommand:["自定义命令","单条公式内定义宏"],
  begingroup:["自定义命令","宏的局部分组"],
} as const satisfies Record<TexPackage,readonly [string,string]>;
export const packageNames=Object.keys(texPackages) as TexPackage[];
export type LatexSettings=Readonly<{enabled:boolean;packages:readonly TexPackage[]}>;
export const defaultLatex:LatexSettings={enabled:false,packages:["ams"]};
export const requires:Partial<Record<TexPackage,TexPackage>>={begingroup:"newcommand",empheq:"ams"};

export function selectPackages(chosen:readonly TexPackage[],name:TexPackage,checked:boolean){
  const names=new Set(chosen),dependency=requires[name];
  if(checked){
    names.add(name);
    if(dependency)names.add(dependency);
  }else{
    names.delete(name);
    for(const p of names)if(requires[p]===name)names.delete(p);
  }
  return packageNames.filter(p=>names.has(p));
}

export function parseLatexSettings(raw:string|null):LatexSettings{
  try{
    const value=raw&&JSON.parse(raw);
    if(typeof value?.enabled==="boolean"&&Array.isArray(value.packages)){
      const selected=new Set(value.packages);
      for(const p of packageNames)if(selected.has(p)&&requires[p])selected.add(requires[p]);
      return {enabled:value.enabled,packages:packageNames.filter(name=>selected.has(name))};
    }
  }catch{/* Ignore unreadable preferences. */}
  return defaultLatex;
}
export function loadLatexSettings(){
  try{return parseLatexSettings(window.localStorage.getItem(latexStorageKey));}
  catch{return defaultLatex;}
}
export function saveLatexSettings(settings:LatexSettings){
  try{window.localStorage.setItem(latexStorageKey,JSON.stringify(settings));return true;}
  catch{return false;}
}

async function load(packages:readonly TexPackage[]){
  const {loadTypesetter}=await import("../platform/latex.ts");
  return loadTypesetter(packages);
}

// Never publish an earlier import after the user has changed the selection,
// disabled typesetting or closed the workspace.
export function bindLatex(ui:WorkspaceUI,refresh:()=>void,loader=load){
  let request=0;
  async function update(){
    const ticket=++request,{enabled,packages}=ui.latex.read();
    let next:Typesetter|undefined;
    if(enabled){
      ui.latexStatus.set("loading");
      try{next=await loader(packages);}catch{/* Keep the source visible and offer retry. */}
      if(request!==ticket)return;
    }
    setTypesetter(next);
    ui.latexStatus.set(next?"ready":enabled?"failed":"off");
    refresh();
  }
  const unsubscribe=ui.latex.subscribe(update);
  if(ui.latex.read().enabled)void update();
  return ()=>{request++;unsubscribe();setTypesetter();};
}
