import {calendarDate,calendarDay,MAX_CALENDAR_DATE,MIN_CALENDAR_DATE} from "../core/calendar-date.ts";
import {arithmetic,decimalPower} from "./calculator-decimal.ts";

// Values stay in base units. A preferred unit only controls display and explicit conversions.
// Angles, data and money each have their own dimension.
type Dimension=readonly number[];
export type Unit=Readonly<{symbol:string;dim:Dimension;scale:number;offset?:number}>;
export type Quantity=Readonly<{n:number;unit?:Unit;date?:boolean;science?:boolean;radix?:number;digits?:number}>;
export type ArithmeticIssue="unit"|"dimension"|"temperature"|"date"|"domain"|"args"|"range"|"zero"|"power"|"integer"|"function";
export class ArithmeticError extends Error{
  kind:ArithmeticIssue;
  detail?:string;
  constructor(kind:ArithmeticIssue){super(kind);this.kind=kind;}
}
export function fault(kind:ArithmeticIssue):never{throw new ArithmeticError(kind);}
export function finite(n:number){
  if(!Number.isFinite(n))fault("range");
  return n;
}
const superDigits="⁰¹²³⁴⁵⁶⁷⁸⁹";
export function superscript(n:number|string){
  return String(n).replace(/[-+−\d]/g,c=>c==="+"?"⁺":c==="-"||c==="−"?"⁻":superDigits[+c]);
}
export function exponent(s:string){
  return Number(s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]/g,c=>c==="⁻"?"-":c==="⁺"?"+":String(superDigits.indexOf(c))));
}
const bases=["kg","m","s","A","K","mol","rad","B","元"];
const dimension=(...powers:number[])=>bases.map((_,i)=>powers[i]??0);
const mass=dimension(1),length=dimension(0,1),time=dimension(0,0,1),area=dimension(0,2),volume=dimension(0,3);
const temperature=dimension(0,0,0,0,1),angle=dimension(0,0,0,0,0,0,1),data=dimension(0,0,0,0,0,0,0,1);
const speed=dimension(0,1,-1),energy=dimension(1,2,-2),money=dimension(0,0,0,0,0,0,0,0,1);
const dimensionNames=[[mass,"质量"],[length,"长度"],[time,"时间"],[area,"面积"],[volume,"体积"],
  [temperature,"温度"],[speed,"速度"],[energy,"能量"],[angle,"角度"],[data,"数据量"],[money,"金额"]] as const;
const names=new Map<string,Unit>(),preferred=new Map<string,Unit>();
function register(words:string,dim:Dimension,scale=1,offset?:number){
  const keys=words.split(" "),symbol=keys[0],unit={symbol,dim,scale,offset};
  for(const word of keys)names.set(word,unit);
  if(scale===1&&offset===undefined)preferred.set(dim.join(),unit);
  return unit;
}
register("kg 千克 公斤",mass);
register("g 克",mass,1e-3);
register("mg 毫克",mass,1e-6);
register("t 吨",mass,1e3);
register("斤 市斤",mass,.5);
register("两 市两",mass,.05);
for(const [symbol,cn,scale] of [["mm","毫米",.001],["cm","厘米",.01],["m","米",1],["km","千米",1000],
  ["in","英寸",.0254],["ft","英尺",.3048],["mi","英里",1609.344]] as const){
  register(symbol+" "+cn+(symbol==="km"?" 公里":""),length,scale);
  register(symbol+"² 平方"+cn+(symbol==="km"?" 平方公里":""),area,decimalPower(scale,2));
  register(symbol+"³ 立方"+cn+(symbol==="km"?" 立方公里":""),volume,decimalPower(scale,3));
}
const litre=register("L l 升",volume,.001);
register("mL ml 毫升",volume,.000001);
register("ms 毫秒",time,.001);
register("s 秒",time);
register("min 分 分钟",time,60);
register("h 时 小时",time,3600);
const day=register("d 天 日",time,86400);
register("周",time,7*day.scale);
export const yuan=register("元 人民币 CNY",money);
register("千元",money,1e3);
register("万元",money,1e4);
register("亿元",money,1e8);
register("A 安 安培",dimension(0,0,0,1));
register("K 开尔文",temperature);
register("°C ℃ 摄氏度",temperature,1,273.15);
register("°F ℉ 华氏度",temperature,5/9,273.15-32*5/9);
register("mol 摩尔 摩",dimension(0,0,0,0,0,1));
register("mmol 毫摩尔",dimension(0,0,0,0,0,1),.001);
register("N 牛 牛顿",dimension(1,1,-2));
register("Pa 帕 帕斯卡",dimension(1,-1,-2));
register("J 焦 焦耳",energy);
register("W 瓦 瓦特",dimension(1,2,-3));
register("kW 千瓦",dimension(1,2,-3),1000);
register("kWh 千瓦时",energy,3.6e6);
register("V 伏 伏特",dimension(1,2,-3,-1));
register("Ω ohm 欧 欧姆",dimension(1,2,-3,-2));
register("Hz 赫兹",dimension(0,0,-1));
register("m/s 米每秒",speed);
const kmh=register("km/h 千米每小时 公里每小时",speed,1/3.6);
register("m/s² 米每二次方秒",dimension(0,1,-2));
register("rad 弧度",angle);
register("° deg 度",angle,Math.PI/180);
register("B 字节",data);
for(const [i,prefix] of ["K","M","G","T"].entries()){
  register(prefix+"B",data,1000**(i+1));
  register(prefix+"iB",data,1024**(i+1));
}

