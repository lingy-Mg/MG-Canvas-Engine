// Generate tool arguments only. The workbench creates the actual document, starting from an empty board.
import {mkdir,writeFile,readFile} from "node:fs/promises";
const dir=new URL("../../dist/qa/launch-lab/",import.meta.url);
await mkdir(dir,{recursive:true});
const source=async name=>(await readFile(new URL(name+".mgs",import.meta.url),"utf8")).replaceAll("\r\n","\n").trim();
const data=[{op:"setModule",name:"逐星读数",source:await source("coast-library")}];
const aliases={},glass="#101D31",ink="#091321",snow="#F2F8FF",muted="#9BB3CE",ice="#8DD5FF",mint="#60F4CF",red="#FF783D";
let seq=0,seed=772;
const random=()=>((seed=seed*48271%2147483647)/2147483647);
const bind=(alias,id=alias)=>{aliases[alias]={id};};
let current;
function layer(name,px,py,make){
  current={ids:[],x:px,y:py};
  make();
  bind(name,current.ids[0]);data.push({op:"groupObjects",groupId:"lay-"+name,members:current.ids});
  current=undefined;
}
function put(value){current?.ids.push(value.id);data.push({op:"create",value});}
function poly(p,c,strokeWidth=.5,closed=true){
  const at=current?{x:current.x,y:current.y}:{x:Math.round(p[0]),y:Math.round(p[1])},vertices=[];
  for(let j=0;j<p.length;j+=2){
    const x=Math.round(p[j])-at.x,y=Math.round(p[j+1])-at.y;
    if(vertices.at(-1)?.x!==x||vertices.at(-1)?.y!==y)vertices.push({x,y});
  }
  if(closed&&vertices.at(-1)?.x===vertices[0].x&&vertices.at(-1)?.y===vertices[0].y)vertices.pop();
  if(vertices.length<(closed?3:2))return;
  put({kind:"path",id:"p"+(++seq),at,closed,vertices,stroke:c,strokeWidth,...(closed?{fill:c}:{})});
}
const rect=(x,y,w,h,c)=>poly([x,y,x+w,y,x+w,y+h,x,y+h],c);
const line=(x,y,a,b,c,t=1)=>poly([x,y,a,b],c,t,false);
function oval(x,y,w,h,c){
  const p=[];
  for(let i=0;i<44;i++){const a=i*Math.PI/22;p.push(x+w*Math.cos(a),y+h*Math.sin(a));}
  poly(p,c);
}
function label(id,x,y,width,text,fontSize=17,color=snow,fontWeight=500,align="left"){
  put({id,kind:"text",text,at:{x,y},width,height:Math.ceil(fontSize*1.55),heightMode:"fixed",rotation:0,
    colorMode:"custom",color,fontSize,fontWeight,align});
  if(!current)bind(id);
}
function control(id,x,y,width,height,label,kind,extra={},tone){
  data.push({op:"control",id,x,y,width,height,label,config:{version:2,kind,...extra}});
  if(tone)data.push({op:"update",id,fields:{fill:tone,stroke:tone}});
  if(!["lift","sampleStep","clearSample"].includes(id))bind(id);
}
const mix=(a,b,f)=>"#"+[1,3,5].map(n=>Math.round(parseInt(a.slice(n,n+2),16)*(1-f)+parseInt(b.slice(n,n+2),16)*f).toString(16).padStart(2,"0")).join("");
const outline={settings:{variant:"outline"}};
// Midnight coast, stacked paper ridges and wind streaks, created solely with native paths.
layer("coast",0,0,()=>{
  rect(0,0,1488,778,ink);rect(12,84,384,682,glass);
  rect(408,84,1068,682,glass);
  const stops=["#0C1C40","#203C6A","#496798","#AB8496","#FFAF75","#FFE6A4"];
  for(let j=0;j<90;j++){
    const a=Math.floor(j/18);rect(408,84+j*5,1068,6,mix(stops[a],stops[a+1],j%18/18));
  }
  for(let i=0;i<78;i++){
    const x=430+random()*1020,y=148+random()*190,s=i%11===0?2:1;
    line(x-s,y,x+s,y,"#C4D9F5",s);
    if(s>1)line(x,y-3,x,y+3,snow,1);
  }
  line(1110,235,1213,182,"#7FA7DD",1);line(1109,235,1140,219,snow,2);
  oval(1274,411,83,83,"#FFC887");oval(1274,411,74,74,"#FFDD93");oval(1274,411,65,65,"#FFF2BC");
  for(let i=0;i<18;i++){
    const x=426+random()*820,y=346+random()*111;
    line(x,y,x+52+140*random(),y,"#F0BCC0",1.6);
  }
  for(let j=0;j<3;j++){
    const p=[408,530];
    for(let i=0;i<=44;i++)p.push(408+1068*i/44,468+21*j-45*random()-36*Math.cos(i*.25-.1*j));
    p.push(1476,530);poly(p,["#786784","#4A5270","#2A405E"][j]);
  }
  rect(408,507,1068,125,"#1C3855");
  for(let i=0;i<46;i++){
    const x=422+random()*948,y=513+random()*104;
    line(x,y,x+random()*78+12,y,"#366384",random()*1.8+.5);
  }
  for(let i=0;i<28;i++){
    const x=1274+random()*98-56,y=509+random()*102;
    line(x,y,x+random()*50,y,i%3?"#D78D68":"#FFC579",1.5);
  }
  for(let k=0;k<3;k++){
    const x=603+339*k;
    for(const xx of [x-83,x+65])rect(xx,577,18,21,"#0D2037");
    rect(x-121,570,242,13,"#091929");rect(x-116,576,232,3,"#38536E");
    oval(x,571,121,13,"#556E88");oval(x,570,112,11,"#18273B");
    oval(x,570,80,8,k===1?red:mint);oval(x,570,75,7,"#2E4359");
    for(const side of [-1,1]){
      rect(x+side*106-3,553,6,18,"#0A2032");oval(x+side*106,553,3,3,k===1?red:mint);
    }
    label("pad"+k,x-120,600,240,["A    /    西侧回收","S    /    海上发射台","B    /    东侧回收"][k],15,snow,600,"center");
  }
  // Gantry
  rect(816,334,39,233,"#172941");
  for(let i=0;i<7;i++){
    const y=339+i*32;
    line(819,y,852,y+32,"#5E7A92",3);line(853,y,820,y+32,"#405672",3);
    rect(811,y,50,5,"#93A9B9");rect(820,y+6,5,3,"#FFD784");
  }
  rect(813,330,6,240,"#203D52");rect(850,330,6,240,"#203D52");
  rect(805,328,61,6,"#13223D");rect(833,286,3,42,"#293D54");oval(834,285,4,4,"#FF5937");
  rect(817,310,36,16,"#F5D7BA");rect(823,314,26,7,"#142F48");
  poly([28,58,64,16,54,56,45,43],red);poly([43,62,71,39,60,62],mint);
  label("title",88,15,168,"逐星  07",32,snow,700);label("sub",275,25,436,"海上发射与双级回收    /    演示任务",19,muted,500);
  label("badge",1030,26,415,"STELLA    /    07        •        原生画板模拟",17,mint,600,"right");
  label("clockLabel",34,110,130,"任务时钟",18,muted);
  label("altCaption",34,220,160,"一级高度",16,muted);
  label("altCaptionB",218,220,144,"二级高度",16,muted);
  for(const y of [202,300,425])line(36,y,369,y,"#314258");
  label("tracking",431,104,394,"LIVE    /    海岸追踪站",18,snow,600);
  label("logTitle",430,648,86,"任务日志",16,red,600);
  label("logPrev",430,684,86,"画板记录",16,muted);
  line(430,718,1454,718,"#30405B");
  label("pinLabel",952,642,116,"当前采样",15,muted);
});
label("status",182,108,188,"地面准备",19,mint,600,"right");
label("timer",32,139,335,"T−00:05.0",41,snow,700);
label("altA",34,248,168,"0 m",24,snow,600);
label("altB",218,248,150,"0 m",24,snow,600);
label("volt",1135,105,313,"电量 100%     舱温 21 °C",16,snow,500,"right");
label("message",529,648,406,"选择任务，点击「启动发射」。",16,snow);
label("journal",529,684,406,"尚未写入",16,muted);
label("record",952,677,502,"尚未采样",18,snow,600);
label("flash",877,110,130,"",44,snow,700,"center");
control("fuelOne",25,310,357,48,"一级余量","progress",{value:"100",settings:{variant:"segments"}},ice);
control("fuelTwo",25,364,357,48,"二级余量","progress",{value:"100",settings:{variant:"segments"}},red);
control("mission",25,440,357,52,"情景","select",{value:"标准任务",options:["标准任务","低余量","信号丢失","手动开伞"],settings:{required:true}});
control("speed",25,504,195,48,"倍速","select",{value:"1",options:["0.5","1","2","4"],settings:{required:true,labels:["0.5×","1×","2×","4×"]}});
control("loop",226,504,156,48,"循环","switch",{value:"false"});
control("reset",259,568,123,57,"复位","button",outline,ice);
control("canopy",25,637,357,47,"开伞","button",outline,red);
control("pin",25,699,168,49,"采样","button",{},ice);
control("store",204,699,178,49,"写入画板","button",outline,mint);
control("seek",421,722,1034,42,"时间轴","range",{min:0,max:50,step:.1,value:"0",settings:{unit:" 秒"}});
// The first shape sets the local origin for each moving group.
layer("brace",839,422,()=>{
  for(const y of [383,450]){
    rect(852,y,70,8,"#2A4461");line(853,y+28,917,y+6,"#364662",5);
    rect(914,y-5,9,20,red);line(860,y+2,910,y+2,"#FFC876",2);
  }
});
const x=942;
// Store deployable parts under the hull for a clean unplayed cover.
for(const [name,y] of [["burnA",520],["burnB",421]])layer(name,x,y,()=>{
  poly([x-2,y,x+2,y,x+1,y+6,x,y+10,x-1,y+6],red);
  poly([x-1,y,x+1,y,x,y+7],"#FFDC54");line(x,y,x,y+4,snow,1.3);
});
layer("gear",x,532,()=>{
  for(const side of [-1,1]){
    line(x,532,x+side*7,539,"#172D45",1);line(x+side*5,539,x+side*9,539,"#142139",1);
  }
});
layer("silk",x,421,()=>{
  for(const a of [-10,-4,4,10])line(x,421,x+a,411,"#F4DAAD",.5);
  poly([x-10,411,x-8,407,x-3,404,x+3,404,x+8,407,x+10,411,x+5,410,x,411,x-5,410],"#FF6938");
  poly([x-5,410,x-2,404,x+2,404,x+5,410,x,411],"#FFF4DA");
});
function hull(top,h,upper){
  const y=top+h;
  poly([x-12,y-9,x+12,y-9,x+18,y,x-18,y],"#172439");
  if(upper){
    poly([x-20,top,x-11,top-24,x,top-42,x+12,top-24,x+20,top],"#F6F4E9");
    poly([x,top-42,x+12,top-24,x+20,top,x+8,top],"#96B3CE");
    poly([x-7,top-31,x,top-42,x+7,top-31],red);
  }else{
    for(const side of [-1,1])poly([x+side*13,y-58,x+side*31,y-25,x+side*31,y-6,x+side*13,y-12],red);
  }
  rect(x-20,top,40,h-9,"#E8F2FE");rect(x+8,top,12,h-9,"#91A9BE");rect(x-16,top,6,h-9,"#FFFDF6");
  rect(x-20,top,40,6,upper?"#1D334C":red);
  rect(x-20,y-20,40,11,"#20354D");rect(x-20,y-15,40,3,red);
  if(upper){oval(x,top+16,8,8,"#487395");oval(x,top+16,6,6,"#0B2339");line(x-4,top+15,x+1,top+12,ice,2);}
  else{poly([x-11,508,x+8,483,x+5,504,x,498],red);rect(x-20,top+60,40,3,"#ABC2D5");}
  label(upper?"noB":"noA",x-17,y-(upper?44:47),34,upper?"B":"A",16,ink,700,"center");
}
layer("stageA",x,520,()=>hull(465,111,false));
layer("stageB",x,421,()=>hull(395,70,true));
control("lift",25,568,224,57,"启动发射","button",{command:"script",parameters:{height:150},aliases:{...aliases},script:await source("coast-flight")},red);
// One independently clocked instrument. The second is placed by the editor.
layer("cardBody",0,792,()=>{
  rect(0,792,734,114,glass);rect(0,792,5,114,mint);
  label("refTitle",23,807,410,"标准任务    /    燃料对照",16,muted);
  label("sampleRead",23,847,428,"T−00:05.0     A  100%     B  100%",20,snow,600);
});
control("clearSample",619,821,95,56,"归零","button",outline,mint);
control("sampleStep",456,821,150,56,"推进 {param.step} 秒","button",{
  command:"script",parameters:{step:5},aliases:{back:{id:"clearSample"},readout:{id:"sampleRead"}},
  script:'app(reset=back)\nuse library("逐星读数")\nstate cursor = 0\non press { set cursor = pick(cursor >= 50,0,min(50,cursor+param.step)) }\nframe.text(readout,reading(cursor,false))'
},mint);
data.push({op:"instantiateApp",id:"sampleStep",newId:"sampleFast",parameters:{step:10}},
  {op:"layoutApps",ids:["sampleStep","sampleFast"],layout:"row",gap:19,x:0,y:792,avoid:false},
  {op:"inspectLibrary",name:"逐星读数"},{op:"inspectApp",id:"lift",limit:0},{op:"inspectApp",id:"sampleFast",limit:0});
