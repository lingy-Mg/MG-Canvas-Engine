import {readFile} from "node:fs/promises";
import {sceneBuilder} from "../../skills/mg-canvas-diagrams/examples/native-scene.mjs";

const source=async file=>(await readFile(new URL(file+".mgs",import.meta.url),"utf8")).replaceAll("\r\n","\n").trim();
const night="#101C2D",navy="#172A41",border="#344D66",ink="#152538",steel="#536783";
const apricot="#FFA061",mint="#7EE0CE",fog="#A5BED1",white="#F1F6F8";
const blend=(from,to,k)=>"#"+[1,3,5].map(i=>{
  const value=color=>parseInt(color.slice(i,i+2),16);
  return Math.round(value(from)*(1-k)+value(to)*k).toString(16).padStart(2,"0");
}).join("");

// Coordinates of the altitude chart and the functions in 晨星遥测 share one data set.
// All heights and fuel values describe a fictional, 60-second animation.
export const altitudeA=[0,0,6,0,12,2700,17,7800,22,9900,27,9000,34,5700,44,600,49,0,60,0];
export const altitudeB=[0,0,6,0,12,2700,17,7800,24,15300,30,18000,35,15600,40,9000,45,3600,58,0,60,0];
const telemetry=[
  "fn altitudeA(t) = keys(t,"+altitudeA.join(",")+")",
  "fn altitudeB(t) = keys(t,"+altitudeB.join(",")+")",
  "fn tankA(t,low) = keys(t,0,100,6,100,17,46,33,46,42,24,48,16)-pick(low,14,0)",
  "fn tankB(t) = keys(t,0,100,18,100,30,34,35,34,40,26)"
].join("\n");

function horizon({path,line,ellipse,box}){
  let seed=913;
  const rand=()=>((seed=seed*48271%2147483647)/2147483647);
  // Paint horizontal bands with slight overlap to avoid canvas seams at fractional zoom.
  for(let i=0;i<76;i++){
    const u=i/75;
    const shade=u<.4?blend("#2B4778","#AA91B2",u/.4):
      u<.74?blend("#AA91B2","#FDA184",(u-.4)/.34):blend("#FDA184","#FFD490",(u-.74)/.26);
    box(398,94+6*i,1086,7,shade);
  }
  for(let i=0;i<44;i++){
    const x=416+rand()*1054,y=107+rand()*149;
    line(x-1,y,x+1,y,white,1+rand());
    if(i%7===0){line(x,y-4,x,y+4,white);line(x-4,y,x+4,y,white);}
  }
  for(let i=0;i<14;i++)ellipse(705,326,118-i*3,118-i*3,blend("#DD97A0","#FFBD8D",i/14));
  ellipse(705,326,73,73,"#FFF2BE");
  for(let i=0;i<17;i++){
    const x=401+rand()*800,y=251+rand()*180,w=36+rand()*232;
    path([x,y,x+.34*w,y-3,x+.59*w,y-4,x+.82*w,y-1,x+w,y,x+.82*w,y+1,x+.25*w,y+2],i%3?"#FDB597":"#FFE1B2");
  }
  for(let i=0;i<3;i++){
    const points=[398,557];
    for(let j=0;j<=54;j++){
      const x=398+1086*j/54;
      const y=411+i*51+52*Math.sin(j*.24-.9*i)+20*Math.cos(j*.66-i)+20*rand();
      points.push(x,Math.min(549,y));
    }
    path([...points,1484,557],["#AE7891","#745E80","#4C4E71"][i]);
  }
  for(let i=0;i<21;i++){
    const x=400+i*49+rand()*18,y=503+rand()*33;
    box(x,y,15+rand()*46,554-y,"#3E4260");
    if(i%3===0){line(x+5,y-24,x+5,y,"#3E4260",2);ellipse(x+5,y-24,1.5,1.5,apricot);}
  }
  for(let i=0;i<30;i++){
    box(398,549+i*6,1086,7,blend("#756585","#1E3755",i/29));
    const w=(174+90*rand())*(1-i/40),x=694+rand()*63-30;
    box(x-w/2,549+i*4,w,1+rand()*3,blend("#FFCE87","#835777",i/30));
  }
  for(let i=0;i<80;i++){
    const x=400+rand()*1000,y=553+rand()*121;
    line(x,y,x+4+rand()*66,y,i%4?"#8183AC":"#EEB7A0",1.3);
  }
  // A flock of birds between the sun and the launch tower.
  for(const [x,y] of [[515,294],[556,280],[585,309],[542,316],[618,292]])
    path([x-9,y-5,x-4,y-4,x,y,x+3,y-4,x+9,y-6],ink,1.8,false);
}

