// Data only. The workbench creates, validates and exports every native object.
import {sceneBuilder} from "../../skills/mg-canvas-diagrams/examples/native-scene.mjs";
import {mkdir,writeFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";

export const checkout=`type Order = { count:number, vip:boolean }
type Settings = { step:number, price:number }
export function update(order:Order, settings:Settings, action:string, currency:string) {
  const {step, price} = settings
  if (!Number.isInteger(step) || step < 1 || step > 999) throw Error("每次增加数量应为 1 到 999 的整数")
  if (!Number.isFinite(price) || price < 0 || price > 99999) throw Error("单价应在 0 到 99999 之间")
  if (action === "add") order.count += step
  if (action === "less") order.count = Math.max(0, order.count - 1)
  if (action === "clear") { order.count = 0; order.vip = false }
  if (order.count > 9999) throw Error("本单最多 9999 件")
  const cents = Math.round(price * 100) * order.count
  const due = order.vip ? Math.round(cents * 0.9) : cents
  const money = (n:number) => (currency || "¥") + " " + (n / 100).toFixed(2)
  return {total: money(due), quantity: order.count + " 件",
    summary: "原价 " + money(cents) + "      已省 " + money(cents - due)}
}`;

function handler(action){
  return `import { update } from "./checkout"
const order = parent.data
const settings = parent.parent.data
const bill = update(order, settings, "${action}", globals.currency)
canvas.get("due").text = bill.total
canvas.get("quantity").text = bill.quantity
canvas.get("details").text = bill.summary
scope.get("减 1 件").disabled = order.count === 0`;
}

export function counter(){
  const {operations,part,path,box,line,ellipse,label,control}=sceneBuilder();
  const dark="#142128",paper="#203139",grey="#B2CACD",white="#F6F6EF",mint="#9BE6C6",orange="#FFAA67";
  part("sign",0,0,()=>{
    box(0,0,1100,109,dark);
    path([32,38,62,23,92,38,62,53],orange);
    path([32,38,62,53,62,87,32,72],"#E3864A");
    path([62,53,92,38,92,72,62,87],"#FC9959");
    path([44,32,52,28,82,43,82,58,74,62,74,47],"#FFE0A2");
    line(39,61,51,67,white,3);line(39,67,47,71,white,2);
    label("title",114,8,260,"打包计价",32,white,700);
    label("intro",116,72,467,"分别填写单价和每次加购件数，会员享九折。",16,grey);
    label("brand",701,41,362,"PARCEL    /    双台收银",18,mint,600,"right");
  });
  operations.push({op:"create",value:{kind:"section",id:"orderA",at:{x:0,y:126},width:540,height:473,
    title:"订单 A",description:"",rotation:0,color:"teal",transparent:true}});
  part("receipt",12,174,()=>{
    box(0,0,516,413,paper);
    box(0,0,516,4,mint);
    label("qtyLabel",25,14,120,"已选数量",17,grey);
    label("dueLabel",247,14,244,"应付金额",17,grey,500,"right");
    box(24,124,468,1,"#3A535C");
    ellipse(0,300,7,7,dark);ellipse(516,300,7,7,dark);
    for(let x=20;x<494;x+=16)line(x,300,x+7,300,"#66838B",1.5);
  });
  label("quantity",37,230,149,"0 件",34,white,700);
  label("due",202,230,301,"¥ 0.00",34,mint,700,"right");
  label("details",37,418,470,"原价 ¥ 0.00      已省 ¥ 0.00",16,grey);
  control("step",32,325,143,66,"每次","number",{value:"1",min:1,max:999,step:1});
  control("price",190,325,145,66,"单价","number",{value:"12",min:0,max:99999,step:0.01});
  control("member",350,325,158,66,"会员九折","switch",{value:"false"});
  control("less",32,498,127,62,"减 1 件","button",{disabled:true,settings:{variant:"outline"}},white);
  control("clear",373,498,135,62,"清空","button",{settings:{variant:"outline"}},grey);
  control("counter",174,498,184,62,"加 1 件","button",{},orange);
  const desk=["group-receipt","quantity","due","details","step","price","member","less","clear","counter"];
  operations.push({op:"groupObjects",groupId:"cart",members:desk},
    {op:"setVariables",data:{currency:"¥"}},
    {op:"setJSModule",name:"checkout",source:checkout},
    {op:"setVariables",id:"orderA",defaults:{step:1,price:12,caption:"加 1 件"}},
    {op:"setVariables",id:"cart",defaults:{count:0,vip:false}},
    ...[["step","orderA","step"],["price","orderA","price"],["member","cart","vip"]].map(([id,owner,key])=>({
      op:"setVariables",id,bindings:{value:{owner,key,twoWay:true}}})),
    {op:"setVariables",id:"counter",bindings:{text:{owner:"orderA",key:"caption"}}});
  for(const [id,action] of [["step","step"],["price","price"],["member","vip"],["less","less"],["clear","clear"],["counter","add"]]){
    operations.push({op:"setProgram",id,language:"ts",event:["step","price","member"].includes(id)?"change":"press",
      source:handler(action)+'\nsettings.caption = "加 " + settings.step + " 件"'});
  }
  operations.push({op:"defineComponent",id:"orderA",name:"打包计价器",generic:true},
    {op:"insertComponent",name:"打包计价器",newId:"orderB",x:560,y:126},
    {op:"update",id:"orderB",fields:{title:"订单 B"}},
    {op:"setVariables",id:"orderB",defaults:{step:3,price:12,caption:"加 3 件"},data:{step:3,caption:"加 3 件"}});
  return operations;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const folder=new URL("../../dist/qa/studio-js/",import.meta.url);
  await mkdir(folder,{recursive:true});
  const ops=counter();
  await writeFile(new URL("Counter-10.json",folder),JSON.stringify(ops));
  console.log("Counter-10",ops.length,"operations");
}
