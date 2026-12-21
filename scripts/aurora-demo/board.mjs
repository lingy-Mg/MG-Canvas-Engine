import {fileURLToPath} from "node:url";
import {writeFile} from "node:fs/promises";
import {clock,telemetry} from "./timeline.mjs";

const output = new URL("../../dist/qa/aurora/",import.meta.url);
const clips=[
  ["launch","点火升空",4.5,10,"塔架撤离，点火后离开发射台。"],
  ["split","两级分离",14.4,19.9,"两段分离，二级继续上升。"],
  ["land","一级着陆",35.5,40.8,"打开支腿，一级在平台回收。"],
  ["chute","二级开伞着陆",41,48,"二级由三顶降落伞带回地面。"],
  ["all","全程回放",0,48,"从准备、分离到两级安全返回。"]
];
const ops=[];
function text(id,x,y,width,height,content,size,weight=500,paint){
  ops.push({op:"create",value:{id,kind:"text",at:{x,y},width,height,rotation:0,
    fontSize:size,fontWeight:weight,color:paint??"#193B56",colorMode:paint?"custom":"auto",align:"left",text:content}});
}
text("mark",0,0,385,45,"凌霄一号   /   LX–01",29,700);
text("title",418,0,404,42,"全程回放",24,700);
text("titleNote",839,6,400,32,"虚构发射模拟    ·    画面内时间已压缩",16);
text("label",0,76,385,34,"01    选择回放片段",20,700);
const options=clips.map(item=>item[1]);
ops.push({op:"control",id:"clip",label:"片段",x:-10,y:118,width:375,height:56,
  config:{version:2,kind:"select",options:[options.at(-1),...options.slice(0,-1)],value:options.at(-1)}});
text("hint",0,259,384,33,"切换后，在脚本预演中点「确认应用」。",16);
text("stats",0,323,380,34,"02    片段遥测摘要",20,700);
function report([id,name,start,end]){
  return [
    ["任务时钟",clock(start,true),clock(end,true)],
    ...[0,1].map(i=>[(i?"二级":"一级")+"燃料",...[start,end].map(t=>telemetry(t)[i].fuel.toFixed(1)+"%")])
  ];
}
ops.push({op:"table",id:"data",x:0,y:375,width:365,minRowHeight:42,
  headerStyle:{background:"#20435B",color:"#FFFFFF",fontWeight:700},cells:[["记录","片头","片尾"],...report(clips.at(-1))]});
text("detail",0,569,394,38,clips.at(-1)[4],17);
text("tips",418,643,824,38,"点画面左下角暂停或继续。要拖动时间轴、切换视角或导出遥测，请打开同目录的 HTML。",15);
text("tag",0,643,386,34,"飞行演示   /   模拟数据",16,700,"#F37035");
// The media share a single projection area. Scripted z-order changes select one loop without duplicating data.
const aliases={picker:{id:"clip"},heading:{id:"title"},summary:{id:"detail"}};
const lines=[];
for(const clip of clips){
  const [id,name,,,detail]=clip;
  ops.push({op:"addImageFile",path:fileURLToPath(new URL(id+".webp",output)),assetId:"asset-"+id,
    value:{id:"film-"+id,kind:"image",assetId:"asset-"+id,at:{x:418,y:74},width:831,height:554,rotation:0,shadow:false}});
  aliases["film"+id]={id:"film-"+id};
  lines.push('if picker.value == "'+name+'" {',
    '  element.order(film'+id+', "front")',
    '  content.set(heading, "'+name+'")','  content.set(summary, "'+detail+'")');
  report(clip).forEach((row,r)=>row.slice(1).forEach((value,col)=>{
    const key="data"+r+col;
    aliases[key]={id:"data",row:r+1,col:col+1};
    lines.push('  cell.set('+key+', "'+value+'")');
  }));
  lines.push("}");
}
ops.push({op:"control",id:"show",x:-10,y:188,width:375,height:54,label:"切换片段并更新摘要",
  config:{version:2,kind:"button",command:"script",settings:{variant:"leading",icon:"refresh"},aliases,script:lines.join("\n")}});
ops.push({op:"update",id:"show",fields:{fill:"#FF712F",stroke:"#FF712F"}});
ops.push({op:"previewScript",id:"show"});
await writeFile(new URL("board.json",output),JSON.stringify(ops,null,2));