function launchPad({path,line,ellipse,box,label}){
  for(const [x,number,name,accent] of [[582,"01","一级着陆区",apricot],[942,"00","中央发射台",white],[1302,"02","返回舱接收船",mint]]){
    path([x-130,632,x+134,632,x+100,665,x-99,665],night);
    box(x-109,652,212,5,steel);box(x-133,623,268,12,ink);box(x-130,624,260,3,accent);box(x-60,618,120,6,steel);
    for(const sign of [-1,1]){
      for(let i=0;i<4;i++)box(x+sign*(32+i*17),638,8,4,white);
      const light=x+sign*115;
      line(light,623,light,598,ink,5);ellipse(light,596,4,4,accent);
    }
    label("dock"+x,x-163,682,326,number+"   /   "+name,17,white,600,"center");
  }
  // Small receiver on the recovery ship.
  box(1380,585,29,39,white);box(1375,580,39,8,navy);
  box(1383,594,22,6,steel);
  line(1395,580,1395,548,ink,4);
  path([1371,537,1408,557,1398,561,1380,559,1373,550],white);
  line(1388,548,1396,533,white,2);ellipse(1396,533,3,3,white);
}

function controls({part,box,line,label,ellipse,path}){
  part("station",0,0,()=>{
    box(0,0,1500,912,night);
    box(16,94,366,802,navy);box(398,746,1086,150,navy);
    ellipse(55,46,26,26,apricot);ellipse(55,46,23,23,night);
    path([30,62,65,17,58,42,79,30,43,73,51,50],apricot);
    label("boardName",98,18,166,"晨星  09",34,white,700);
    label("subtitle",281,31,208,"海湾发射与分段回收",19,fog);
    label("callSign",1103,33,366,"DAWN   /   09     •     模拟任务",17,apricot,600,"right");
    label("clockLabel",41,107,143,"任务时间",17,fog);
    for(const [x,key,text,c] of [[41,"A","一级高度",apricot],[215,"B","二级高度",mint]]){
      ellipse(x+5,226,5,5,c);label("label"+key,x+20,212,116,text,16,fog);
    }
    label("logTitle",40,737,293,"最近读数    /    燃料余量",16,fog);
    for(const y of [207,293,440,720])box(40,y,318,1,border);
    label("plotLabel",416,759,36,"高度",15,fog);
    label("top",417,796,67,"18 km",15,fog);
    label("bottom",418,856,68,"0 km",15,fog);
    for(let i=0;i<=6;i++)label("tick"+i,464+160*i,762,50,10*i+" s",14,fog,500,"center");
    const parts={path,line,label,ellipse,box};
    horizon(parts);launchPad(parts);
  });
}

