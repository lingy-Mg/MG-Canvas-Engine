// Native artwork in local coordinates. Writes tool arguments, never a project.
import {sceneBuilder} from "../../skills/mg-canvas-diagrams/examples/native-scene.mjs";
import {readFile,mkdir,writeFile} from "node:fs/promises";
const out=new URL("../../dist/qa/polar/",import.meta.url);
await mkdir(out,{recursive:true});
const source=async name=>(await readFile(new URL(name+".mgs",import.meta.url),"utf8")).replaceAll("\r\n","\n").trim();
const {part,path,box,line,ellipse,label,control,aliases,operations:ops}=sceneBuilder();
const dark="#081722",panel="#102533",lineColor="#254452",grey="#9DBBC7",white="#F4F9FE",mint="#8BF7CD",
  orange="#FF923E",blue="#86CDFC",steel="#476379",black="#102436";
const mix=(a,b,t)=>"#"+[1,3,5].map(i=>{
  const channel=c=>parseInt(c.slice(i,i+2),16);
  return Math.round(channel(a)*(1-t)+channel(b)*t).toString(16).padStart(2,"0");
}).join("");
let seed=4046;
const random=()=>((seed=seed*48271%2147483647)/2147483647);
ops.push({op:"setModule",name:"极光遥测",source:await source("polar-telemetry")});
part("station",0,0,()=>{
  box(0,0,1580,920,dark);
  box(15,86,364,818,panel);box(394,752,1170,152,panel);
  // Badge and instruments.
  ellipse(49,42,26,26,mint);ellipse(49,42,22,22,dark);
  path([25,60,49,14,51,42,70,20,47,70,46,46],mint);
  label("missionTitle",92,14,180,"极光  08",34,white,700);
  label("subtitle",280,26,235,"冰湾发射与分段回收",20,grey);
  label("stationId",1100,27,451,"POLARIS    /    08      •      模拟任务",17,mint,600,"right");
  label("clockCaption",39,110,146,"任务时间",17,grey);
  label("recording",35,744,322,"飞行记录",16,grey);
  for(const [i,x,c] of [[1,39,orange],[2,211,mint]]){
    ellipse(x+5,237,5,5,c);
    label("caption"+i,x+20,222,136,i===1?"一级高度":"二级高度",16,grey);
  }
  for(const y of [204,300,440,725])line(38,y,354,y,lineColor);
  label("plotCaption",422,768,56,"高度",16,grey);
  label("plotUnit",422,806,87,"18 km",16,grey);
  label("plotBase",422,860,88,"0 km",16,grey);
  for(let i=0;i<7;i++){
    const x=510+i*170;
    label("tick"+i,x-24,771,48,i*10+" s",14,grey,500,"center");
  }
  // Polar sky. Staggered, overlapping strips avoid seams at fractional zoom.
  for(let i=0;i<103;i++){
    const top=i/103;
    box(394,86+i*5,1170,6,top<.45?mix("#0C193B","#155067",top/.45):mix("#155067","#F5CAB2",(top-.45)/.55));
  }
  for(let j=0;j<2;j++)for(let i=0;i<48;i++){
    const wave=[];
    for(let a=0;a<=42;a++){
      const x=394+a*1170/42;
      const y=147+j*95+i*2+38*Math.sin(x*.011+j)+29*Math.sin(x*.004+.4*j)+14*Math.sin(x*.021+.03*i-.7*j);
      wave.push(x,Math.max(90,y));
    }
    path(wave,mix(j?"#1B5066":"#162F51",j?"#52A6BC":"#46CAA8",(i/48)**1.4),4,false);
  }
  for(let i=0;i<84;i++){
    const x=412+random()*1132,y=103+random()*222;
    line(x-1,y,x+1,y,"#DEFEFF",i%5===0?2:1);
    if(i%9===0){line(x,y-4,x,y+4,white);line(x-4,y,x+4,y,white);}
  }
  ellipse(1470,181,53,53,"#C4E9E5");ellipse(1470,181,48,48,"#ECF5DE");
  ellipse(1447,171,11,11,"#D6EBDE");ellipse(1461,151,5,5,"#D6EBDE");ellipse(1498,195,8,8,"#D6EBDE");
  for(let i=0;i<12;i++){
    const x=400+random()*940;
    line(x,347+i*8,x+70+random()*120,347+i*8,"#B6CFDB",1);
  }
  // Ice ridges and the fjord.
  for(let i=0;i<12;i++){
    const x=394+i*93,h=85+148*random(),top=605-h;
    const a=Math.min(1564,x+210),b=x+72;
    path([x,608,b,top,a,608],"#547899");
    path([x,608,b,top,b+17,top+65,b-6,top+62],"#94BBD3");
    path([b-37,top+h*.514,b,top,b+45,top+h*45/(a-b),b+9,top+22,b+14,top+48,b-7,top+26],"#D8ECF9");
  }
  for(let i=0;i<2;i++){
    const p=[394,620];
    for(let j=0;j<=38;j++)p.push(394+1170*j/38,518+i*37+random()*44-52*Math.cos(.38*j));
    p.push(1564,620);path(p,i?"#173D56":"#37617F");
  }
  box(394,594,1170,143,"#164462");
  for(let i=0;i<65;i++){
    const x=397+random()*1080,y=598+random()*102;
    line(x,y,x+12+random()*64,y,i%4?"#2E6785":"#6093A2",1+random());
  }
  // Deck, launch tower and two landing zones.
  for(const [x,color] of [[618,mint],[980,orange],[1342,mint]]){
    path([x-119,660,x+126,660,x+90,685,x-91,685],dark);
    box(x-93,673,191,4,steel);box(x-119,654,245,12,black);
    box(x-116,653,239,3,color);box(x-53,649,106,4,steel);
    for(const side of [-1,1]){
      line(x+side*102,653,x+side*102,630,black,4);ellipse(x+side*102,629,4,4,color);
      for(let i=0;i<4;i++)box(x+side*(37+i*18)-4,660,8,3,white);
    }
    label("deck"+x,x-160,698,320,x===980?"00    /    中央发射台":x===618?"01    /    一级回收场":"02    /    返回舱接收船",17,white,600,"center");
  }
  box(860,356,51,297,"#1B394B");
  for(let j=0;j<8;j++){
    const y=363+j*36;
    line(865,y,904,y+36,"#799DB3",3);line(904,y,865,y+36,"#4E758F",3);
    box(855,y,60,6,black);box(868,y+6,9,4,orange);
  }
  box(861,355,6,298,steel);box(901,355,7,298,steel);
  box(848,349,75,8,black);box(883,303,3,45,black);ellipse(884,300,4,4,orange);
  box(859,326,51,22,"#CADCE6");box(865,332,39,9,black);
});
part("tower",980,500,()=>{
  for(const y of [-81,42]){
    box(-83,y,61,9,black);box(-32,y-3,10,16,orange);
    line(-78,y+30,-36,y+6,steel,5);line(-77,y+3,-30,y+3,white);
  }
});
for(const [id,y] of [["plume",588],["jet",462]])part(id,980,y,()=>{
  path([-2,-4,2,-4,3,1,1,12,0,15,-2,6],orange);
  path([-1,-4,1,-4,2,2,0,10,-2,2],"#FFDD73");line(0,-4,0,6,white,1.5);
});
part("smoke",980,639,()=>{
  for(let i=0;i<18;i++)ellipse(random()*36-18,-random()*4,2+random()*4,1+random()*3,i%3?"#B8CBD6":"#E0EBE6");
});
part("chute",980,462,()=>{
  for(const u of [-12,-7,0,7,12])line(0,9,u,-4,"#FCEDD6",.55);
  path([-13,-3,-12,-6,-9,-9,-5,-11,0,-12,5,-11,9,-9,12,-6,13,-3,9,-4,7,-3,3,-4,0,-3,-3,-4,-7,-3,-9,-4],"#FF5838");
  for(const k of [-1,1])path([k*2,-4,k,-12,k*5,-11,k*7,-8,k*8,-3,k*5,-4],"#FFF4CC");
});
part("feet",980,588,()=>{
  for(const q of [-1,1]){
    line(q*3,0,q*9,6,black,1.3);line(q*6,6,q*11,6,"#FFD365",1.4);
  }
});
for(const upper of [false,true])part(upper?"pod":"core",980,upper?462:588,()=>{
  const top=upper?-43:-66,end=upper?60:66;
  path([-14,end-17,14,end-17,20,end,-20,end],black);
  box(-17,end-6,34,3,"#59778C");
  if(upper){
    path([-23,top,0,-90,23,top],white);
    path([0,-90,23,top,10,top],"#A6BAC9");
    path([-8,-74,0,-90,8,-74],orange);
  }else for(const q of [-1,1]){
    path([q*17,6,q*37,39,q*37,57,q*17,50],orange);
    path([q*20,23,q*31,39,q*31,43,q*20,40],"#FFD39E");
  }
  box(-22,top,44,end-14-top,"#E6F3F9");box(-18,top,5,end-14-top,white);
  box(10,top,12,end-14-top,"#A1B6C6");box(19,top,3,end-14-top,"#6A8AA1");
  box(-22,top,44,6,upper?black:orange);box(-22,end-23,44,9,black);
  box(-22,end-20,44,3,orange);box(-22,top+9,44,2,steel);
  if(upper){
    ellipse(0,-13,11,11,"#93ADBD");ellipse(0,-13,9,9,black);ellipse(-3,-17,3,2,blue);
    box(-8,27,16,3,steel);
  }else{
    path([-13,-11,2,-44,2,-28,13,-43,-2,-6,-1,-22],orange);
    box(-22,29,44,3,steel);
  }
  label(upper?"upperId":"baseId",-16,upper?1:0,32,upper?"02":"01",15,black,700,"center");
});
for(const [name,gain] of [["lowPlot",.8],["normalPlot",1]])part(name,510,870,()=>{
  // Cover the alternate curve even before a player exists.
  box(-4,-70,1028,74,panel);
  for(let i=0;i<7;i++)line(i*170,-70,i*170,4,lineColor);
  for(const y of [-60,-30,0])line(0,y,1020,y,lineColor);
  for(const [points,c] of [[[0,0,6,0,12,9,17,26,24,51,30,60,35,52,40,30,45,12,58,0,60,0],mint],
    [[0,0,6,0,12,9,17,26,22,33,27,30,34,19,44,2,49,0,60,0],orange]]){
    path(points.map((n,i)=>i%2?-Math.round(n*gain):n*17),c,2,false);
  }
});
part("cursor",510,870,()=>line(0,-68,0,6,white,1.5));
part("markerB",510,870,()=>ellipse(0,0,7,7,mint));
part("markerA",510,870,()=>ellipse(0,0,4,4,orange));
label("countdown",1110,304,154,"",74,white,700,"center");
label("phaseName",194,107,161,"发射准备",20,mint,600,"right");
label("timecode",37,140,324,"T−00:06.0",38,white,700);
label("heightA",39,248,155,"0 m",23,white,600);
label("heightB",211,248,151,"0 m",23,white,600);
label("aux",39,405,320,"电量  100%      舱温  21 °C",16,grey);
label("notice",35,688,337,"检查情景设置，点击「启动发射」。",16,white);
label("logLine",35,779,322,"尚未记录",15,white,500);
control("firstTank",28,309,337,45,"一级燃料","progress",{value:"100",settings:{variant:"segments"}},orange);
control("lastTank",28,357,337,45,"二级燃料","progress",{value:"100",settings:{variant:"segments"}},mint);
control("scenario",28,453,337,51,"情景","select",{value:"标准任务",options:["标准任务","低燃料","手动回收","遥测中断"],settings:{required:true}});
control("ratePick",28,511,177,48,"速度","select",{value:"1",options:["0.5","1","2","4"],settings:{required:true,labels:["0.5×","1×","2×","4×"]}});
control("repeat",211,511,154,48,"循环","switch",{value:"false"});
control("restart",247,572,118,52,"复位","button",{settings:{variant:"outline"}},blue);
control("release",28,632,337,47,"开伞","button",{settings:{variant:"outline"}},orange);
control("savePoint",28,837,337,49,"记录当前读数","button",{settings:{variant:"outline"}},mint);
control("scrub",412,104,1134,42,"时间轴","range",{min:0,max:60,value:"0",step:.1,settings:{unit:" 秒"}});
control("launch",28,572,212,52,"启动发射","button",{command:"script",parameters:{lift:218},script:await source("polar"),
  aliases:aliases("scrub","restart","ratePick","repeat","scenario","release","savePoint","logLine","tower","core","pod","plume","jet","feet",
    "chute","smoke","countdown","firstTank","lastTank","timecode","phaseName","heightA","heightB","aux","cursor","markerA","markerB",
    "notice","station","normalPlot","lowPlot")},orange);
