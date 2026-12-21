// Produce editable control operations from the same presets and palette as the shelf.
import {newComponent,presets,skins} from "../features/components.ts";

const ops=[];
function title(id,text,x,y,width,size=18){
  ops.push({op:"create",value:{id,kind:"text",at:{x,y},width,height:size+16,text,
    fontSize:size,fontWeight:size<17?500:700,colorMode:"auto",color:"#193B56",align:"left",rotation:0}});
}
function sample(id,kind,label,x,y,width,skin,patch={},radius=10,height=48,group){
  const {fill,stroke}=skins[skin];
  const {interaction}=newComponent(kind,id,{x,y});
  if(group&&interaction.settings?.group)interaction.settings.group=group;
  ops.push({op:"control",id,label,x,y,width,height,config:{...interaction,...patch}},
    {op:"update",id,fields:{fill,stroke,cornerRadius:radius}});
}

function overview(){
  title("title","组件样式  /  状态对照",0,0,486,29);
  title("guide","点按钮切换状态，选中输入框后按 F2 修改外观。",575,10,520,15);
  title("palette","01    八套配色",0,74,340);
  skins.forEach(({name},i)=>sample("color"+i,"button",name,i*140-16,114,126,i));
  title("shape","02    按钮形状与状态",0,198,560);
  sample("toggle3","switch","置顶",824,490,266,0,{value:"true"});
  ["直角","圆角","胶囊","置顶"].forEach((name,i)=>
    sample("shape"+i,"button",name,280*i-16,238,266,1,i===3?{target:{id:"toggle3"},field:"value",command:"toggle"}:{},[0,10,24,10][i]));
  title("inputs","03    输入与选择",0,322,560);
  const states=[{value:"林夏"},{value:"可选中复制",settings:{readOnly:true}},{value:"暂不可用",disabled:true},{settings:{required:true,help:"填写姓名"}}];
  ["可编辑","只读","停用","必填"].forEach((name,i)=>
    sample("input"+i,"text",name,280*i-16,362,266,0,states[i]));
  sample("blank","select","状态",-16,426,266,0,{value:""});
  sample("selected","select","状态",264,426,266,3);
  sample("radio","radio","优先级",544,426,266,0);
  sample("multi","multi","范围",824,426,266,0,{options:["甲","乙","丙"],value:"甲、丙"});
  ["保留副本","同步到日历","接收邮件"].forEach((name,i)=>
    sample("toggle"+i,i<2?"checkbox":"switch",name,280*i-16,490,266,0,{value:String(i%2===1)}));
  title("feedback","04    进度反馈",0,574,540);
  ["未开始","进行中","待复核","已完成"].forEach((name,i)=>
    sample("meter"+i,"progress",name,280*i-16,614,266,[0,3,5,4][i],{value:["0","35","80","100"][i]}));
}

function matrix(){
  title("title","组件配色  /  按类型对照",0,0,1100,34);
  title("guide","每列独立联动。放大后可直接编辑，点铅笔查看属性。",1190,4,1200,23);
  const overrides={
    text:{value:"林夏"},textarea:{value:"已完成交互走查。"},
    date:{value:"2027-01-08"},task:{task:{stage:"active",progress:35,date:"2027-01-11",endDate:"2027-01-15"}}
  };
  for(const [col,skin] of skins.entries()){
    const x=164+col*394,group=skin.name+"验收",target={id:"task"+col};
    title("color"+col,skin.name,x+16,76,310,23);
    let y=133;
    // The batch validates references in order. Create the task before its readers.
    const {task,...others}=presets;
    for(const [kind,[label,,h]] of Object.entries({task,...others})){
      const height=kind==="gantt"?143:h;
      const name={task:"任务",display:"文本显示",form:"表单",gantt:"甘特图"}[kind]??label;
      if(!col)title("row"+kind,name,0,y+Math.floor(height/2)-17,148);
      const bind=kind==="dates"||kind==="gantt"?{target,field:"date"}:
        kind==="progress"||kind==="range"?{target,field:"progress"}:{};
      const patch={...overrides[kind],...bind};
      sample(kind+col,kind,{task:"发布验收",gantt:"任务排期",text:"负责人",display:"结果",textarea:"备注"}[kind]??label,
        x,y,376,col,patch,10,height,group);
      y+=height+22;
    }
  }
}
if(process.argv.includes("--matrix"))matrix();
else overview();
process.stdout.write(JSON.stringify(ops)+"\n");
