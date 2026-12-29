import {additiveUnit,compatible,dateText,fault,finite,inUnit,isAngle,isMoney,namedUnit,power,scalar,superscript,withUnit,type Quantity} from "./calculator-units.ts";
import {arithmetic,roundDecimal} from "./calculator-decimal.ts";

const unary=new Set(["sqrt","cbrt","ln","abs","sin","cos","tan","asin","acos","atan","floor","ceil","exp","log10","log2","bin","oct","dec","hex"]);
const statistics=new Set(["sum","avg","mean","median","min","max","std","stdev"]);
const multiple=new Set([...statistics,"mod","pow","round","log","hypot"]);
export function isStatistic(name:string){return statistics.has(functionName(name));}
function functionName(name:string){return name.toLowerCase()==="lg"?"log10":name.toLowerCase();}
export function knownFunction(name:string){
  const fn=functionName(name);
  return unary.has(fn)||multiple.has(fn);
}
export function multipleArguments(name:string){return multiple.has(functionName(name));}

export function constant(name:string):Quantity|undefined{
  switch(name){
    case "pi":case "π":return {n:Math.PI};
    case "e":return {n:Math.E};
    case "光速":case "c0":case "c₀":return withUnit(299792458,namedUnit("m/s")!);
    case "标准重力加速度":case "g0":case "g₀":return withUnit(9.80665,namedUnit("m/s²")!);
  }
}
export function factorial(q:Quantity){
  const n=scalar(q);
  if(!Number.isInteger(n)||n<0)fault("integer");
  if(n>170)fault("range");
  let product=1;
  for(let i=2;i<=n;i++)product*=i;
  return {n:product};
}
export function baseConversion(q:Quantity,radix:number):Quantity{
  const n=scalar(q);
  if(!Number.isSafeInteger(n))fault("integer");
  return {n,radix};
}
function stats(fn:string,values:Quantity[]):Quantity{
  const first=values[0];
  if(!first||first.date)fault("args");
  if(first.unit?.offset!==undefined&&fn==="sum")fault("temperature");
  // Online population variance avoids subtracting the squares of two large totals.
  let basis=first;
  let mean=0,m2=0,total=0,min=Infinity,max=-Infinity;
  for(let i=0;i<values.length;i++){
    const q=values[i];
    const unit=additiveUnit(basis,q);
    if(unit!==basis.unit)basis={n:0,unit};
    const delta=q.n-mean;
    mean+=delta/(i+1);
    m2+=delta*(q.n-mean);
    if(fn==="sum"||fn==="mean"||fn==="avg")total=arithmetic(total,q.n,"+");
    min=Math.min(min,q.n);max=Math.max(max,q.n);
  }
  let n=mean;
  if(fn==="min")n=min;
  if(fn==="max")n=max;
  if(fn==="sum")n=total;
  if((fn==="avg"||fn==="mean")&&Number.isFinite(total))n=arithmetic(total,values.length,"/");
  if(fn==="median"){
    const sorted=values.map(q=>q.n).sort((a,b)=>a-b);
    const i=Math.floor(sorted.length/2);
    n=sorted.length%2?sorted[i]:arithmetic(sorted[i-1]/2,sorted[i]/2,"+");
  }
  if(fn==="std"||fn==="stdev"){
    n=Math.sqrt(m2/values.length);
    if(first.unit?.offset!==undefined)return withUnit(finite(n),namedUnit("K")!);
  }
  return {n:finite(n),unit:basis.unit};
}
function binaryFunction(fn:"hypot"|"pow"|"mod",a:Quantity,b?:Quantity):Quantity{
  if(fn==="hypot"){
    if(!b||a.date)fault("args");
    compatible(a,b);
    if(a.unit?.offset!==undefined||b.unit?.offset!==undefined)fault("temperature");
    return {n:finite(Math.hypot(a.n,b.n)),unit:a.unit};
  }
  if(!b)fault("args");
  if(fn==="pow")return power(a,scalar(b));
  compatible(a,b);
  if(a.date)fault("date");
  if(!b.n)fault("zero");
  if(a.unit?.offset!==undefined||b.unit?.offset!==undefined)fault("temperature");
  return {n:arithmetic(a.n,b.n,"%"),unit:a.unit};
}

function roundQuantity(fn:"abs"|"ceil"|"floor"|"round",a:Quantity,b?:Quantity):Quantity{
  if(a.date)fault("date");
  const digits=b?scalar(b):0;
  if(!Number.isInteger(digits)||Math.abs(digits)>15)fault("args");
  const value=inUnit(a);
  // Avoid counting an extra container when unit conversion gives 5.000000000000001.
  const nearest=Math.round(value);
  const v=nearest&&Math.abs(value-nearest)<Math.abs(value)*Number.EPSILON*4?nearest:value;
  const n=fn==="abs"?Math.abs(value):fn==="ceil"?Math.ceil(v):fn==="floor"?Math.floor(v):
    roundDecimal(value,digits);
  const result=a.unit?withUnit(n,a.unit):{n:finite(n)};
  return fn==="round"?{...result,digits}:result;
}

