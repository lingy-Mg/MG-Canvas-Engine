import {basicVariants,componentVariants,type Interaction} from "../core/interactions.ts";
import type {Point} from "../core/geometry.ts";
import {newComponent,presets,type ComponentKind,type Component} from "./components.ts";
import {footprint,variantHeight,variantsFor} from "./component-variants.ts";

export type LibraryItem={kind:ComponentKind;variant:string;label:string;category:string};
function category(kind:ComponentKind,v:string){
  if(["time","datetime","month","week"].includes(v)||kind==="date"||kind==="dates")return "日期时间";
  if(["text","textarea","variable"].includes(kind))return "输入";
  if(["select","multi","radio"].includes(kind))return ["tabs","steps","breadcrumb"].includes(v)?"导航":"选择";
  if(["number","range","progress"].includes(kind))return "数值";
  if(kind==="display"||kind==="gantt")return "展示";
  return "操作";
}
const kinds=Object.keys(presets) as ComponentKind[];
export const library:LibraryItem[]=kinds.flatMap(kind=>{
  const labels=variantsFor(kind);
  return Object.keys(labels).map(variant=>({
    kind,variant,label:labels[variant],category:category(kind,variant)
  }));
});
export function isExtra({kind,variant}:LibraryItem){
  return variant!=="default"&&!basicVariants[kind].includes(variant);
}

export const componentIcons={
  add:"添加",check:"完成",edit:"编辑",search:"搜索",arrow:"下一步",save:"保存",send:"发送",
  delete:"删除",star:"收藏",refresh:"刷新",close:"关闭",more:"更多"
};
export const feedbackLabels={info:"提示",success:"成功",warning:"警告",error:"错误",loading:"加载中"};

const paths=["华东/上海/浦东","华东/上海/徐汇","华东/杭州/西湖","华南/深圳/南山","华南/广州/天河"];
const stages=["计划","设计","开发","验收"];
const samples:Record<string,string>={
  color:"#FF6000",rating:"3",hearts:"3",pagination:"3",pager:"3",badge:"8",alert:"尚有 2 项待确认",avatar:"林夏",
  spinner:"正在加载",collapse:"在这里写补充信息。点击标题可展开或收起。",statistic:"1,280",empty:"暂无记录",
  timeline:"需求确认\n界面设计\n交付验收",divider:"详细信息",skeleton:""
};
export function fromLibrary(entry:LibraryItem,id:string,at:Point):Component{
  const {kind,variant,label}=entry;
  const item=newComponent(kind,id,at);
  if(variant==="default")return item;
  const extra=isExtra(entry);
  const c=item.interaction;
  const patch:Partial<Interaction>=variant==="tree"||variant==="cascader"?{options:paths,value:paths[0]}:
    extra&&["select","multi","radio"].includes(kind)?{options:stages,value:kind==="multi"?"设计、开发":"设计"}:
    variant==="rating"||variant==="hearts"?{min:0,max:5,step:1}:
    variant==="pagination"||variant==="pager"?{min:1,max:12,step:1}:{};
  const settings={...c.settings,variant,...(variant==="count"?{limit:200}:{}),...(variant==="otp"?{limit:6}:{})};
  const interaction={...c,...patch,kind,settings,...(Object.hasOwn(samples,variant)?{value:samples[variant]}:{})};
  const [width,height]=footprint(variant)??[item.width,item.height];
  const title=extra&&!["task","switch","checkbox","button","form"].includes(kind)?label:item.label;
  return {...item,label:title,width,height:Math.max(height,variantHeight(interaction,width)),interaction};
}

// Machine-readable, lazy help. Keep the full catalogue out of every tools/list response.
export function controlStyles(kind?:string){
  return Object.fromEntries(kinds.filter(k=>!kind||kind===k).map(k=>[k,["default",...componentVariants[k]].join(" ")]));
}