const check=(id,steps)=>({op:"previewScript",id,steps,checksOnly:true});
const trials=[check("lift",[
  {event:"mission",value:"手动开伞"},{event:"press",time:0},{time:14,expect:{objects:{status:{text:"两级分离"}}}},
  {time:32,expect:{objects:{canopy:{disabled:false}}}},{event:"canopy",time:32,expect:{state:{pulled:32}}},
  {event:"pin",time:36},{event:"store",time:37,expect:{state:{written:true}}},
  {time:50,expect:{objects:{status:{text:"回收完成"}}}},{event:"reset",expect:{state:{pulled:-1,written:false}}},
  {event:"mission",value:"低余量",time:42,expect:{objects:{fuelOne:{value:3}}}},
  {event:"mission",value:"信号丢失",time:20,expect:{objects:{status:{text:"信号丢失"}}}},
  {time:23,expect:{objects:{status:{text:"两级分离"}}}}]),
  ...["sampleStep","sampleFast"].map((id,i)=>check(id,[{event:"press",expect:{state:{cursor:5+5*i}}},{event:"@back",expect:{state:{cursor:0}}}]))];
await writeFile(new URL("build.json",dir),JSON.stringify([...data,...trials]));
await writeFile(new URL("trials.json",dir),JSON.stringify(trials));
console.log("Prepared",data.length,"operations and",trials.length,"isolated trials for WebMCP.");
