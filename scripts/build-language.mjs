// Compile UI literals in the same bundle as their callers. Neither language
// needs a startup fetch, a whole-catalog parse or a second render.
import {readFile} from "node:fs/promises";
import {parse} from "acorn";
import {transform} from "esbuild";
import {english} from "../app/english.ts";
import {texPackages} from "../app/latex.ts";
import {fontChoices} from "../platform/text-metrics.ts";
import {drawingThemes} from "../renderers/drawing-theme.ts";
import {styleNames} from "../features/creation-styles.ts";
import {noteColors} from "../features/calendar-notes.ts";
import {inkColors} from "../features/ink-palette.ts";
import {prototypeShapes} from "../features/prototype-catalog.ts";
import {wireframes} from "../features/wireframes.ts";
import {families} from "../features/component-catalog.ts";
import {componentIcons,feedbackLabels,library} from "../features/component-library.ts";
import {layoutsFor} from "../features/component-variants.ts";

// Only optionLabel() consumes labels supplied by built-in data at runtime.
// Keep the component catalog in the optional workbench.
function optionDictionary(controls){
  const names=controls?[
    "常用","单行输入","点击现有元素",...Object.values(componentIcons),...Object.values(feedbackLabels),
    ...[...wireframes,...prototypeShapes].flatMap(entry=>[entry.label,entry.category]),
    ...families.flatMap(f=>[f.label,...f.modes.map(m=>m.name)]),
    ...library.flatMap(({label,category,kind,variant})=>[label,category,...Object.values(layoutsFor(kind,variant))]),
  ]:[
    "计时器","倒计时","正计时","开始倒计时","开始正计时","设置时长","提醒音开","提醒音关"," 分钟",
    "重置","时间到","停止倒计时？","停止正计时？","取消","确认停止","再来一轮","再加 1 分钟","完成",
    "共 ","已暂停","继续","暂停","停止",
    ...Object.values(texPackages).flat(),...Object.values(fontChoices).map(f=>f.label),
    ...drawingThemes.map(t=>t.label),...Object.values(styleNames),
    ...noteColors.map(c=>c.name),...inkColors.map(([name])=>name),
    "全部","已排期","随父项","未排期","里程碑","时间段","今天","未开始","进行中","已逾期","已完成",
    "完成整张脑图","重开整张脑图","完成整个分支","重开整个分支","标记完成","取消完成",
  ];
  const keys=[...new Set(names)].filter(k=>/\p{Script=Han}/u.test(k));
  for(const key of keys)if(!Object.hasOwn(english,key))throw new Error("Missing built-in label: "+key);
  return Object.fromEntries(keys.map(key=>[key,english[key]]));
}

// Parse the transpiled JS, never replace strings in comments, examples or scripts.
export function inlineLabels(code,source){
  const tree=parse(code,{sourceType:"module",ecmaVersion:"latest"});
  const binding=tree.body.find(n=>n.type==="ImportDeclaration"&&n.source.value.endsWith("/i18n.ts")&&
    n.specifiers.some(s=>s.imported?.name==="tr"&&s.local.name==="tr"));
  if(!binding)return code;
  const parts=[];
  let offset=0;
  function visit(node){
    if(node.type==="CallExpression"&&node.callee.name==="tr"){
      const [key]=node.arguments;
      if(node.arguments.length!==1||key.type!=="Literal"||!Object.hasOwn(english,key.value))
        throw new Error("Expected a translated literal in "+source+" at "+node.start);
      parts.push(code.slice(offset,node.start),"(__uiEnglish?",JSON.stringify(english[key.value]),":",code.slice(key.start,key.end),")");
      offset=node.end;
      return;
    }
    for(const child of Object.values(node)){
      if(Array.isArray(child)){
        for(const item of child)if(item?.type)visit(item);
      }else if(child?.type)visit(child);
    }
  }
  visit(tree);
  return 'import {englishMode as __uiEnglish} from '+JSON.stringify(binding.source.value)+';\n'+parts.join("")+code.slice(offset);
}

export function compileLanguage(controls=false){
  const options=optionDictionary(controls);
  return {name:"inline-ui-labels",setup({onResolve,onLoad}){
    onResolve({filter:/^\.\/english\.ts$/},({importer})=>{
      if(importer.endsWith("i18n.ts"))return {path:"options",namespace:"ui-options"};
    });
    onLoad({filter:/.*/,namespace:"ui-options"},()=>({contents:"export const english="+JSON.stringify(options)}));
    onLoad({namespace:"file",filter:/[/\\]app[/\\].*\.tsx?$/},async({path})=>{
      const text=await readFile(path,"utf8");
      if(!text.includes("/i18n.ts")||!/\btr\s*\(/.test(text))return;
      const {code}=await transform(text,{loader:path.endsWith(".tsx")?"tsx":"ts",jsx:"automatic",target:"esnext"});
      return {contents:inlineLabels(code,path)};
    });
  }};
}