export function callFunction(name:string,args:Quantity[]):Quantity{
  const fn=functionName(name),[a,b]=args;
  if(isStatistic(fn))return stats(fn,args);
  if(!a||args.length>2)fault("args");
  if(fn==="hypot"||fn==="pow"||fn==="mod")return binaryFunction(fn,a,b);
  if(b&&fn!=="round"&&fn!=="log")fault("args");
  if(fn==="sqrt"||fn==="cbrt")return power(a,fn==="sqrt"?0.5:1/3);
  if(fn==="abs"||fn==="ceil"||fn==="floor"||fn==="round")return roundQuantity(fn,a,b);
  if(fn==="sin"||fn==="cos"||fn==="tan"){
    const v=isAngle(a)?a.n:scalar(a);
    if(fn==="tan"&&Math.abs(Math.cos(v))<1e-15)fault("domain");
    const n=Math[fn](v);
    return {n:Math.abs(n)<1e-15&&Math.abs(v)>1?0:n};
  }
  if(["bin","oct","dec","hex"].includes(fn))return baseConversion(a,fn==="bin"?2:fn==="oct"?8:fn==="dec"?10:16);
  return scalarFunction(fn,scalar(a),b);
}

function scalarFunction(fn:string,x:number,b?:Quantity):Quantity{
  switch(fn){
    case "asin":case "acos":case "atan":{
      const radians=Math[fn](x);
      if(Number.isNaN(radians))fault("domain");
      return withUnit(radians,namedUnit("rad")!);
    }
    case "ln":case "log":case "log10":case "log2":{
      if(x<=0)fault("domain");
      if(!b)return {n:fn==="ln"?Math.log(x):fn==="log2"?Math.log2(x):Math.log10(x)};
      const base=scalar(b);
      if(base<=0||base===1)fault("domain");
      return {n:finite(Math.log(x)/Math.log(base))};
    }
    case "exp":return {n:finite(Math.exp(x))};
    default:fault("function");
  }
}

const money=new Intl.NumberFormat("en-US",{maximumFractionDigits:2});
const precise=new Intl.NumberFormat("en-US",{maximumFractionDigits:6});
const roundedDecimal=new Intl.NumberFormat("en-US",{maximumFractionDigits:15});
const tiny=new Intl.NumberFormat("en-US",{maximumSignificantDigits:7});
export function resultText(n:number,science=false,digits?:number){
  const magnitude=Math.abs(n);
  if(magnitude>=1e8||magnitude>0&&magnitude<1e-4){
    const rounded=digits===undefined?Number(n.toPrecision(9)):n;
    const [mantissa,order]=(Number.isFinite(rounded)?rounded:n).toExponential().split("e");
    const approx=digits===undefined&&Number.isFinite(rounded)&&rounded!==Number(n.toPrecision(15));
    return (approx?"≈":"")+mantissa+" × 10"+superscript(Number(order));
  }
  const format=digits!==undefined?roundedDecimal:magnitude<.01?tiny:science?precise:money;
  const text=format.format(n);
  return text==="-0"?"0":text;
}
function outputValue(q:Quantity){
  const value=inUnit(q);
  return q.digits!==undefined&&q.unit?roundDecimal(value,q.digits):value;
}
export function displayQuantity(q:Quantity){
  if(q.date)return dateText(q.n);
  const value=outputValue(q),unit=q.unit;
  if(q.radix&&q.radix!==10){
    const prefix=q.radix===16?"0x":q.radix===8?"0o":"0b";
    return (value<0?"-":"")+prefix+Math.abs(value).toString(q.radix).toUpperCase();
  }
  if(unit?.symbol==="rad"&&value&&q.digits===undefined){
    for(const denominator of [1,2,3,4,6,8,12]){
      const k=value*denominator/Math.PI;
      if(Math.abs(k-Math.round(k))<1e-12&&Math.round(k)&&Math.abs(k)<100){
        const n=Math.round(k);
        return (n<0?"−":"")+(Math.abs(n)===1?"":Math.abs(n))+"π"+(denominator>1?"/"+denominator:"")+" rad";
      }
    }
  }
  return resultText(value,unit?!isMoney(unit):q.science,q.digits)+(unit?(unit.symbol==="°"?"":" ")+unit.symbol:"");
}
// A scientific display can be rounded for readability. Copy an ungrouped numeric value.
export function copyQuantity(result:string,q:Quantity){
  if(!result.includes(" × 10"))return result.replaceAll(",","");
  const n=outputValue(q);
  return String(n)+(q.unit?" "+q.unit.symbol:"");
}