export function namedUnit(name:string){return names.get(name);}
function same(a:Dimension,b:Dimension){return a===b||a.every((v,i)=>v===b[i]);}
export function isAngle(q:Quantity){return !!q.unit&&same(q.unit.dim,angle);}
export function isMoney(unit:Unit){return same(unit.dim,money);}
export function compatible(a:Quantity,b:Quantity,subtract?:boolean){
  if(!!a.date!==!!b.date)fault("dimension");
  if(a.unit===b.unit||a.unit&&b.unit&&same(a.unit.dim,b.unit.dim))return;
  const error=new ArithmeticError("dimension");
  if(a.unit&&b.unit&&subtract!==undefined){
    const name=(unit:Unit)=>dimensionNames.find(([dim])=>same(dim,unit.dim))?.[1];
    const left=name(a.unit),right=name(b.unit);
    const pair=left&&right?left+"和"+right:a.unit.symbol+"与"+b.unit.symbol;
    error.detail=pair+(subtract?"不能相减":"不能相加");
  }
  throw error;
}
// A bare summand in a yuan amount is already in base units. Keep this local
// to totals so a count or divisor remains dimensionless in other operations.
export function additiveUnit(a:Quantity,b:Quantity,subtract?:boolean){
  const unit=a.unit??b.unit;
  if(unit&&(!a.unit||!b.unit)&&!a.date&&!b.date&&isMoney(unit))return yuan;
  compatible(a,b,subtract);
  return a.unit;
}
function label(symbol:string,power:number){return power===1?symbol:symbol+superscript(power);}
function derived(dim:Dimension){
  if(dim.some(n=>!Number.isInteger(n)||Math.abs(n)>64))fault("power");
  if(dim.every(n=>!n))return;
  const known=preferred.get(dim.join());
  if(known)return known;
  const above:string[]=[],below:string[]=[];
  dim.forEach((p,i)=>{
    if(p>0)above.push(label(bases[i],p));
    if(p<0)below.push(label(bases[i],-p));
  });
  const symbol=above.length?[above.join("·"),...below].join("/"):
    dim.flatMap((p,i)=>p?[label(bases[i],p)]:[]).join("·");
  return {symbol,dim,scale:1};
}
function linear(unit:Unit){
  if(unit.offset!==undefined)fault("temperature");
}
export function poweredUnit(unit:Unit,power:number,explicit=false){
  linear(unit);
  const dim=unit.dim.map(n=>n*power);
  const result=derived(dim);
  if(!result)return;
  const base=unit.symbol.replace(/[²³]$/,"");
  if(names.get(base)?.dim===length){
    const exact=names.get(label(base,dim[1]));
    if(exact)return exact;
  }
  if(explicit){
    const scale=finite(decimalPower(unit.scale,power));
    if(!scale)fault("range");
    return {symbol:label(unit.symbol,power),dim,scale};
  }
  return result;
}
export function combineUnits(a:Unit,b:Unit,divide:boolean,explicit=false):Unit|undefined{
  linear(a);linear(b);
  const dim=a.dim.map((v,i)=>v+(divide?-b.dim[i]:b.dim[i]));
  const base=derived(dim);
  if(!base&&!explicit)return;
  const symbol=a.symbol+(divide?"/":"·")+b.symbol;
  const exact=names.get(symbol);
  if(exact)return exact;
  // Preserve a shared length scale, e.g. cm × cm × cm and cm³ ÷ cm.
  const stem=a.symbol.replace(/[²³]$/,"");
  if(stem===b.symbol.replace(/[²³]$/,"")&&names.get(stem)?.dim===length&&dim[1]>0&&dim[1]<=3)
    return names.get(label(stem,dim[1]));
  if(!divide&&a.symbol==="kW"&&b.symbol==="h")return names.get("kWh");
  if(explicit){
    const scale=finite(arithmetic(a.scale,b.scale,divide?"/":"*"));
    if(!scale)fault("range");
    if(base?.scale===scale)return base;
    return {symbol,dim,scale};
  }
  if(same(dim,speed)&&(a.symbol==="km"||b.symbol==="h"))return kmh;
  return base;
}