function craft({part,path,line,ellipse,box,label}){
  // Pivot at the foot so the whole tower retracts out of the first stage's return track.
  part("arm",835,623,()=>{
    box(-24,-284,52,284,"#29364D");
    for(let i=0;i<8;i++){
      const y=-284+i*35;
      line(-20,y,22,y+35,"#7A8EA8",3);line(22,y,-20,y+35,"#4C6C89",3);
      box(-28,y,60,7,night);box(-7,y+1,18,4,apricot);
    }
    box(-27,-284,6,284,steel);box(22,-284,6,284,steel);
    box(-24,-314,45,24,"#CDD3D7");box(-19,-308,35,8,night);box(-35,-290,73,8,ink);
    line(0,-316,0,-353,night,3);ellipse(0,-354,4,4,"#FFBD5F");
    for(const y of [-232,-101]){
      line(7,y+38,71,y+5,steel,6);
      box(3,y,81,10,navy);box(76,y-3,11,16,apricot);
      line(8,y+3,73,y+3,white,2);
    }
  });
  for(const [name,y] of [["plume",603],["jet",467]])part(name,942,y,()=>{
    path([-3,-3,3,-3,4,2,1,13,0,15,-3,6],"#F87538");
    path([-2,-3,2,-3,2,4,0,11,-2,4],"#FFDB70");line(0,-3,0,7,white,1.6);
  });
  part("feet",942,590,()=>{
    for(const side of [-1,1]){
      line(side*3,-6,side*11,7,ink,1.7);
      line(side*7,7,side*13,7,"#FFDB59",2);
    }
  });
  part("mist",942,608,()=>{
    for(let i=0;i<18;i++)ellipse((i%9-4)*2,-i%5,2+i%4,2+i%3,i%3?"#BBBAC9":"#E4DCE0");
  });
  part("chute",942,422,()=>{
    for(const x of [-13,-7,0,7,13])line(0,9,x,-4,"#FBF4D8",.55);
    path([-14,-3,-12,-7,-8,-10,-4,-12,4,-12,8,-10,12,-7,14,-3,10,-4,7,-3,4,-4,0,-3,-4,-4,-7,-3,-10,-4],"#FA4C36");
    for(const sign of [-1,1])path([sign*2,-4,sign,-12,sign*5,-11,sign*7,-8,sign*8,-3,sign*5,-4],"#FFEEBA");
  });
  for(const [id,y,top,end,tone] of [["stage",550,-68,68,apricot],["pod",424,-39,58,mint]])part(id,942,y,()=>{
    const upper=id==="pod";
    path([-14,end-19,14,end-19,20,end,-20,end],ink);
    box(-17,end-6,34,3,steel);
    if(upper){
      path([-22,top,0,-88,22,top],white);path([2,-84,22,top,10,top],"#ABC4D7");
      path([-8,-70,0,-88,8,-70],"#F58021");
    }else for(const s of [-1,1]){
      path([s*15,-4,s*38,35,s*38,63,s*15,50],apricot);
      path([s*21,19,s*34,38,s*34,48,s*21,40],"#FFD797");
    }
    box(-22,top,44,end-14-top,"#DFECF4");box(-18,top,5,end-14-top,white);
    box(10,top,12,end-14-top,"#A1B6CC");box(19,top,3,end-14-top,steel);
    box(-22,top,44,6,tone);box(-22,end-25,44,11,navy);
    box(-22,end-22,44,3,tone);box(-22,top+11,44,2,steel);
    if(upper){
      ellipse(0,-11,11,11,"#869DAC");ellipse(0,-11,9,9,ink);ellipse(-3,-15,3,2,mint);
    }else{
      path([-13,-8,5,-48,3,-27,14,-39,-3,-5,0,-22],"#F8843B");
      box(-22,31,44,3,steel);
    }
    label(id+"Number",-16,upper?5:0,32,upper?"02":"01",15,ink,700,"center");
  });
}

function chart({part,path,box,line,ellipse}){
  for(const [name,gain] of [["reduced",.8],["standard",1]])part(name,489,872,()=>{
    box(-3,-80,969,85,navy);
    for(let i=0;i<=6;i++)box(i*160,-78,1,81,border);
    for(const y of [-75,-50,-25,0])box(0,y,960,1,border);
    for(const [altitude,c] of [[altitudeB,mint],[altitudeA,apricot]])
      path(altitude.map((n,i)=>i%2?-n*gain/240:n*16),c,2.5,false);
  });
  part("cursor",489,872,()=>line(0,-81,0,6,white,1.5));
  part("markerB",489,872,()=>ellipse(0,0,7,7,mint));
  part("markerA",489,872,()=>ellipse(0,0,4,4,apricot));
}

// Shared native scenery, independent of either demo's script engine.
export function buildDawnScenery(scene){
  controls(scene);craft(scene);chart(scene);
}

