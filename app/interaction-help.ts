import {catalog} from "../features/interaction-catalog.ts";
import {hostActions} from "../features/interaction-host.ts";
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
  const page=dialog(host,"脚本说明"),search=input("","search","按操作、命令或参数搜索"),list=el("div","","mi-block");
  const manual=el("details"),body=el("div","","mi-manual");
  manual.append(el("summary","阅读完整离线手册"),body);
  manual.ontoggle=()=>{
    if(!manual.open||body.childElementCount)return;
    for(const section of __INTERACTION_HELP__.split(/^## /m))body.append(chapter(section));
  };
  page.body.append(el("p","用 let 保存计算结果，if 选择分支，require 检查条件。引用由面板点选。"),
    el("pre",'let review = shape.create("复核", 200, 160)\nstyle.set(review, "fill", "#D8EFE9")\nlink.create(target, review)'),
    el("p","行列从 1 开始。@ 表示引用，? 表示参数可省略。插入后请替换示例名称和参数。"),manual,search,list);
  function render(){
    const q=search.value.trim().toLowerCase();
    const results=document.createDocumentFragment();
    const add=(help:string,usage:string,code:string,extended=true)=>{
      if(!(help+usage).toLowerCase().includes(q))return;
      const line=row(el("span",help+" · "+usage));
      if(insert)line.append(btn("插入",()=>{page.close();insert(code,extended);}));
      results.append(line);
    };
    for(const [code,label] of [["task.complete(target)","完成任务"],["task.reopen(target)","重开任务"],["task.toggle(target)","切换完成"],
      ['task.status(target, "active")',"设置状态"],["task.progress(target, 50)","更新进度"],["task.shift(target, 1)","整体改期"],
      ['content.set(target, "完成")',"设置正文"],['cell.set(target, "已签收")',"写入单元格"],
      ['value.set(target, "待办")',"设置控件值"],['field.set(target, "owner", "林工")',"设置字段"],
      ['style.set(target, "fill", "#D8EFE9")',"设置样式"]])add(label,code,code,false);
    for(const [name,def] of Object.entries(catalog)){
      if(name==="board.request")continue;
      const args=def.params.filter(p=>!p.endsWith("?")).map((p,i)=>p.startsWith("@")?i?"other":"target":
        ["x","y","宽","高","行数","列数","行号","列号","标题列号","角度","偏移","dx","dy"].includes(p)?"1":JSON.stringify(p));
      const code=(def.result!=="void"?"let result = ":"")+name+"("+args.join(", ")+")";
      add(def.help,name+"("+def.params.join(", ")+")",code);
    }
    for(const [key,[,title]] of Object.entries(hostActions)){
      if(key==="attachment.save")continue;
      const code="board.request("+JSON.stringify(key)+")";
      add(title,code,code);
    }
    if(!results.childElementCount)results.append(el("p","没有匹配的命令，可展开手册查阅写法和示例。"));
    list.replaceChildren(results);
  }
  search.oninput=render;render();page.foot.append(btn("返回编辑",page.close));search.focus();
}