export function withUnit(value:number,unit:Unit):Quantity{
  const n=finite(arithmetic(arithmetic(value,unit.scale,"*"),unit.offset??0,"+"));
  if(unit.dim.every(p=>p===0))return {n};
  if(same(unit.dim,temperature)&&n<0)fault("temperature");
  return {n,unit};
}
export function inUnit(q:Quantity){
  if(!q.unit)return q.n;
  const v=finite(arithmetic(arithmetic(q.n,-(q.unit.offset??0),"+"),q.unit.scale,"/"));
  // Subtracting the two temperature origins can leave a few ulps at zero.
  return q.unit.offset!==undefined&&Math.abs(v)<1e-12?0:v;
}
export function convert(q:Quantity,unit:Unit){
  compatible(q,{n:0,unit});
  return {n:q.n,unit};
}
const firstDay=calendarDay(MIN_CALENDAR_DATE)!,lastDay=calendarDay(MAX_CALENDAR_DATE)!;
export function dateText(n:number){
  if(!Number.isInteger(n)||n<firstDay||n>lastDay)fault("date");
  return calendarDate(n).toISOString().slice(0,10);
}
export function add(a:Quantity,b:Quantity,subtract:boolean):Quantity{
  if(a.date||b.date){
    if(a.date&&b.date&&subtract)return withUnit(a.n-b.n,day);
    if(b.date&&!a.date&&!subtract)return add(b,a,false);
    if(!a.date||!b.unit||!same(b.unit.dim,time))fault("date");
    const n=a.n+(subtract?-b.n:b.n)/day.scale;
    dateText(n);
    return {n,date:true};
  }
  const unit=additiveUnit(a,b,subtract);
  const n=finite(arithmetic(a.n,subtract?-b.n:b.n,"+"));
  if(unit&&same(unit.dim,temperature)){
    if(!subtract)fault("temperature");
    return {n,unit:names.get("K")};
  }
  return {n,unit};
}
export function multiply(a:Quantity,b:Quantity,divide:boolean):Quantity{
  if(a.date||b.date)fault("date");
  if(divide&&!b.n)fault("zero");
  if(a.unit)linear(a.unit);
  if(b.unit)linear(b.unit);
  const n=finite(arithmetic(a.n,b.n,divide?"/":"*"));
  let unit=a.unit&&b.unit?combineUnits(a.unit,b.unit,divide):
    divide&&b.unit?poweredUnit(b.unit,-1):a.unit??b.unit;
  if(unit?.symbol==="mL"&&Math.abs(n)>=litre.scale)unit=litre;
  return {n,unit};
}
export function scalar(q:Quantity){
  if(q.date||q.unit)fault("dimension");
  return q.n;
}
export function power(q:Quantity,p:number):Quantity{
  if(q.date)fault("date");
  if(q.n===0&&p<0)fault("zero");
  const unit=q.unit?poweredUnit(q.unit,p):undefined;
  const n=p===1/3?Math.cbrt(q.n):decimalPower(q.n,p);
  if(Number.isNaN(n))fault("domain");
  return {n:finite(n),unit};
}
