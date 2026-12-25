/** Per-card arithmetic. Only earlier definitions are in scope. No script or host bindings. */
export type CalculationToken=Readonly<{kind:"name"|"number"|"op"|"invalid"|"comment";text:string;at:number}>;
export type CalculationIssue=Readonly<{kind:"missing"|"waiting"|"syntax"|"zero"|"range"|"depth";token?:CalculationToken}>;
export type CalculationRow=Readonly<{
  text:string;start:number;tokens:readonly CalculationToken[];name?:string;value?:number;
  result?:string;issue?:CalculationIssue;
}>;

const operators:Record<string,string>={"×":"*","÷":"/","−":"-","＋":"+","－":"-","＊":"*","／":"/","（":"(","）":")","＝":"="};
function scan(text:string):CalculationToken[]{
  const tokens:CalculationToken[]=[];
  for(const m of text.matchAll(/[#＃].*|[\p{L}_][\p{L}\p{M}\p{N}_]*|(?:\d+(?:\.\d*)?|\.\d+)|[()+\-*/=×÷−＋－＊／（）＝]|\S/gu)){
    const s=m[0];
    tokens.push({text:s,at:m.index,kind:/^[#＃]/.test(s)?"comment":/^[\p{L}_]/u.test(s)?"name":
      /^[\d.]/.test(s)&&s!=="."?"number":operators[s]||"()+-*/=".includes(s)?"op":"invalid"});
  }
  return tokens;
}
const format=new Intl.NumberFormat("en-US",{maximumFractionDigits:2});
export function resultText(value:number){
  const text=format.format(value);
  return text==="-0"?"0":text;
}
function line(text:string,start:number,scope:Map<string,number|undefined>):CalculationRow{
  const tokens=scan(text),row={text,start,tokens};
  const end=tokens.length-Number(tokens.at(-1)?.kind==="comment");
  if(!end)return row;
  let i=0;
  const op=()=>i<end&&tokens[i].kind==="op"?(operators[tokens[i].text]??tokens[i].text):"";
  const name=tokens[0].kind==="name"&&/^[=＝]$/.test(tokens[1]?.text)?tokens[0].text:undefined;
  if(name)i=2;
  // A literal assignment already displays its value in the input column.
  const literal=!!name&&tokens[end-1].kind==="number"&&(end===3||end===4&&["+","-"].includes(op()));
  function fail(kind:CalculationIssue["kind"],token=tokens[Math.min(i,end-1)]):never{
    throw {kind,token} satisfies CalculationIssue;
  }
  function finite(n:number,token:CalculationToken){
    if(!Number.isFinite(n))fail("range",token);
    return n;
  }
  function atom(depth:number):number{
    if(depth>64)fail("depth");
    let sign=1;
    while(op()==="+"||op()==="-"){if(op()==="-")sign=-sign;i++;}
    if(i>=end)fail("syntax");
    const token=tokens[i];
    if(op()==="("){
      i++;const n=sum(depth+1);
      if(op()!==")")fail("syntax");
      i++;return sign*n;
    }
    if(token.kind==="number"){i++;return sign*finite(Number(token.text),token);}
    if(token.kind!=="name")fail("syntax");
    const value=scope.get(token.text);
    if(value===undefined)fail(scope.has(token.text)?"waiting":"missing");
    i++;return sign*value;
  }
  function product(depth:number){
    let n=atom(depth);
    while(op()==="*"||op()==="/"){
      const divide=op()==="/",token=tokens[i++],right=atom(depth);
      if(divide&&right===0)fail("zero",token);
      n=finite(divide?n/right:n*right,token);
    }
    return n;
  }
  function sum(depth:number){
    let n=product(depth);
    while(op()==="+"||op()==="-"){
      const minus=op()==="-",token=tokens[i++],right=product(depth);
      n=finite(minus?n-right:n+right,token);
    }
    return n;
  }
  try{
    const value=sum(0);
    if(i!==end)fail("syntax");
    if(name)scope.set(name,value);
    return {...row,name,value,result:literal?undefined:resultText(value)};
  }catch(issue){
    if(issue instanceof Error)throw issue;
    // Invalidate even a previous definition of the same name. Never reuse a stale total.
    if(name)scope.set(name,undefined);
    return {...row,name,issue:issue as CalculationIssue};
  }
}
export function calculate(source:string):CalculationRow[]{
  const scope=new Map<string,number|undefined>();
  let start=0;
  return source.split("\n").map(text=>{
    const row=line(text,start,scope);start+=text.length+1;
    return row;
  });
}
export function calculatedTSV(rows:readonly CalculationRow[]){
  if(rows.some(r=>r.issue))return "";
  return rows.filter(r=>r.result!==undefined).map(r=>(r.name??"")+"\t"+r.result!.replaceAll(",","")).join("\n");
}
export function calculationMessage(issue:CalculationIssue,english=false){
  const name=issue.token?.text??"";
  switch(issue.kind){
    case "missing":return english?"Define “"+name+"” first":"请先定义「"+name+"」";
    case "waiting":return english?"Waiting for “"+name+"”":"等待「"+name+"」";
    case "zero":return english?"Cannot divide by zero":"除数不能为零";
    case "range":return english?"Number out of range":"数值超出范围";
    case "depth":return english?"Too many nested brackets":"括号嵌套过深";
    case "syntax":return english?"Check the expression":"请检查算式";
  }
}
