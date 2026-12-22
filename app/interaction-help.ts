import {tr} from "./i18n.ts";
import {signatures} from "../features/interaction-signatures.ts";
import type {Host} from "./interaction-ui.ts";
import {btn,dialog,el,input,row} from "./interaction-ui.ts";

declare const __INTERACTION_HELP__:string;
const clean=(s:string)=>s.replace(/\[([^\]]+)\]\([^)]+\)/g,"$1").replace(/\*\*/g,"").replace(/`/g,"");
function chapter(source:string){
  const [label,...lines]=source.split("\n");
  const section=el("details");
  section.append(el("summary",label.replace(/^# /,"")));
  let code:string[]|undefined;
  for(const line of lines){
    if(line.startsWith("```")){
      if(code){section.append(el("pre",code.join("\n")));code=undefined;}
      else code=[];
    }else if(code)code.push(line);
    else if(line.startsWith("### "))section.append(el("h3",clean(line.slice(4))));
    else if(line.startsWith("|")){
      if(/^\|\s*-/.test(line))continue;
      const [title,...text]=line.slice(1,-1).split(" | ");
      const block=el("div","","mi-block");
      block.append(el("strong",clean(title.trim())),el("div",clean(text.join(" | ").trim())));
      section.append(block);
    }else if(line.trim())section.append(el("p",clean(line).replace(/^- /,"• ")));
  }
  return section;
}
export function scriptHelp(host:Host,insert?:(source:string,extended:boolean)=>void){
  const page=dialog(host,tr("脚本说明")),search=input("","search",tr("按操作、命令或参数搜索")),list=el("div","","mi-block");
  const manual=el("details"),body=el("div","","mi-manual");
  manual.append(el("summary",tr("阅读完整离线手册")),body);
  manual.ontoggle=()=>{
    if(!manual.open||body.childElementCount)return;
    for(const section of __INTERACTION_HELP__.split(/^## /m))body.append(chapter(section));
  };
  page.body.append(el("p",tr("用 let 保存计算结果，if 选择分支，require 检查条件。用 object(\"编号或名称\") 引用画板对象。")),
    el("pre",'let review = shape.create("复核", 200, 160)\nstyle.set(review, "fill", "#D8EFE9")\nlink.create(target, review)'),
    el("p",tr("行列从 1 开始。@ 表示引用，? 表示参数可省略。插入后请替换示例名称和参数。")),manual,search,list);
  function render(limit=24){
    const q=search.value.trim().toLowerCase();
    const results=document.createDocumentFragment();
    const matches=signatures().filter(def=>(def.help+def.usage+def.policy).toLowerCase().includes(q));
    for(const def of matches.slice(0,limit)){
      const line=row(el("span",def.help+" · "+def.usage+" · "+def.policy));
      if(insert)line.append(btn(tr("插入"),()=>{page.close();insert(def.code,def.extended);}));
      results.append(line);
    }
    if(matches.length>limit)results.append(btn(tr("继续显示 · 还有 ")+(matches.length-limit)+tr(" 条"),()=>render(limit+24)));
    if(!results.childElementCount)results.append(el("p",tr("没有匹配的命令，可展开手册查阅写法和示例。")));
    list.replaceChildren(results);
  }
  search.oninput=()=>render();render();page.foot.append(btn(tr("返回编辑"),page.close));search.focus();
}