export async function dawn(){
  const scene=sceneBuilder(),{operations,label,control,aliases}=scene;
  operations.push({op:"setModule",name:"晨星遥测",source:telemetry},
    {op:"setModule",name:"回收提示",source:await source("messages")});
  buildDawnScenery(scene);
  label("countdown",1062,305,167,"",75,white,700,"center");
  label("phaseLabel",196,103,161,"发射准备",20,mint,600,"right");
  label("clockFace",38,146,320,"T−00:06.0",34,white,700);
  label("heightA",41,250,152,"0 m",23,white,600);
  label("heightB",215,250,147,"0 m",23,white,600);
  label("summary",41,405,314,"电量  100%      舱温  21 °C",16,fog);
  label("prompt",36,684,332,"选择情景后点击「启动发射」。",16,white);
  label("log",39,776,323,"尚未记录",15,white);
  control("firstTank",28,299,340,41,"一级燃料","progress",{value:"100",settings:{variant:"segments"}},apricot);
  control("lastTank",28,352,340,41,"二级燃料","progress",{value:"100",settings:{variant:"segments"}},mint);
  control("scenario",28,448,340,46,"情景","select",{value:"标准任务",options:["标准任务","低燃料","手动回收","信号中断"],settings:{required:true}});
  control("speed",28,506,178,48,"速度","select",{value:"1",options:["0.5","1","2","4"],settings:{labels:["0.5×","1×","2×","4×"],required:true}});
  control("repeat",218,506,150,48,"循环","switch",{value:"false"});
  control("restart",252,567,116,48,"复位","button",{settings:{variant:"outline"}},fog);
  control("deploy",28,627,340,45,"开伞","button",{settings:{variant:"outline"}},apricot);
  control("record",28,823,340,52,"记录读数","button",{settings:{variant:"outline"}},mint);
  control("scrub",511,25,530,45,"时间轴","range",{min:0,max:60,value:"0",step:.1,settings:{unit:" 秒"}});
  control("launch",28,567,212,48,"启动发射","button",{command:"script",parameters:{lift:188},
    aliases:aliases("scrub","restart","speed","repeat","scenario","deploy","record","log","arm","stage","pod","plume","jet","feet",
      "chute","mist","countdown","firstTank","lastTank","clockFace","phaseLabel","heightA","heightB","summary","cursor","markerA",
      "markerB","prompt","station","standard","reduced"),script:await source("mission")},apricot);
  const trials=[{op:"previewScript",id:"launch",checksOnly:true,steps:[
    {event:"press",expect:{objects:{phaseLabel:{text:"发射准备"}}}},
    {time:5,expect:{objects:{countdown:{visible:true,text:"1"}}}},
    {time:6,expect:{objects:{phaseLabel:{text:"点火升空"}}}},
    {time:17,expect:{objects:{phaseLabel:{text:"两级分离"}}}},
    {time:24,expect:{objects:{heightA:{text:"9540 m"},heightB:{text:"15300 m"}}}},
    {time:30,expect:{objects:{heightB:{text:"18000 m"}}}},
    {time:43,expect:{objects:{chute:{visible:true}}}},
    {time:49,expect:{objects:{phaseLabel:{text:"一级着陆"},stage:{x:582,y:546}}}},
    {time:58,expect:{objects:{pod:{x:1302,y:560},chute:{visible:false}}}},
    {time:60,expect:{objects:{phaseLabel:{text:"任务完成"},firstTank:{value:16}}}},
    {event:"reset"},{event:"scenario",value:"手动回收"},
    {time:37,expect:{objects:{deploy:{disabled:true}}}},
    {time:38,expect:{objects:{deploy:{disabled:false}}}},
    {event:"deploy",time:38,expect:{state:{opened:38}}},
    {time:40,expect:{objects:{deploy:{disabled:true},chute:{visible:true}}}},
    {event:"record",time:42,expect:{plannedWrites:1}},
    {event:"scenario",value:"信号中断",time:22,expect:{objects:{heightA:{text:"—"}}}},
    {time:27,expect:{objects:{heightA:{text:"9000 m"}}}},
    {event:"scenario",value:"低燃料",time:30,expect:{objects:{heightB:{text:"14400 m"}}}},
    {time:60,expect:{objects:{firstTank:{value:2}}}}
  ]}];
  return {operations,trials};
}
