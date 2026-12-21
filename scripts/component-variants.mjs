// Recreate an editable board from the live shelf catalogue. Pipe stdout to an --ops file.
import {newComponent,presets,skins} from "../features/components.ts";
import {basicVariants} from "../core/interactions.ts";
import {layoutsFor,variantHeight,variantsFor} from "../features/component-variants.ts";

const ops=[],pane=1568,columns=["首页","搜索","详情","结算"],names=["林夏","陈嘉","苏言","高原"];
const tasks=columns.map((_,i)=>({id:"task"+i}));
// The second board (component-library.mjs) covers specialized inputs and navigation.
function basics(kind){const labels=variantsFor(kind);return ["default",...basicVariants[kind]].map(v=>[v,labels[v]]);}
const variants=Object.keys(presets).reduce((sum,k)=>sum+basics(k).length,0);
function title(id,text,x,y,width,size=18){
  ops.push({op:"create",value:{id,kind:"text",at:{x,y},width,height:size+14,text,
    fontSize:size,fontWeight:size>=18?700:500,colorMode:"auto",color:"#193B56",align:"left",rotation:0}});
}
title("headline",`组件样式  /  ${Object.keys(presets).length} 类 · ${variants} 项`,16,0,1200,36);
title("tip","每列对应一个页面。点开关、拖滑块，或更改单选和多选，再对照其他排法。",pane+16,9,1450,20);

function rows(left){
  let y=86;
  return (kind,heading,configure,{layout,prefix=kind}={})=>{
    const entries=basics(kind),stride=Math.floor((pane-32)/entries.length);
    const suffix=layout??"",labels=entries.map(([,label])=>label).join("  /  ");
    title("head"+prefix+suffix,heading+"    ·    "+labels,left+16,y,pane-60);
    y+=46;
    let high=0;
    const row=[];
    for(const [i,[variant,style]] of entries.entries()){
      const {label=style,skin=0,minHeight=48,settings,...patch}=configure(i,style);
      const id=prefix+suffix+i,x=left+stride*i,width=stride-18;
      const {interaction}=newComponent(kind,id,{x,y});
      const config={...interaction,...patch,settings:{...settings,variant,...(layout?{layout}:{})}};
      if(config.target)delete config.value;
      const height=Math.max(minHeight,variantHeight(config,width));
      const {fill,stroke}=skins[skin];
      const control={op:"control",id,x,y,width,height,label,config};
      row.push(control);
      ops.push(control,{op:"update",id,fields:{fill,stroke,cornerRadius:10}});
      high=Math.max(high,height);
    }
    for(const item of row)item.y+=Math.floor((high-item.height)/2);
    y+=high+24;
  };
}

const left=rows(0),right=rows(pane);
const group=i=>({group:(columns[i]??"全局")+"验收"});
const bind=(i,field)=>({target:tasks[i],field});
left("task","01    发布验收",i=>({
  label:columns[i]+"验收",task:{stage:"active",progress:[35,55,75,90][i],owner:names[i],
    date:"2027-03-1"+i,endDate:"2027-03-1"+(i+4),priority:"中",tags:"图、文"}
}));
left("switch","02    完成开关",i=>({...bind(i,"completed"),label:columns[i]+"已完成"}));
left("checkbox","03    复选框",i=>({...bind(i,"completed"),label:columns[i]+"通过"}));
left("button","04    操作按钮",i=>({
  ...bind(i%4,"completed"),command:i===4?"reopen":"complete",
  label:i===4?"重新打开首页":"完成"+columns[i],skin:1
}));
left("select","05    状态下拉框",i=>({
  ...bind(i,"status"),options:["todo","active","blocked","done"],label:columns[i],
  settings:{labels:["待办","进行中","阻塞","已完成"]}
}));
left("number","06    进度数值",i=>({...bind(i%4,"progress"),label:columns[i%4],settings:{unit:"%"}}));
left("range","07    拖动进度",i=>({...bind(i,"progress"),label:columns[i]}));
left("progress","08    进度反馈",i=>({...bind(i,"progress"),label:columns[i],skin:[0,3,5,4][i]}));
left("text","09    负责人",i=>({...bind(i,"owner"),label:columns[i],settings:group(i)}));
left("textarea","10    备注",i=>({...bind(i,"note"),label:columns[i],minHeight:92,settings:{...group(i),help:"输入复测记录"}}));
left("text","11    版本号",i=>({value:"v2."+i,label:"版本",settings:group(i)}),{prefix:"build"});
left("display","12    实时摘要",i=>({...bind(i,"progress"),label:columns[i],aliases:{build:{id:"build"+i}},
  settings:{format:"{build.value}  ·  {target.owner}  ·  {target.progress}%"}}));
left("form","13    表单",i=>({label:i===4?"批量调整排期":"填写"+columns[i]+"验收",skin:1,settings:group(i)}));

let n=14;
for(const kind of ["radio","multi"]){
  const single=kind==="radio";
  for(const [layout,name] of Object.entries(layoutsFor(kind))){
    right(kind,(n++)+"    "+(single?"单选":"多选")+"  /  "+name,i=>({
      ...bind(i,single?"priority":"tags"),label:columns[i],options:single?["低","中","高","急"]:["图","文","声","像"],
      settings:layout==="row"?group(i):{}
    }),{layout});
  }
}
right("date","20    开始日期",i=>({...bind(i,"date"),label:columns[i],settings:group(4)}));
right("dates","21    日期范围",i=>({...bind(i,"date"),label:columns[i],settings:{...group(i),...(i!==3?{hideLabel:true}:{})}}));
right("gantt","22    联动排期",i=>({...bind(i*2,"date"),label:columns.slice(i*2,i*2+2).join("与")+"排期",
  minHeight:218,aliases:{second:tasks[i*2+1]}}));

export {ops as variantExamples};
if(import.meta.main)process.stdout.write(JSON.stringify(ops)+"\n");
