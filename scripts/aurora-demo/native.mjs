// Build plain MG operations. All motion, state and branching live in the button's editable script.
import {mkdir,writeFile,readFile} from "node:fs/promises";
const output=new URL("../../dist/qa/native-launch/",import.meta.url);
const modular=process.argv.includes("--modules");
const program=async name=>(await readFile(new URL(name+".mgs",import.meta.url),"utf8")).replaceAll("\r\n","\n").trim();
await mkdir(output,{recursive:true});
const ops=[],groups=[],aliases={};
let serial=0,seed=856,parts,origin;
const rnd=()=>((seed=seed*16807%2147483647)/2147483647);
const tint=(a,b,u)=>"#"+[1,3,5].map(i=>Math.round(parseInt(a.slice(i,i+2),16)*(1-u)+parseInt(b.slice(i,i+2),16)*u).toString(16).padStart(2,"0")).join("");
function add(value){
  ops.push({op:"create",value});
  parts?.push(value.id);
  return value.id;
}
function group(name,x,y,fn,alias=true){
  parts=[];origin={x,y};
  fn();
  if(alias)aliases[name]={id:parts[0]};
  groups.push({op:"groupObjects",groupId:"group-"+name,members:parts});
  parts=origin=undefined;
}
function path(points,paint,closed=true,width=.5,stroke=paint){
  const at=origin??{x:points[0],y:points[1]};
  const vertices=[];
  for(let i=0;i<points.length;i+=2){
    const p={x:Math.round(points[i]-at.x),y:Math.round(points[i+1]-at.y)};
    if(vertices.at(-1)?.x!==p.x||vertices.at(-1)?.y!==p.y)vertices.push(p);
  }
  if(closed&&vertices.at(-1)?.x===vertices[0].x&&vertices.at(-1)?.y===vertices[0].y)vertices.pop();
  if(vertices.length<(closed?3:2))return;
  return add({id:"part"+ ++serial,kind:"path",at,vertices,closed,stroke,strokeWidth:width,...(closed?{fill:paint}:{})});
}
const rect=(x,y,w,h,color)=>path([x,y,x+w,y,x+w,y+h,x,y+h],color);
const line=(x,y,a,b,color,width=1)=>path([x,y,a,b],color,false,width);
function ellipse(x,y,a,b,color){
  const points=[];
  for(let i=0;i<36;i++){
    const f=i*Math.PI/18;
    points.push(x+a*Math.cos(f),y+b*Math.sin(f));
  }
  return path(points,color);
}
const white="#F2F6FD",muted="#A7BBCE",cyan="#72D6FF",orange="#FF925A",mint="#69E3BB";
function text(id,x,y,w,label,size=17,color=white,fontWeight=500,align="left"){
  return add({id,kind:"text",at:{x,y},width:w,height:Math.ceil(size*1.5),heightMode:"fixed",text:label,
    fontSize:size,fontWeight,colorMode:"custom",color,align,rotation:0});
}
function control(id,x,y,w,h,label,kind,extra={},color){
  ops.push({op:"control",id,x,y,width:w,height:h,label,config:{version:2,kind,...extra}});
  if(color)ops.push({op:"update",id,fields:{fill:color,stroke:color}});
}
const ref=id=>{aliases[id]={id};};
const stripe="#273949";
group("panel",0,0,()=>{
  rect(0,0,1420,906,"#081421");
  rect(12,78,373,676,"#111F2C");
  rect(400,78,1008,676,"#10202F");
  rect(12,768,1396,124,"#111F2C");
  rect(12,768,5,124,cyan);
  path([23,53,49,15,46,34,34,53],orange);
  path([40,53,54,30,70,53,58,53,54,47,50,53],"#FF7033");
  line(23,56,72,36,white,2);
  for(const y of [205,362,535])rect(35,y,325,1,stripe);
  rect(420,624,966,1,stripe);
},false);
text("heading",83,15,166,"凌霄一号",32,white,700);
text("subtitle",270,26,566,"双级发射与回收   /   任务控制台",20,muted);
text("brand",911,24,463,"LX–01    /    原生交互演示    •    模拟数据",18,mint,600,"right");
text("clockTitle",35,97,110,"任务时钟",17,muted);
text("phase",164,97,193,"准备就绪",17,mint,700,"right");ref("phase");
text("timer",33,137,337,"T−00:06.0",40,white,700);ref("timer");
text("sensors",35,221,321,"飞行遥测     /     高度与垂直速度",16,muted);
for(const [i,color] of [[0,cyan],[1,orange]]){
  const y=261+i*46,id=i?"upperData":"baseData";
  text("caption"+i,35,y,50,i?"二级":"一级",19,color,700);
  text(id,102,y,251,"0 m   ·   0 m/s",18,white,600,"right");ref(id);
}
text("fuelTitle",35,373,318,"分段燃料",17,muted);
control("fuelA",21,411,344,47,"一级余量","progress",{value:"100",settings:{variant:"segments"}},"#43B7F4");
control("fuelB",21,472,344,47,"二级余量","progress",{value:"100",settings:{variant:"segments"}},"#FF803F");
ref("fuelA");ref("fuelB");
control("scenario",21,550,344,54,"任务","select",{options:["标准任务","低燃料返航","遥测中断","手动开伞"],value:"标准任务",settings:{required:true}});
ref("scenario");
control("speed",21,617,177,52,"倍速","select",{options:["0.5","1","2","4"],value:"1",settings:{required:true,labels:["0.5×","1×","2×","4×"]}});
control("loop",212,617,153,52,"循环","switch",{value:"false"});
control("reset",246,687,119,53,"复位","button",{settings:{variant:"outline"}},"#61BCE9");
control("seek",409,683,981,56,"时间轴","range",{min:0,max:48,step:.1,value:"0",settings:{unit:" 秒"}});
for(const id of ["speed","loop","seek","reset"])ref(id);
text("eventMark",427,642,96,"任务日志",17,orange,700);
text("note",545,640,829,"点「启动发射」，或拖动时间轴查看任意时刻。",18,white,500);ref("note");
text("markerLabel",36,791,122,"现场标记",18,cyan,700);
text("marker",171,790,626,"可在任意时刻记录两级剩余燃料",18,white);ref("marker");
text("archiveLabel",36,841,122,"已存记录",18,mint,700);
text("archive",171,840,626,"尚未写入画板",18,muted);ref("archive");
for(const [id,label,x,w,color] of [["deploy","手动开伞",814,179,"#FF8747"],["mark","标记此刻",1009,172,"#79D7FF"],["logbook","写入画板",1197,190,"#6CE2B9"]]){
  control(id,x,791,w,70,label,"button",id==="mark"?{}:{settings:{variant:"outline"}},color);ref(id);
}
// All artwork consists of editable vector paths and text. No raster layers or file attachments.
group("horizon",400,78,()=>{
  for(const [top,bottom,a,b] of [[78,312,"#102441","#457495"],[312,454,"#457495","#F9BB87"],[454,530,"#ECA57B","#3B627E"]]){
    for(let y=top;y<bottom;y+=3)rect(400,y,1008,Math.min(4,bottom-y),tint(a,b,(y-top)/(bottom-top)));
  }
  for(let i=0;i<44;i++){
    const x=405+rnd()*990,y=85+rnd()*205;
    line(x,y,x+1.2,y,"#9EC5DB",.9+rnd());
  }
  for(const [r,c] of [[56,"#FBB579"],[43,"#FFC580"],[33,"#FFE899"],[29,"#FFF7CF"]])ellipse(1264,416,r,r,c);
  for(const [y,h,c] of [[467,82,"#957885"],[485,71,"#565C75"],[507,66,"#314563"]]){
    const peaks=[400,y+12];
    for(let x=400;x<=1408;x+=12)peaks.push(x,y-h*(.33+.21*Math.sin(x/58)+.14*Math.sin(x/24)+rnd()*.23));
    path([...peaks,1408,y+12],c);
  }
  rect(400,476,1008,61,"#45647C");
  for(let i=0;i<88;i++){
    const x=i<39?1179+rnd()*128:402+rnd()*934;
    const y=479+rnd()*52;
    line(x,y,x+rnd()*64+1,y,i<39?"#F4B080":"#7390A0",.5+rnd()*2);
  }
  rect(400,530,1008,93,"#182A40");
  for(let x=404;x<1376;x+=37){
    const y=510-rnd()*30;
    rect(x,y,26,534-y,"#253850");rect(x+4,y+4,13,3,"#FDA471");
  }
  for(const y of [537,542,553,570,594,617])rect(400,y,1008,1,"#354459");
  for(let x=423;x<1400;x+=77){
    const top=905+(x-905)*.36;
    path([top,531,top+1,531,x+1,621,x,621],"#384356");
  }
},false);
group("pads",900,539,()=>{
  for(const x of [632,918,1195]){
    ellipse(x,563,134,21,"#0C1724");
    rect(x-114,545,228,17,"#0A1422");
    ellipse(x,544,114,16,"#778691");
    ellipse(x,544,111,14,"#334857");
    ellipse(x,545,91,11,"#D4DEE1");
    ellipse(x,545,86,9,"#233542");
    for(let k=0;k<12;k++){
      const angle=k*Math.PI/11;
      rect(x+112*Math.cos(angle)-4,545+16*Math.sin(angle),8,3,x===918?orange:mint);
    }
  }
},false);
for(const [i,x] of [632,918,1195].entries())
  text("pad"+i,x-113,582,226,["A   /   一级回收","S   /   发射平台","B   /   二级回收"][i],15,white,600,"center");
