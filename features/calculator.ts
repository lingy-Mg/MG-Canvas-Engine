/** Per-card arithmetic. Only earlier definitions are in scope. No script or host bindings. */
import {calendarDay} from "../core/calendar-date.ts";
import {arithmetic,decimalPower} from "./calculator-decimal.ts";
import {baseConversion,callFunction,constant,copyQuantity,displayQuantity,factorial,isStatistic,knownFunction} from "./calculator-math.ts";
import {operation,scan,type CalculationToken} from "./calculator-syntax.ts";
import {add,additiveUnit,ArithmeticError,combineUnits,convert,exponent,finite,isMoney,multiply,namedUnit,power,poweredUnit,scalar,superscript,withUnit,yuan,
  type ArithmeticIssue,type Quantity,type Unit} from "./calculator-units.ts";
export {formatCalculationLine,type CalculationToken} from "./calculator-syntax.ts";
export {resultText} from "./calculator-math.ts";

export type CalculationIssue=Readonly<{kind:"missing"|"waiting"|"syntax"|"depth"|ArithmeticIssue;token?:CalculationToken;detail?:string}>;
export type CalculationRow=Readonly<{
  text:string;start:number;tokens:readonly CalculationToken[];name?:string;value?:number;
  quantity?:Quantity;result?:string;issue?:CalculationIssue;issues?:readonly CalculationIssue[];
}>;

