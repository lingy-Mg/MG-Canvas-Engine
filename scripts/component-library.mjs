// All specialized presets are built through the same factory used by the canvas shelf.
import {library,fromLibrary,isExtra} from "../features/component-library.ts";
import {layoutsFor,variantHeight} from "../features/component-variants.ts";
import {skins} from "../features/components.ts";
/** @type {Array<{op:"control",id:string,config:unknown} | {op:"create"|"update"}>} */
const ops=[];
const all=library.filter(isExtra);
const perColumn=[
  e=>["输入","日期时间"].includes(e.category),
  e=>["选择","导航"].includes(e.category),
  e=>["数值","展示"].includes(e.category),
  e=>e.category==="操作"
];
const headings=["输入与日期","选择与导航","数值与反馈","操作与状态"];
const examples={time:"14:30",datetime:"2027-03-10T14:30",month:"2027-03",week:"2027-W10",tags:"设计、开发",
  count:"在下方核对字符数",code:"const ready = true",email:"hello@example.org",url:"https://example.org",tel:"010 1234 5678",
  today:"2027-03-10",periods:"2027-03-10/2027-03-16",ticks:"60",vertical:"60",dashboard:"68",striped:"68"};
function text(id,label,x,y,width,size){
  ops.push({op:"create",value:{id,kind:"text",at:{x,y},width,height:size+18,text:label,fontSize:size,
    fontWeight:size>=18?700:500,colorMode:"auto",color:"#193B56",align:"left",rotation:0}});
}
function place(item,x,y,width,height,skin=0){
  const {id,label,interaction:config}=item;
  const {fill,stroke}=skins[skin];
  ops.push({op:"control",id,x,y,width,height,label,config},{op:"update",id,fields:{fill,stroke,cornerRadius:9}});
}
text("heading","组件库    /    专项控件",16,0,1060,36);
text("help","直接试用控件。按 F2 修改样式、尺寸和反馈状态。",1100,12,820,20);
for(const [i,filter] of perColumn.entries()){
  const x=i*506;
  text("column"+i,"0"+(i+1)+"    "+headings[i],x+16,84,460,23);
  let y=149;
  for(const entry of all.filter(filter)){
    const {variant:v,kind,category,label}=entry;
    const layouts=Object.keys(layoutsFor(kind,v));
    for(const layout of layouts.length?layouts:[""]){
      const id=kind==="button"||kind==="form"||kind==="switch"||kind==="checkbox"||kind==="task"||layout?
        kind+v+(layout==="row"?"":layout):v;
      const item=fromLibrary(entry,id,{x,y}),c=item.interaction;
      if(layout){
        c.settings.layout=layout;
        item.label=kind==="multi"?"分段多选":"分段单选";
      }
      if(Object.hasOwn(examples,v))c.value=examples[v];
      if(category==="操作"){
        item.label=kind==="form"?"表单 · "+label:kind==="task"?"任务 · "+label:kind==="checkbox"?"复选 · "+label:label;
        if(v==="icon"||v==="leading")c.settings.icon=kind==="form"?"edit":"add";
      }
      const height=Math.max(item.height,variantHeight(c,454));
      const w=v==="vertical"?160:v==="icon"?70:category==="操作"?254:454;
      place(item,x,y,w,height,["button","form"].includes(kind)?1:0);
      if(category==="操作")text("label"+id,({button:"按钮",form:"表单",switch:"开关",checkbox:"复选框",task:"独立任务"})[kind]+"  /  "+label,x+280,y+Math.round((height-32)/2),207,15);
      y+=height+21;
    }
  }
  if(i===0){
    text("sectionStates","05    勾选与开关状态",x+16,y+22,460,22);
    y+=82;
    for(const [key,label,kind,value,readOnly] of [
      ["mixed","部分选中","checkbox","mixed"],["checked","已选中","checkbox","true"],
      ["unchecked","未选中","checkbox","false"],["on","已打开","switch","true"],
      ["off","已关闭","switch","false"],["locked","只读开关","switch","true",true]
    ]){
      const item=fromLibrary(library.find(e=>e.kind===kind&&e.variant==="default"),"state"+key,{x,y});
      item.label=label;item.interaction.value=value;
      if(readOnly)item.interaction.settings.readOnly=true;
      place(item,x,y,298,48);y+=66;
    }
  }
  if(i===3){
    const states=["info","success","warning","error","loading","readOnly","disabled","required","small","large"];
    const values=["请输入团队名称","已同步","需复核","请检查格式","正在检查","只读可复制","不可编辑","","紧凑排列","大号文字"];
    for(const [n,state] of states.entries()){
      const item=fromLibrary(library.find(e=>e.kind==="text"&&e.variant==="default"),"state"+state,{x,y});
      const c=item.interaction;
      item.label=["提示","成功","警告","错误","加载","只读","禁用","必填","小号","大号"][n];
      if(n<5){c.settings.feedback=state;c.settings.feedbackText=values[n];}
      else if(n>=8)c.settings.size=state;
      else if(state==="disabled")c.disabled=true;
      else c.settings[state]=true;
      c.value=n<5?"产品设计":values[n];
      const h=Math.max(item.height,variantHeight(c,454));
      place(item,x,y,454,h);y+=h+20;
    }
  }
}
export {ops as libraryExamples};
if(import.meta.main)process.stdout.write(JSON.stringify(ops)+"\n");