group("tower",804,543,()=>{
  const x=798;
  rect(x,301,54,242,"#162639");rect(x+10,281,31,264,"#344963");
  line(x+7,252,x+7,312,"#253751",3);
  ellipse(x+7,250,3,3,"#FF6252");
  for(let i=0;i<7;i++){
    const y=297+35*i;
    line(x+2,y,x+51,y+35,"#80919F",2);
    line(x+51,y,x+2,y+35,"#5B6F86",3);
    rect(x-8,y,76,6,"#122330");rect(x+5,y+3,12,2,"#FFC080");
    line(x-7,y-6,x+67,y-6,"#283949",2);
  }
  for(const pos of [x+1,x+27,x+51])rect(pos,299,3,240,"#243548");
},false);
group("arms",850,357,()=>{
  for(const y of [357,421,497]){
    path([850,y,905,y,905,y+6,850,y+21],"#1B2A3C");
    rect(850,y,55,4,"#CF8C3A");
    for(let i=0;i<5;i++)line(853+i*10,y+4,858+i*10,y,"#253546",3);
  }
});
text("view",427,102,560,"01    /    发射台全景",17,white,700);ref("view");
text("temperature",1024,104,347,"外壳 21 °C      供电 100%",16,white,500,"right");ref("temperature");
text("counter",533,195,154,"",64,white,700,"center");ref("counter");
// Exhaust, landing struts and folded canopy are tucked inside their original stages at rest.
for(const [name,y] of [["fireA",508],["fireB",393]]){
  group(name,918,y,()=>{
    for(const [w,h,c] of [[3.7,11,"#FF6225"],[2.65,8,"#FFBA40"],[1.6,6,"#FFF6C5"]])
      path([918-w,y,918+w,y,918+w*.6,y+h*.64,918,y+h,918-w*.6,y+h*.64],c);
  });
}
group("legs",918,513,()=>{
  for(const side of [-1,1]){
    const x=918+side*6;
    line(918+1.4*side,513,x,519,"#CDD7E4",.7);
    line(918+1.4*side,516,x,519,"#273445",.5);
    rect(x-1,518.8,2,.5,"#1E3145");
  }
});
group("chute",918,354,()=>{
  for(let i=-4;i<=4;i++)line(918,354,918+1.82*i,347,"#FAF2E2",.25);
  for(let j=-4;j<4;j++){
    const y=k=>347-3.8*Math.sqrt(1-(k/4)**2);
    path([918+1.82*j,347,918+1.82*j,y(j)-.15,918+1.82*(j+1),y(j+1)-.15,918+1.82*(j+1),347],j%2===0?"#FF5724":"#FFF2DF");
  }
});
function shell(y,h,upper){
  const top=y-h,x=918;
  for(const d of [-1,1]){
    path([x+d*13,y-49,x+d*31,y-14,x+d*31,y-5,x+d*10,y-12],"#152338");
    path([x+d*14,y-45,x+d*27,y-17,x+d*14,y-16],"#A9C2D2");
    line(x+d*30,y-14,x+d*30,y-6,"#FC722D",2);
  }
  path([907,y-10,929,y-10,932,y,904,y],"#111D2D");
  const colors=["#49617A","#91A9BE","#CCD8DF","#F4F2EB","#FFF6DB","#D9AD87"];
  for(let i=0;i<colors.length;i++)rect(900+i*6,top,6,h-10,colors[i]);
  rect(900,y-18,36,11,"#192337");rect(900,y-22,36,5,"#FF692B");
  rect(900,top+4,36,3,"#384959");
  for(let x=903;x<936;x+=4)line(x,y-16,x,y-8,"#53677B",1.3);
  if(upper){
    path([900,top,905,top-22,918,top-48,931,top-22,936,top],"#E3EBE5");
    path([900,top,905,top-22,918,top-48,911,top],"#8EA5B8");
    path([918,top-48,928,top-28,908,top-28],"#122037");
    line(907,top-24,929,top-24,orange,3);
    path([909,top+41,921,top+18,919,top+30,914,top+41],"#EA4A16");
    path([917,top+41,923,top+27,928,top+41],"#182E42");
  }else{
    rect(900,top,36,9,"#182D40");
    rect(900,top+8,36,4,"#FF7F2B");
    for(const y of [top+18,top+71])line(900,y,936,y,"#435469",1);
  }
  text(upper?"hullB":"hullA",902,top+46,32,upper?"02":"01",14,"#182837",700,"center");
}
group("booster",918,543,()=>shell(543,119,false));
group("orbiter",918,424,()=>shell(424,88,true));
const script=await program(modular?"console":"launch");
ops.push(...groups);
if(modular){
  // Preserve artwork as a single reusable background without changing the
  // independently animated groups or the controls' event boundaries.
  ops.push({op:"groupObjects",groupId:"stageSet",members:[
    "group-panel","group-horizon","group-pads","group-tower","heading","subtitle","brand","clockTitle","sensors",
    "caption0","caption1","fuelTitle","eventMark","markerLabel","archiveLabel","pad0","pad1","pad2"
  ]});
  aliases.scenery={id:"heading"};
  group("probeCase",0,918,()=>{
    rect(0,918,702,116,"#111F2C");rect(0,918,5,116,mint);
    text("probeLegend",24,934,392,"标准任务    /    余量对照",16,muted);
    text("sample",24,975,399,"T−00:06.0   ·   一级 100%    二级 100%",18,white,600);
  },false);
  ops.push(groups.at(-1));
  control("probeReset",590,944,96,64,"归零","button",{settings:{variant:"outline"}},mint);
  control("probe",439,944,139,64,"推进 {param.step} 秒","button",{command:"script",parameters:{step:5},
    aliases:{sample:{id:"sample"},back:{id:"probeReset"}},script:await program("telemetry")},mint);
  ops.push({op:"instantiateApp",id:"probe",newId:"probeB",x:1157,y:944,parameters:{step:10}});
  aliases.telemetryKit={id:"probe"};
}
control("run",20,687,210,53,"启动发射","button",{command:"script",aliases,script,
  ...(modular?{parameters:{lift:152,lowHeight:.74}}:{})},"#FF7639");