const radices=new Map([["二进制",2],["八进制",8],["十进制",10],["十六进制",16]]);
const answerName=(word:string)=>/^ans$/i.test(word);
function asIssue(error:unknown,token:CalculationToken):CalculationIssue{
  if(error instanceof ArithmeticError)return {kind:error.kind,token,detail:error.detail};
  if(error instanceof Error)throw error;
  return error as CalculationIssue;
}
function line(text:string,start:number,scope:Map<string,Quantity|undefined>,last?:CalculationRow):CalculationRow{
  const tokens=scan(text,scope),row={text,start,tokens};
  let end=tokens.length-Number(tokens.at(-1)?.kind==="comment");
  if(!end)return row;
  const name=tokens[0].kind==="name"&&operation(tokens[1])==="="?tokens[0].text:undefined;
  // Accept spreadsheet-style =SUM(...) and a calculator's final equals sign.
  // An unfinished assignment such as x= still masks the previous x.
  const from=name?2:Number(operation(tokens[0])==="=");
  if(!name&&from)tokens[0].role="wrapper";
  if(end>from+1&&operation(tokens[end-1])==="=")tokens[--end].role="wrapper";
  let i=from,mark=tokens[0],science=false,literal=false;
  const issues:CalculationIssue[]=[];
  const op=()=>i<end?operation(tokens[i]):"";
  const word=()=>i<end&&tokens[i].kind==="name"?tokens[i].text:"";
  const reference=(s:string)=>scope.has(s)||answerName(s)||!!constant(s);
  const infixMod=()=>word()==="mod"&&!scope.has("mod")&&operation(tokens[i+1])!=="(";
  function implicitName(){
    const s=word();
    return !!s&&s!=="转"&&s!=="to"&&(reference(s)||operation(tokens[i+1])==="("&&knownFunction(s));
  }
  function fail(kind:CalculationIssue["kind"],token=tokens[Math.min(i,end-1)]):never{
    throw {kind,token} satisfies CalculationIssue;
  }
  function check(depth:number){if(depth>64)fail("depth");}
  function report(error:unknown,token=mark){
    const issue=asIssue(error,token);
    if(issue.kind==="depth")throw issue;
    issues.push(issue);
  }
  // Only revisit a failed sum. Use the explicit amount as the reference even if
  // it occurred later, so a bare price never gets blamed for an unrelated unit.
  type Term={value:Quantity;token:CalculationToken;minus?:boolean};
  function reportUnits(terms:Term[]){
    const base=terms.find(({value})=>value.unit&&isMoney(value.unit))??terms[0];
    let marked=false;
    for(const term of terms){
      if(term===base)continue;
      const later=term.token.at>base.token.at?term:base;
      try{additiveUnit(base.value,term.value,later.minus);}
      catch(error){
        if(!marked)report(error,base.token);
        marked=true;report(error,term.token);
      }
    }
  }

  // A unit follows a number or an explicit conversion. Elsewhere even a short
  // unit symbol (m, s, g, ...) can be a local variable.
  function unitPart():Unit{
    const token=tokens[i],unit=namedUnit(word());
    if(!unit)fail("unit");
    mark=token;token.role=token.text==="°"&&tokens[i-1]?.role!=="conversion"?"postfix":"unit";i++;
    let p=1;
    if(tokens[i]?.kind==="power")p=exponent(tokens[i++].text);
    else if(op()==="^"){
      i++;
      const negative=op()==="-";
      if(negative||op()==="+")i++;
      if(tokens[i]?.kind!=="number"||!/^[\d０-９]+$/.test(tokens[i].text))fail("power");
      p=Number(tokens[i++].text.normalize("NFKC"))*(negative?-1:1);
    }
    if(p===1)return unit;
    if(!Number.isInteger(p)||p===0||Math.abs(p)>64)fail("power",token);
    return poweredUnit(unit,p,true)??fail("power",token);
  }
  function readUnit(target=false){
    let unit=unitPart();
    while((op()==="*"||op()==="/")&&tokens[i+1]?.kind==="name"&&namedUnit(tokens[i+1].text)){
      const next=tokens[i+1],divide=op()==="/";
      // Explicit arithmetic with a named variable wins over a spaced compound unit.
      const joined=tokens[i].at+1===next.at&&["/","·","*"].includes(tokens[i].text);
      if(!target&&(!joined&&scope.has(next.text)||operation(tokens[i+2])==="("))break;
      tokens[i].role="join";tokens[i++].pretty=divide?"/":"·";
      const part=unitPart();
      unit=combineUnits(unit,part,divide,true)??fail("unit",next);
    }
    return unit;
  }

  function primary(depth:number):Quantity|undefined{
    check(depth);
    if(i>=end)fail("syntax");
    const token=tokens[i],operator=op();
    if(operator==="("){
      i++;
      const q=expression(depth+1);
      if(op()!==")")fail("syntax");
      i++;return q;
    }
    if(operator==="√"||operator==="∛"){
      science=true;i++;
      const q=primary(depth+1);
      mark=token;return q&&power(q,operator==="√"?0.5:1/3);
    }
    if(token.kind==="date"){
      const n=calendarDay(token.text);
      if(n===undefined)fail("date");
      i++;literal=i===end&&i===from+1;
      return {n,date:true};
    }
    if(token.kind==="number")return numberLiteral(token);
    if(token.kind!=="name")fail("syntax");
    i++;
    if(op()==="("&&(knownFunction(token.text)||!reference(token.text)))return functionCall(token,depth);
    return lookupName(token);
  }

  function numberLiteral(token:CalculationToken):Quantity{
    i++;mark=token;
    const digits=token.text.normalize("NFKC").replaceAll(",","").replace("−","-");
    const radix=/^0[xob]/i.test(digits);
    const notation=!radix&&digits.match(/^(.+)[eE]([+-]?\d+)$/);
    let n=finite(Number(digits));
    if(radix&&!Number.isSafeInteger(n))fail("integer",token);
    if(notation){
      science=true;
      if(n===0&&/[1-9]/.test(notation[1]))fail("range",token);
      // Only expand a standalone number. In 1 / 2e3 the exponent belongs to the divisor.
      const unit=namedUnit(word());
      if(token===tokens[from]&&(i===end||unit)&&
          arithmetic(Number(notation[1]),decimalPower(10,+notation[2]),"*")===n)
        token.pretty=notation[1]+" × 10"+superscript(+notation[2]);
    }
    return numberSuffix(token,n,!radix&&!notation);
  }

  function numberSuffix(token:CalculationToken,n:number,decimal:boolean):Quantity{
    const plain=decimal&&(i===from+1||i===from+2&&["-","+","¥"].includes(operation(tokens[from])));
    const suffix=word();
    if(suffix==="万"||suffix==="亿"||suffix==="折"){
      tokens[i++].role="postfix";
      if(suffix==="折"&&(n<0||n>100))fail("domain",token);
      n=finite(arithmetic(n,suffix==="万"?1e4:suffix==="亿"?1e8:n>10?0.01:0.1,"*"));
    }
    if(word()&&!namedUnit(word())&&word()!=="转"&&word()!=="to"&&!implicitName()&&!infixMod())fail("unit");
    literal=plain&&(!suffix||!!namedUnit(suffix));
    return {n};
  }

  function functionCall(token:CalculationToken,depth:number):Quantity|undefined{
    token.role="fn";science=true;i++;
    const args:Quantity[]=[],locations:CalculationToken[]=[],before=issues.length;
    if(op()!==")")for(;;){
      const start=i,arg=expression(depth+1);
      if(arg){args.push(arg);locations.push(termToken(start));}
      if(op()!==",")break;
      i++;
    }
    if(op()!==")")fail("syntax");
    i++;mark=token;
    if(issues.length!==before)return;
    try{return callFunction(token.text,args);}
    catch(error){
      if(!(error instanceof ArithmeticError)||error.kind!=="dimension"||!isStatistic(token.text))throw error;
      reportUnits(args.map((value,index)=>({value,token:locations[index]})));
      return;
    }
  }

  function lookupName(token:CalculationToken){
    const previous=!scope.has(token.text)&&answerName(token.text);
    if(previous||scope.has(token.text)){
      if(previous){
        token.role="previous";
        if(!last)fail("missing",token);
      }
      const q=previous?last?.quantity:scope.get(token.text);
      if(!q)fail("waiting",token);
      if(q.science)science=true;
      return q;
    }
    const c=constant(token.text);
    if(!c)fail("missing",token);
    token.role="constant";science=true;
    const symbol=token.text==="pi"?"π":token.text==="g0"?"g₀":token.text==="c0"?"c₀":"";
    if(symbol&&!scope.has(symbol))token.pretty=symbol;
    return c;
  }

  // Powers associate to the right and bind more tightly than the leading sign.
  function factor(depth:number,allowUnit=true):Quantity|undefined{
    check(depth);
    const {negative,currency}=signPrefix(allowUnit);
    const start=i;
    let q=signedPower(depth,negative);
    if(!q)return;
    // Bind the unit to the entire signed value, including -10 °C and 10^8 m/s.
    if(allowUnit&&namedUnit(word())&&!(operation(tokens[i+1])==="("&&knownFunction(word()))){
      const single=tokens[start].kind==="number"&&i===start+1;
      let unit=readUnit();
      if(currency&&!isMoney(unit))fail("unit",mark);
      // (2.99 × 10⁸) km/h applies the conversion exactly once to the original number.
      const first=tokens[start];
      if(single&&first.pretty){
        if(tokens[i]?.kind==="number")delete first.pretty;
        else if(unit.scale!==1||unit.offset!==undefined)first.pretty="("+first.pretty+")";
      }
      science=true;q=withUnit(scalar(q),unit);
      // Treat descending mixed units as one signed operand: 2 × 1 h 30 min = 3 h.
      while(single&&tokens[i]?.kind==="number"){
        const next=primary(depth),part=readUnit();
        if(!next)return;
        const amount=withUnit(scalar(next),part);
        if(unit.offset!==undefined||part.offset!==undefined)fail("temperature",mark);
        q=add(q,amount,negative);
        if(part.scale>=unit.scale)fail("unit",mark);
        unit=part;literal=false;
      }
    }else if(currency)q=withUnit(scalar(q),yuan);
    if(i<end)literal=false;
    return q;
  }

  function signPrefix(allowUnit:boolean){
    let negative=false;
    while(op()==="+"||op()==="-"){if(op()==="-")negative=!negative;i++;}
    const currency=op()==="¥";
    if(currency){
      i++;
      if(op()==="-"||op()==="+"){if(op()==="-")negative=!negative;i++;}
      if(!allowUnit||tokens[i]?.kind!=="number")fail("syntax");
    }
    return {negative,currency};
  }

  function signedPower(depth:number,negative:boolean):Quantity|undefined{
    let q=primary(depth);
    if(!q)return;
    if(op()==="!"){mark=tokens[i++];q=factorial(q);science=true;literal=false;}
    if(tokens[i]?.kind==="power"||op()==="^"){
      const token=tokens[i++];
      const p=token.kind==="power"?{n:exponent(token.text)}:factor(depth+1,false);
      if(!p)return;
      mark=token;science=true;q=power(q,scalar(p));literal=false;
    }
    if(op()==="‰"||op()==="%"){
      const scale=op()==="‰"?1000:100;
      mark=tokens[i++];q=multiply(q,{n:scale},true);literal=false;
      if(scale===1000)science=true;
    }
    if(negative){
      if(q.date)fail("date");
      q={...q,n:-q.n};
    }
    return q;
  }
  // Resume at an independent operand without substituting a value for a failed one.
  // A closing bracket or comma belongs to the caller.
  function operand(depth:number){
    try{
      const q=factor(depth);
      if(q)return q;
    }catch(error){report(error);}
    while(i<end&&!["+","-","*","/",")",","].includes(op()))i++;
  }
  function product(depth:number){
    let q=operand(depth);
    while(i<end){
      const operator=op(),token=tokens[i],divide=operator==="/",mod=infixMod();
      if(operator==="*"||divide||mod){
        if(mod)token.role="infix";
        i++;
      }else if(operator==="("||operator==="√"||operator==="∛"||implicitName()||
          token.kind==="number"&&operation(tokens[i-1])===")"){
        // An implicit product has exactly the same precedence as the printed ×.
        token.implicit=true;
      }else break;
      const start=tokens[i],right=operand(depth);
      if(!q||!right){
        if((divide||mod)&&right?.n===0&&!right.date)issues.push({kind:"zero",token:start});
        q=undefined;continue;
      }
      mark=(divide||mod)&&right.n===0?start:token;
      try{q=mod?callFunction("mod",[q,right]):multiply(q,right,divide);}
      catch(error){report(error);q=undefined;}
    }
    return q;
  }
  function sum(depth:number){
    const before=issues.length;
    let start=i,q=product(depth),left=termToken(start);
    let conflict:Term[]|undefined;
    while(op()==="+"||op()==="-"){
      const minus=op()==="-",token=tokens[i++];
      start=i;
      const right=product(depth);
      if(!right)continue;
      if(conflict){
        conflict.push({value:right,token:termToken(start),minus});continue;
      }
      if(!q){q=right;left=termToken(start);continue;}
      try{
        if(!q.unit&&right.unit&&isMoney(right.unit))left=termToken(start);
        q=add(q,right,minus);
      }catch(error){
        if(error instanceof ArithmeticError&&error.kind==="dimension"){
          conflict=[{value:q,token:left},{value:right,token:termToken(start),minus}];
        }else{report(error,token);q=undefined;}
      }
    }
    if(conflict)reportUnits(conflict);
    return issues.length===before?q:undefined;
  }
  function termToken(start:number){
    const last=tokens[i-1];
    if(last?.role==="unit")return last;
    if(last?.kind==="power"&&tokens[i-2]?.role==="unit")return last;
    while(start<i-1&&["+","-","("].includes(operation(tokens[start])))start++;
    return tokens[start];
  }
  function expression(depth:number){
    let q=sum(depth);
    if(word()==="转"||word()==="to"||op()==="→"){
      tokens[i++].role="conversion";
      try{
        const radix=radices.get(word());
        if(radix){
          mark=tokens[i++];mark.role="conversion";if(q)q=baseConversion(q,radix);
        }else{
          const target=readUnit(true);
          if(q)q=convert(q,target);
        }
      }catch(error){
        report(error);
        while(i<end&&op()!==")"&&op()!==",")i++;
        return;
      }
    }
    return q;
  }
  try{
    let q=expression(0);
    if(i!==end)fail("syntax");
    if(q){
      if(science&&!q.science)q={...q,science:true};
      // A literal assignment already displays its value in the input column.
      const result=name&&literal?undefined:displayQuantity(q);
      return {...row,name,value:q.n,quantity:q,result};
    }
  }catch(error){issues.push(asIssue(error,mark));}
  // Show each location once. A direct error takes precedence over waiting for another row.
  const unique=issues.sort((a,b)=>Number(a.kind==="waiting")-Number(b.kind==="waiting")||
    (a.token?.at??0)-(b.token?.at??0)).filter((issue,j)=>!j||issue.token!==issues[j-1].token);
  for(const issue of unique)if(issue.token&&issue.kind!=="waiting")issue.token.invalid=true;
  return {...row,name,issues:unique,issue:unique[0]};
}
export function calculate(source:string,previous:readonly CalculationRow[]=[]):CalculationRow[]{
  const scope=new Map<string,Quantity|undefined>(),changed=new Set<string>();
  let last:CalculationRow|undefined,oldLast:CalculationRow|undefined;
  let start=0,namesChanged=false;
  return source.split("\n").map((text,i)=>{
    const old=previous[i];
    // Reuse the original tokens and result only while all of the row's inputs still agree.
    // A new name can change how an unspaced x, πr or a conversion is interpreted.
    const reuse=old?.text===text&&!(namesChanged&&/[转xXｘＸπ₀]|\b(?:pi|c0|g0)\b/.test(text))&&
      !old.tokens.some(t=>t.kind==="name"&&(changed.has(t.text)||last?.tokens!==oldLast?.tokens&&t.role==="previous"));
    const row=reuse?(old.start===start?old:{...old,start}):line(text,start,scope,last);
    if(row.quantity||row.issue)last=row;
    if(old?.quantity||old?.issue)oldLast=old;
    if(previous.length){
      if(old?.name!==row.name){
        namesChanged=true;
        if(old?.name)changed.add(old.name);
      }
      if(row.name){
        // A later assignment can hide a changed definition, ending its effect here.
        if(old?.name===row.name&&old.value===row.value&&
          old.quantity?.unit?.symbol===row.quantity?.unit?.symbol&&old.quantity?.unit?.scale===row.quantity?.unit?.scale&&
          old.quantity?.science===row.quantity?.science&&old.quantity?.date===row.quantity?.date&&
          old.quantity?.radix===row.quantity?.radix&&old.quantity?.digits===row.quantity?.digits)changed.delete(row.name);
        else changed.add(row.name);
      }
    }
    // A broken assignment must mask any previous value of the same name.
    if(row.name)scope.set(row.name,row.quantity);
    start+=text.length+1;
    return row;
  });
}
/** Walk upstream only on demand. Each lookup stops at the last definition before use. */
export function calculationTarget(rows:readonly CalculationRow[],index:number,position=0){
  let issue=rows[index]?.issues?.[position];
  while(issue?.kind==="waiting"){
    const source=issue.token;
    if(source?.role==="previous"){
      do{index--;}while(index>=0&&!rows[index].issue&&!rows[index].quantity);
    }else{
      do{index--;}while(index>=0&&rows[index].name!==source?.text);
    }
    issue=rows[index]?.issue;
  }
  const row=rows[index],token=issue?.token;
  if(!token)return;
  const start=row.start+token.at;
  return {index,start,end:start+token.text.length};
}
export function calculationCopy(row:CalculationRow){
  return row.result&&row.quantity?copyQuantity(row.result,row.quantity):"";
}
export function calculatedTSV(rows:readonly CalculationRow[]){
  if(rows.some(r=>r.issue))return "";
  return rows.filter(r=>r.result!==undefined).map(r=>(r.name??"")+"\t"+calculationCopy(r)).join("\n");
}
export function calculationSummary(row:CalculationRow,english=false){
  const {issue,issues}=row;
  if(!issue)return "";
  if(!issues||issues.length===1)return calculationMessage(issue,english);
  const count=issues.length;
  if(issues.every(i=>i.kind==="dimension")){
    if(count===2&&issue.detail&&issue.detail===issues[1].detail)return calculationMessage(issue,english);
    return count+(english?" conflicting units":" 项单位冲突");
  }
  if(issues.every(i=>i.kind==="missing"))return count+(english?" undefined names":" 处未定义");
  if(issues.every(i=>i.kind==="waiting"))return count+(english?" pending":" 项待计算");
  return count+(english?" issues":" 处问题");
}
const calculationMessages={
  zero:["除数不能为零","Cannot divide by zero"],
  range:["数值超出范围","Number out of range"],
  unit:["请检查单位","Check the unit"],
  power:["请检查单位指数","Check the unit power"],
  date:["请检查日期或天数","Check the date or days"],
  temperature:["请检查温度运算","Check the temperature"],
  domain:["超出函数定义域","Outside the domain"],
  integer:["请检查整数范围","Check the integer"],
  args:["请检查函数参数","Check the arguments"],
  function:["未知函数","Unknown function"],
  depth:["括号嵌套过深","Too many nested brackets"],
  syntax:["请检查算式","Check the expression"],
} as const;

export function calculationMessage(issue:CalculationIssue,english=false){
  const name=issue.token?.text??"";
  switch(issue.kind){
    case "missing":
      if(issue.token?.role==="previous")return english?"No previous result":"上方还没有结果";
      return english?"Define “"+name+"” first":"请先定义「"+name+"」";
    case "waiting":return english?"Waiting for “"+name+"”":"等待「"+name+"」";
    case "dimension":return english?"Incompatible units":issue.detail??"单位不匹配";
    default:return calculationMessages[issue.kind]?.[english?1:0];
  }
}
