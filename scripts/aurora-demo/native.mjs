// Build plain MG operations. All motion, state and branching live in the button's editable script.
import {mkdir,writeFile} from "node:fs/promises";
const output=new URL("../../dist/qa/native-launch/",import.meta.url);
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
  rect(0,0,1420,766,"#0A121D");
  rect(12,78,373,672,"#111F2C");
  rect(400,78,1008,676,"#10202F");
  path([23,53,49,15,46,34,34,53],orange);
  path([40,53,54,30,70,53,58,53,54,47,50,53],"#FF7033");
  line(23,56,72,36,white,2);
  for(const y of [205,362,535])line(35,y,360,y,stripe,1);
  line(420,624,1386,624,stripe);
},false);
text("heading",83,15,166,"凌霄一号",32,white,700);
text("subtitle",270,26,566,"可回收导弹  /  双级发射与回收模拟",19,muted);
text("brand",960,27,421,"LX–01     •     画板动画     /     模拟数据",16,mint,600,"right");
text("clockTitle",35,97,110,"任务时钟",17,muted);
text("phase",164,97,193,"准备就绪",17,mint,700,"right");ref("phase");
text("timer",33,133,337,"T−00:06.0",40,white,700);ref("timer");
text("sensors",35,221,321,"飞行遥测     /     高度与垂直速度",16,muted);
for(const [i,color] of [[0,cyan],[1,orange]]){
  const y=261+i*46,id=i?"upperData":"baseData";
  text("caption"+i,35,y,50,i?"二级":"一级",19,color,700);
  text(id,102,y,251,"0 m   ·   0 m/s",18,white,600,"right");ref(id);
}
text("fuelTitle",35,376,318,"分段燃料",17,muted);
control("fuelA",21,412,344,51,"一级余量","progress",{value:"100",settings:{variant:"segments"}},"#43B7F4");
control("fuelB",21,470,344,51,"二级余量","progress",{value:"100",settings:{variant:"segments"}},"#FF803F");
ref("fuelA");ref("fuelB");
control("scenario",21,551,344,55,"情景","select",{options:["标准任务","低燃料返航","遥测中断"],value:"标准任务",settings:{required:true}});
ref("scenario");
control("speed",21,617,188,52,"倍速","select",{options:["0.5","1","2","4"],value:"1",settings:{required:true,labels:["0.5×","1×","2×","4×"]}});
control("loop",212,617,153,52,"循环","switch",{value:"false"});
control("reset",241,687,125,53,"复位","button",{settings:{variant:"outline"}},"#61BCE9");
control("seek",409,683,981,56,"时间轴","range",{min:0,max:48,step:.1,value:"0",settings:{unit:" 秒"}});
for(const id of ["speed","loop","seek","reset"])ref(id);
text("eventMark",427,642,96,"任务日志",17,orange,700);
text("note",545,640,829,"点击「启动发射」开始。播放中可拖时间轴，按 Esc 复位。",18,white,500);ref("note");
// All artwork consists of editable vector paths and text. No raster layers or file attachments.
group("horizon",400,78,()=>{
  for(const [top,bottom,a,b] of [[78,312,"#102441","#457495"],[312,454,"#457495","#F9BB87"],[454,530,"#ECA57B","#3B627E"]]){
    for(let y=top;y<bottom;y+=6)rect(400,y,1008,Math.min(7,bottom-y),tint(a,b,(y-top)/(bottom-top)));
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
  for(const y of [537,542,553,570,594,617])line(400,y,1408,y,"#354459",1);
  for(let x=423;x<1400;x+=77)line(905+(x-905)*.36,531,x,621,"#384356");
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
const script=`timeline(48, seek=seek, reset=reset, rate=speed, loop=loop)
// 时间与情景。进度、燃料和镜头共享当前秒数。
let t = event.time
let low = scenario.value == "低燃料返航"
let lost = scenario.value == "遥测中断" && t >= 21 && t < 24
let rise = ease(6, 16, t)
let backA = ease(19, 40, t)
let backB = ease(25, 47, t)
let xA = -286 * ease(15, 25, t)
let xB = 277 * ease(15, 27, t)
let high = pick(low, 120, 152)
let yA = high * (backA - rise)
let yB = high * (backB - rise) - 30 * ease(15, 24, t) + 149 * backB
let tiltA = -12 * sin(3.14159 * ease(15, 33, t))
let tiltB = 10 * sin(3.14159 * ease(15, 32, t))
// 每组用一个成员作为轴心，位移均相对设计稿。
frame.group(arms, -55 * ease(1, 3, t), 0)
frame.group(booster, xA, yA, 1, tiltA)
frame.group(orbiter, xB, yB, 1, tiltB)
let pulse = 7.2 + 0.9 * sin(t * 41) + 0.5 * sin(t * 71)
let burn = ease(5.4, 6, t) * (0.12 + 0.88 * ease(6, 12, t)) * (1 - ease(14.5, 15, t))
let brake = ease(31, 33, t) * (1 - ease(33, 40, t))
let next = ease(17, 17.8, t) * (1 - ease(23, 25, t))
// 尾焰、支腿和伞随各自的弹体移动。只需给出局部偏移和展开比例。
frame.follow(fireA, booster, 0, 34, pulse * (burn + brake * 0.58))
frame.follow(fireB, orbiter, 0, 30, pulse * next)
frame.follow(legs, booster, 0, -19, 8 * ease(33, 36, t))
frame.follow(chute, orbiter, 0, -22, 9 * ease(32, 34, t) * (1 - ease(47, 48, t)))
// 飞行仪表使用展演数据。每次拖动都从头计算当前帧。
let gain = pick(low, 0.74, 1)
let a = gain * keys(t, 0,0, 6,0, 9,270, 15,4840, 20,7400, 28,3310, 35,292, 38,24, 40,0)
let b = gain * keys(t, 0,0, 6,0, 9,270, 15,4840, 19,10800, 25,16200, 30,8650, 33,2570, 35,490, 37,219, 44,18, 47,0)
let va = gain * keys(t, 0,0, 6,0, 9,240, 15,1080, 20,0, 28,-606, 35,-133, 38,-30, 40,0)
let vb = gain * keys(t, 0,0, 6,0, 9,240, 15,1080, 19,1570, 25,0, 30,-1920, 33,-1590, 35,-332, 37,-44, 44,-12, 47,0)
let fuel1 = keys(t, 0,100, 5.4,100, 15,36, 20,36, 22,30, 33,30, 40,12)
let fuel2 = keys(t, 0,100, 17,100, 24.5,19, 26,19, 27,15)
frame.value(fuelA, fuel1 - pick(low, 17 - 7 * ease(33, 40, t), 0))
frame.value(fuelB, fuel2)
frame.text(timer, concat("T",clock(t-6)))
frame.visible(counter, t >= 3 && t < 6)
frame.text(counter, pick(t < 4, "3", pick(t < 5, "2", "1")))
frame.text(baseData, pick(lost, "信号中断", concat(round(a), " m   ·   ",round(va)," m/s")))
frame.text(upperData, pick(lost, "信号中断", concat(round(b), " m   ·   ",round(vb)," m/s")))
let temp = keys(t, 0,21, 6,21, 15,85, 24,211, 31,391, 47,38)
frame.text(temperature, pick(lost,"等待遥测恢复",concat("外壳 ",round(temp)," °C      供电 ",round(100-13*t/48),"%")))
frame.text(view, pick(t<6,"01    /    发射台全景",pick(t<15,"02    /    上升",pick(t<25,"03    /    分离追踪","04    /    双区回收"))))
if t < 3 {
 frame.text(phase,"系统自检")
 frame.text(note,pick(low,"一级余量偏低，启用低空演示","遥测链路在线，检查两级连接并收回支撑臂。"))
} else if t < 6 {
 frame.text(phase,"倒计时")
 frame.text(note,"支撑臂已撤离，等待点火。")
} else if t < 15 {
 frame.text(phase,"点火升空")
 frame.text(note,"组合体离开发射平台，一级燃料持续消耗。")
} else if t < 25 {
 frame.text(phase,pick(lost,"信号中断","两级分离"))
 frame.text(note,pick(lost,"视频追踪正常，等待遥测恢复。","一级滑向左侧回收区，二级继续爬升。"))
} else if t < 33 {
 frame.text(phase,"返航下降")
 frame.text(note,"二级到达最高点，向右侧回收区下降。")
} else if t < 40 {
 frame.text(phase,"双区回收")
 frame.text(note,pick(low,"一级燃料偏低，正在减速。二级降落伞已打开。","一级展开支腿，二级在降落伞下减速。"))
} else if t < 47 {
 frame.text(phase,"一级已着陆")
 frame.text(note,"一级着陆，二级接近右侧回收平台。")
} else {
 frame.text(phase,"回收完成")
 frame.text(note,concat("两级均已回收。最高高度 ",fixed(16.2*gain,2)," km    ·    飞行时间 41 秒"))
}`;
ops.push(...groups);
control("run",20,687,217,53,"启动发射","button",{command:"script",aliases,script},"#FF7639");
ops.push({op:"previewScript",id:"run"});
await writeFile(new URL("native.json",output),JSON.stringify(ops));
console.log(ops.length+" operations · "+Object.keys(aliases).length+" references");