const trials=[{op:"previewScript",id:"launch",checksOnly:true,steps:[
  {event:"press",expect:{objects:{phaseName:{text:"发射准备"}}}},
  {time:6,expect:{objects:{phaseName:{text:"点火升空"}}}},
  {time:17,expect:{objects:{phaseName:{text:"两级分离"}}}},
  {time:24,expect:{objects:{heightA:{text:"9540 m"},heightB:{text:"15300 m"}}}},
  {time:30,expect:{objects:{heightB:{text:"18000 m"}}}},
  {time:43,expect:{objects:{chute:{visible:true}}}},
  {time:49,expect:{objects:{phaseName:{text:"一级着陆"},core:{x:618,y:582}}}},
  {time:58,expect:{objects:{pod:{x:1342,y:590},chute:{visible:false}}}},
  {time:60,expect:{objects:{phaseName:{text:"任务完成"},firstTank:{value:16}}}},
  {event:"reset"},{event:"scenario",value:"手动回收"},
  {time:37,expect:{objects:{release:{disabled:true}}}},
  {time:38,expect:{objects:{release:{disabled:false}}}},
  {event:"release",time:38,expect:{state:{deployed:38}}},
  {time:40,expect:{objects:{release:{disabled:true},chute:{visible:true}}}},
  {event:"savePoint",time:42,expect:{plannedWrites:1}},
  {event:"scenario",value:"遥测中断",time:22,expect:{objects:{heightA:{text:"—"}}}},
  {time:27,expect:{objects:{heightA:{text:"9000 m"}}}},
  {event:"scenario",value:"低燃料",time:30,expect:{objects:{heightB:{text:"14400 m"}}}},
  {time:60,expect:{objects:{firstTank:{value:2}}}}
]}];
ops.push({op:"inspectAttachments",id:"launch"},{op:"inspectApp",id:"launch",limit:0},...trials);
for(const [name,args] of Object.entries({ops,trials,frames:{owner:"launch",times:[0,11,21,30,40,49,55,60],columns:2,maxEdge:1900,
  world:{x:394,y:86,width:1170,height:653},events:[{event:"scenario",value:"手动回收"},{event:"release",time:38}]}}))
  await writeFile(new URL(name+".json",out),JSON.stringify(args));
console.log("WebMCP arguments",ops.length,"operations");
