import {mkdir,readFile,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {sceneBuilder} from "../../skills/mg-canvas-diagrams/examples/native-scene.mjs";
import {altitudeA,altitudeB,buildDawnScenery} from "../studio-demo/dawn.mjs";

const source=async file=>(await readFile(new URL(file,import.meta.url),"utf8")).replaceAll("\r\n","\n").trim();
const apricot="#FFA061",mint="#7EE0CE",fog="#A5BED1",white="#F1F6F8";

// Only the paths, hulls and backdrop are shared with 09. No legacy controller,
// runtime configuration or script is loaded to build or play this example.
export async function dawn(){
  const scene=sceneBuilder(),{operations,label,part,box,control}=scene;
  buildDawnScenery(scene);
  for(const {value} of operations){
    if(value?.id==="boardName")value.text="晨星  10";
    if(value?.id==="subtitle")value.text="近海基地 · 分段回收";
    if(value?.id==="callSign")value.text="DAWN   /   10     •     准备就绪";
    if(value?.id==="logTitle")value.text="最近记录    /    燃料余量";
  }
  label("elapsed",945,30,146,"0.0 / 60 s",19,white,600,"center");
  label("countdown",1062,305,167,"",75,white,700,"center");
  label("phaseLabel",199,103,158,"发射准备",20,mint,600,"right");
  label("clockFace",38,146,320,"T−00:06.0",34,white,700);
  label("heightA",41,250,152,"0 m",23,white,600);
  label("heightB",215,250,147,"0 m",23,white,600);
  for(const [key,y,name,color] of [["A",317,"一级燃料",apricot],["B",365,"二级燃料",mint]]){
    label("fuelLabel"+key,41,y,81,name,17,white);
    label("fuel"+key,296,y,62,"100%",17,white,600,"right");
    part("tank"+key,130,y+6,()=>{
      for(let i=0;i<20;i++)box(i*8,0,6,14,color);
    });
  }
  label("summary",41,405,314,"电量  100%      舱温  21 °C",16,fog);
  label("prompt",36,684,332,"选择情景和速度，点击启动。",16,white);
  label("log",39,776,323,"尚未记录",15,white);
  control("scenario",28,448,340,46,"情景","select",{value:"标准任务",options:["标准任务","低燃料","手动回收","信号中断"],settings:{required:true}});
  control("speed",28,506,178,48,"速度","select",{value:"1",options:["0.5","1","2","4"],settings:{labels:["0.5×","1×","2×","4×"],required:true}});
  control("repeat",218,506,150,48,"循环","switch",{value:"false"});
  control("restart",252,567,116,48,"复位","button",{settings:{variant:"outline"}},fog);
  control("deploy",28,627,340,45,"手动开伞","button",{settings:{variant:"outline"}},apricot);
  control("record",28,823,340,52,"记录读数","button",{settings:{variant:"outline"}},mint);
  control("scrub",505,25,421,45,"定位到","range",{min:0,max:60,value:"0",step:.1,settings:{unit:" 秒"}});
  control("launch",28,567,212,48,"启动 / 暂停","button",{},apricot);

  const program=(id,source,event="press")=>({op:"setProgram",id,language:"ts",event,source});
  const defaults={lift:188,opened:-1,missions:0};
  operations.push(
    {op:"setJSModule",name:"高度曲线",source:"export const A = "+JSON.stringify(altitudeA)+"\nexport const B = "+JSON.stringify(altitudeB)},
    {op:"setJSModule",name:"晨星读数",source:await source("dawn-telemetry.ts")},
    {op:"setVariables",id:"launch",defaults,data:defaults},
    program("launch",await source("dawn-flight.ts")),
    program("scrub","timeline.seek(Number(event.value))","change"),
    program("restart",'canvas.get("launch").data.opened = -1\ncanvas.get("scrub").value = 0\ntimeline.stop()'),
    program("scenario",'canvas.get("launch").data.opened = -1\ncanvas.get("scrub").value = 0\ntimeline.stop()',"change"),
    program("deploy",`const mission = canvas.get("launch").data
if (canvas.get("scenario").value !== "手动回收") throw Error("请先选择手动回收")
if (event.time < 38 || event.time >= 46) throw Error("请在第 38 至 46 秒之间开伞")
if (mission.opened < 0) mission.opened = event.time`),
    program("record",`import { readings } from "./晨星读数"
const mode = canvas.get("scenario").value
const m = readings(event.time, mode, canvas.get("launch").data.opened)
self.data.last = { mode, time:event.time, first:m.first, second:m.second }
canvas.get("log").text = [mode,m.clock,m.first+"% / "+m.second+"%"].join("   ")`)
  );
  return operations;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const out=new URL("../../dist/qa/studio-js/",import.meta.url);
  await mkdir(out,{recursive:true});
  const ops=await dawn();
  await writeFile(new URL("Dawn-10.json",out),JSON.stringify(ops));
  console.log("Dawn 10",ops.length,"operations");
}