const basic={op:"previewScript",id:"run"};
const smoke={...basic,watch:["phase","marker","deploy"],steps:[
  {event:"scenario",value:"手动开伞"},
  {event:"press",time:0},
  {time:31,expect:{objects:{deploy:{disabled:false}}}},
  {event:"deploy",expect:{state:{opened:31},objects:{deploy:{disabled:true}}}},
  {event:"mark",time:36},
  {event:"logbook",time:37,expect:{state:{saved:true}}},
  {time:48,expect:{objects:{phase:{text:"回收完成"}}}},
  {event:"reset",expect:{state:{opened:-1,saved:false}}},
  {event:"scenario",value:"遥测中断",time:22,expect:{objects:{phase:{text:"信号中断"}}}},
  {time:24,expect:{objects:{phase:{text:"两级分离"}}}}
]};
const probes=modular?["probe","probeB"].map((id,index)=>({op:"previewScript",id,checksOnly:true,steps:[
  {event:"press",expect:{state:{cursor:index?10:5}}},
  {event:"press",expect:{state:{cursor:index?20:10}}},
  {event:"reset",expect:{state:{cursor:0}}}
]})):[];
const prefix=modular?"modular":"flight";
await writeFile(new URL(modular?"modular.json":"native.json",output),JSON.stringify([...ops,basic,...probes]));
await writeFile(new URL(prefix+"-replay.json",output),JSON.stringify([smoke,...probes],null,2));
await writeFile(new URL(prefix+"-checks.json",output),JSON.stringify([{...basic,checksOnly:true,steps:smoke.steps},...probes],null,2));
console.log(ops.length+" operations · "+Object.keys(aliases).length+" references");
