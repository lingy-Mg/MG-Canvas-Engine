import {styledFields,type Interaction,type Preferences} from "../core/interactions.ts";
import {library,type LibraryItem} from "./component-library.ts";
import {variantsFor} from "./component-variants.ts";
import type {InsertKind} from "./components.ts";

// A control's value type is part of the file format. Its purpose in the editor
// can be more specific (rating vs page number), and may have several appearances.
type Mode={name:string;entries:LibraryItem[]};
export type Family={label:string;entry:LibraryItem;common:boolean;modes:Mode[]};
const byKey=new Map(library.map(entry=>[entry.kind+"."+entry.variant,entry]));
const owners=new Map<string,{family:Family;mode:Mode}>();
const field=["default","line","filled","stacked"];
const plainLabels=variantsFor("text");
const fieldLabels=Object.fromEntries(field.map(key=>[key,plainLabels[key]]));
function family(kind:InsertKind,label:string,groups?:Record<string,string[]>|string[],common=false):Family{
  const options=Array.isArray(groups)?{"":groups}:groups??{"":Object.keys(variantsFor(kind))};
  const modes=Object.entries(options).map(([name,keys])=>({
    name,entries:keys.map(key=>byKey.get(kind+"."+key)!)
  }));
  const result={label,entry:modes[0].entries[0],modes,common};
  for(const mode of modes)for(const entry of mode.entries)owners.set(kind+"."+entry.variant,{family:result,mode});
  return result;
}

// Exactly one insert button per purpose, shared by the common and category views.
export const families=[
  family("button","按钮",undefined,true),
  family("checkbox","复选框",undefined,true),
  family("switch","开关",undefined,true),
  family("select","下拉框",{普通:field,可搜索:["combobox"],列表框:["listbox"]},true),
  family("radio","单选组",undefined,true),
  family("multi","多选组",{选项组:["default","pills","buttons","cards","segmented"],下拉多选:["dropdown"]},true),
  family("text","单行输入",{普通文本:field,搜索:["search"],邮箱:["email"],网址:["url"],电话:["tel"]},true),
  family("textarea","多行输入",{普通文本:field,字数统计:["count"],代码:["code"]},true),
  family("number","数字框",[...field,"stepper"],true),
  family("range","滑块",undefined,true),
  family("date","日期",undefined,true),
  family("progress","进度条",undefined,true),
  family("display","动态文本",["default","tag","badge","metric","statistic","notice","alert","avatar","empty"],true),
  family("text","标签输入",["tags"]),
  family("text","取色器",["color"]),
  family("text","分格码",["otp"]),
  family("select","层级选择",["tree","cascader"]),
  family("multi","穿梭框",["transfer"]),
  family("dates","日期范围"),
  family("text","时间",["time"]),
  family("text","日期时间",["datetime"]),
  family("text","月份",["month"]),
  family("text","周选择",["week"]),
  family("number","评分",["rating","hearts"]),
  family("number","分页",["pagination","pager"]),
  family("task","独立任务"),
  family("form","表单"),
  family("select","标签页",["tabs"]),
  family("select","步骤条",["steps"]),
  family("select","面包屑",["breadcrumb"]),
  family("display","加载指示",["spinner","skeleton"]),
  family("display","折叠面板",["collapse"]),
  family("display","时间线",["timeline"]),
  family("display","分隔线",["divider"])
];

export function ownerOf(c:Pick<Interaction,"kind"|"settings">){
  return owners.get(c.kind+"."+(c.settings?.variant??"default"));
}
export function componentName(c:Pick<Interaction,"kind"|"settings">){
  if(c.kind==="gantt")return "甘特图";
  return ownerOf(c)?.family.label??(c.kind==="variable"?"单行输入":"点击现有元素");
}
export function matchFamily(f:Family,query:string){
  const needle=query.trim().toLowerCase();
  const {entry}=f;
  if(!needle||f.label.includes(needle)||entry.category.includes(needle)||
    entry.variant==="default"&&entry.kind===needle)return entry;
  // Prefer an exact match in any mode over an earlier partial match.
  let partial:LibraryItem|undefined;
  for(const mode of f.modes)for(const e of mode.entries){
    if(e.variant===needle||e.label===needle)return e;
    if(!partial&&(e.label.includes(needle)||e.variant.includes(needle)||f.label.concat(e.label).includes(needle)))partial=e;
  }
  return partial;
}

// Old files store plain field styles directly in variant. For a specialized
// editor only, fieldStyle coexists with variant so its validation is preserved.
function specialized(key:string){
  return styledFields.some(v=>v===key);
}
export function appearance(c:Interaction){
  const variant=c.settings?.variant??"default",owner=ownerOf(c);
  const entries=owner?.mode.entries;
  if(c.kind==="gantt")return {styles:{},value:variant};
  if(specialized(variant))return {styles:fieldLabels,value:c.settings?.fieldStyle??"default"};
  return {styles:entries?Object.fromEntries(entries.map(e=>[e.variant,e.label])):variantsFor(c.kind),value:variant};
}

export function switchAppearance(c:Interaction,key:string,changeMode=false):Preferences{
  const {variant="default",...keep}=c.settings??{};
  delete keep.fieldStyle;
  const {styles,value}=appearance(c);
  const mode=ownerOf(c)?.family.modes.find(m=>m.entries[0].variant===key);
  if(changeMode?!mode:!Object.hasOwn(styles,key))throw new Error("请在当前组件中选择可用的样式");
  if(!changeMode&&!specialized(variant))return key==="default"?keep:{...keep,variant:key};
  const target=changeMode?key:variant;
  const style=changeMode?value:key;
  const border=style==="line"||style==="filled"||style==="stacked"?style:undefined;
  if(specialized(target))return {...keep,variant:target,...(border?{fieldStyle:border}:{})};
  return border&&mode?.entries.some(e=>e.variant===border)?{...keep,variant:border}:keep;
}
