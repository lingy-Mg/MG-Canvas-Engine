/** Per-card arithmetic. Only earlier definitions are in scope. No script or host bindings. */
export type CalculationToken=Readonly<{kind:"name"|"number"|"op"|"invalid"|"comment";text:string;at:number}>;
export type CalculationIssue=Readonly<{kind:"missing"|"waiting"|"syntax"|"zero"|"range"|"depth";token?:CalculationToken}>;
export type CalculationRow=Readonly<{
  text:string;start:number;tokens:readonly CalculationToken[];name?:string;value?:number;
  result?:string;issue?:CalculationIssue;
}>;

const operators:Record<string,string>={"×":"*","÷":"/","−":"-","＋":"+","－":"-","＊":"*","／":"/","（":"(","）":")","＝":"=","％":"%"};
const times=/[xXｘＸ]/;
function operation(token:CalculationToken|undefined){
  if(token?.kind!=="op")return "";
  return times.test(token.text)?"*":operators[token.text]??token.text;
}
function endsValue(token:CalculationToken|undefined){
  return token?.kind==="number"||token?.kind==="name"||operation(token)===")"||operation(token)==="%";
}
function tokenize(text:string,source=text):CalculationToken[]{
  const tokens:CalculationToken[]=[];
  // Accept grouping only in threes. Keep the exact typed characters and UTF-16 offsets.
  const pattern=/([#＃].*)|([\p{L}_][\p{L}\p{M}\p{N}_]*)|((?:[\d０-９]{1,3}(?:[,，][\d０-９]{3})+|[\d０-９]+)(?:[.．][\d０-９]*)?|[.．][\d０-９]+)|([()+\-*/%=×÷−＋－＊／（）％＝])|\S/gu;
  for(const m of text.matchAll(pattern)){
    tokens.push({text:source.slice(m.index,m.index+m[0].length),at:m.index,kind:m[1]?"comment":m[2]?"name":m[3]?"number":m[4]?"op":"invalid"});
  }
  return tokens;
}
// A typed x can be a variable, part of a name or multiplication. Only split a
// compact name like aXb when its operands are known. An exact name wins.
function scan(text:string,scope:ReadonlyMap<string,number|undefined>){
  const tokens=tokenize(text);
  if(!times.test(text))return tokens;
  const operand=(s:string)=>scope.has(s)||/^[\d０-９]+$/.test(s);
  let chars:string[]|undefined;
  const mark=(at:number)=>{(chars??=text.split(""))[at]="×";};
  for(const [i,token] of tokens.entries()){
    if(token.kind!=="name"||!times.test(token.text))continue;
    const word=token.text,next=tokens[i+1];
    if(!i&&operation(next)==="=")continue;
    const prev=tokens[i-1];
    const leading=times.test(word[0])&&endsValue(prev)&&chars?.[prev.at+prev.text.length-1]!=="×";
    if(!leading&&scope.has(word))continue;
    const following=next?.kind==="name"||next?.kind==="number"||["(","+","-"].includes(operation(next));
    const trailing=following&&times.test(word.at(-1)!)&&scope.has(word.slice(0,-1));
    if(leading&&(word.length>1||following))mark(token.at);
    if(trailing&&word.length>1)mark(token.at+word.length-1);
    const from=Number(leading),body=word.slice(from,word.length-Number(trailing));
    if(scope.has(body)||body.length<3)continue;
    // A single-case separator can preserve the x in names such as maxXtaxRate.
    for(const separator of [times,/[XＸ]/,/[xｘ]/]){
      const parts=body.split(separator);
      if(parts.length<2||!parts.every(operand))continue;
      let at=token.at+from;
      for(const part of parts.slice(0,-1)){at+=part.length;mark(at++);}
      break;
    }
  }
  // Lex again to keep decimals and grouped amounts intact (e.g. 3x1,200.50).
  return chars?tokenize(chars.join(""),text):tokens;
}

/** Format a completed line only. Keep authored names, numbers and comments verbatim. */
export function formatCalculationLine(row:CalculationRow){
  if(row.issue?.kind==="syntax"||row.tokens.some(t=>t.kind==="invalid"))return row.text;
  let result="",tight=false,previous:CalculationToken|undefined;
  for(const token of row.tokens){
    if(token.kind==="comment"){
      if(!previous)return row.text;
      const gap=row.text.slice(previous.at+previous.text.length,token.at);
      return result+(gap||"  ")+token.text;
    }
    const op=operation(token);
    const sign=(op==="+"||op==="-")&&!endsValue(previous);
    if(previous&&!tight&&op!==")"&&op!=="%")result+=" ";
    result+=op==="*"?"×":op==="/"?"÷":op==="-"?"−":op||token.text;
    tight=sign||op==="(";
    previous=token;
  }
  return previous?result:row.text;
}
const format=new Intl.NumberFormat("en-US",{maximumFractionDigits:2});
export function resultText(value:number){
  const text=format.format(value);
  return text==="-0"?"0":text;
}
function line(text:string,start:number,scope:Map<string,number|undefined>):CalculationRow{
  const tokens=scan(text,scope),row={text,start,tokens};
  const end=tokens.length-Number(tokens.at(-1)?.kind==="comment");
  if(!end)return row;
  let i=0;
  const op=()=>i<end?operation(tokens[i]):"";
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
    if(token.kind==="number"){
      i++;
      const digits=token.text.normalize("NFKC").replaceAll(",","");
      return sign*finite(Number(digits),token);
    }
    if(token.kind!=="name")fail("syntax");
    const value=scope.get(token.text);
    if(value===undefined)fail(scope.has(token.text)?"waiting":"missing");
    i++;return sign*value;
  }
  // A postfix percentage is a ratio. It applies to a single operand or a parenthesized sum.
  function factor(depth:number){
    const value=atom(depth);
    if(op()!=="%")return value;
    i++;return value/100;
  }
  function product(depth:number){
    let n=factor(depth);
    while(op()==="*"||op()==="/"){
      const divide=op()==="/",token=tokens[i++],operand=tokens[i],right=factor(depth);
      if(divide&&right===0)fail("zero",operand);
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
    return {...row,name,value,result:literal?undefined:resultText(value)};
  }catch(issue){
    if(issue instanceof Error)throw issue;
    return {...row,name,issue:issue as CalculationIssue};
  }
}
export function calculate(source:string,previous:readonly CalculationRow[]=[]):CalculationRow[]{
  const scope=new Map<string,number|undefined>(),changed=new Set<string>();
  let start=0,namesChanged=false;
  return source.split("\n").map((text,i)=>{
    const old=previous[i];
    // Reuse the original tokens and result only while all of the row's inputs still agree.
    // A newly defined name may change how an unspaced x is interpreted.
    const reuse=old?.text===text&&!(namesChanged&&times.test(text))&&!old.tokens.some(t=>t.kind==="name"&&changed.has(t.text));
    const row=reuse?(old.start===start?old:{...old,start}):line(text,start,scope);
    if(previous.length){
      if(old?.name!==row.name){
        namesChanged=true;
        if(old?.name)changed.add(old.name);
      }
      if(row.name){
        // A later assignment can hide a changed definition, ending its effect here.
        if(old?.name===row.name&&old.value===row.value)changed.delete(row.name);
        else changed.add(row.name);
      }
    }
    // A broken assignment must mask any previous value of the same name.
    if(row.name)scope.set(row.name,row.value);
    start+=text.length+1;
    return row;
  });
}
/** Walk upstream only on demand. Each lookup stops at the last definition before use. */
export function calculationTarget(rows:readonly CalculationRow[],index:number){
  while(rows[index]?.issue?.kind==="waiting"){
    const name=rows[index].issue!.token?.text;
    do{index--;}while(index>=0&&rows[index].name!==name);
  }
  const row=rows[index],token=row?.issue?.token;
  if(!token)return;
  const start=row.start+token.at;
  return {index,start,end:start+token.text.length};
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
