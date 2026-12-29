import {namedUnit,superscript} from "./calculator-units.ts";
import {multipleArguments} from "./calculator-math.ts";
import type {CalculationRow} from "./calculator.ts";

export type CalculationToken={
  kind:"name"|"number"|"date"|"power"|"op"|"invalid"|"comment";
  text:string;at:number;
  role?:"unit"|"join"|"fn"|"postfix"|"constant"|"conversion"|"previous"|"wrapper"|"infix";
  implicit?:boolean;
  pretty?:string;
  invalid?:true;
};

const operators:Record<string,string>={"×":"*","÷":"/","−":"-","＋":"+","－":"-","＊":"*","／":"/","（":"(","）":")","％":"%","＝":"=",
  "**":"^","＊＊":"^","＾":"^","，":",","！":"!","·":"*","->":"→","￥":"¥"};
const times=/[xXｘＸ]/;
export function operation(token:CalculationToken|undefined){
  if(token?.kind!=="op")return "";
  return times.test(token.text)?"*":operators[token.text]??token.text;
}
function endsValue(token:CalculationToken|undefined){
  return token?.kind==="number"||token?.kind==="date"||token?.kind==="name"||token?.kind==="power"||
    operation(token)===")"||operation(token)==="%"||operation(token)==="‰"||operation(token)==="!";
}
function tokenize(text:string,source=text){
  const tokens:CalculationToken[]=[],argumentsAt:boolean[]=[];
  // Keep UTF-16 offsets for the overlay. A comma in a multi-argument call separates operands.
  const pattern=/([#＃].*)|(\d{4}-\d{2}-\d{2}(?!\d))|(0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|(?:[\d０-９]{1,3}(?:[,，][\d０-９]{3})+|[\d０-９]+)(?:[.．][\d０-９]*)?(?:[EeＥｅ][+\-−＋－]?[\d０-９]+)?|[.．][\d０-９]+(?:[EeＥｅ][+\-−＋－]?[\d０-９]+)?)|([⁺⁻]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)|(°[CF]?|[℃℉]|[\p{L}_][\p{L}\p{M}\p{Nd}₀-₉_]*)|(\*\*|＊＊|->|[()+\-*/%=×÷−＋－＊／（）％＝^＾√∛！!·,，→‰¥￥])|\S/gu;
  for(const m of text.matchAll(pattern)){
    const raw=source.slice(m.index,m.index+m[0].length);
    if(m[3]&&argumentsAt.at(-1)&&/[,，]/.test(raw)){
      let at=m.index;
      for(const part of raw.split(/([,，])/)){
        tokens.push({text:part,at,kind:part===","||part==="，"?"op":"number"});
        at+=part.length;
      }
      continue;
    }
    if(/^[（(]$/.test(raw)){
      const fn=tokens.at(-1);
      argumentsAt.push(fn?.kind==="name"&&multipleArguments(fn.text));
    }
    if(/^[）)]$/.test(raw))argumentsAt.pop();
    tokens.push({text:raw,at:m.index,kind:m[1]?"comment":m[2]?"date":m[3]?"number":m[4]?"power":m[5]?"name":m[6]?"op":"invalid"});
  }
  return tokens;
}
// A name may contain digits or 转. Insert temporary token boundaries only in
// unit contexts, leaving a complete local name and the left of = untouched.
export function scan(text:string,scope:ReadonlyMap<string,unknown>){
  const tokens=tokenize(text);
  const cuts:number[]=[];
  for(const [i,token] of tokens.entries()){
    if(token.kind!=="name"||!i&&operation(tokens[1])==="=")continue;
    const word=token.text,previous=tokens[i-1];
    if(scope.has(word))continue;
    const to=word.lastIndexOf("转"),target=word.slice(to+1),left=to<0?word:word.slice(0,to);
    const convert=to>=0&&(to>0||endsValue(previous))&&
      (!target||namedUnit(left)||scope.has(left)||namedUnit(target)||target.endsWith("进制"));
    const prefix=convert?left:word;
    if(prefix.startsWith("π")&&scope.has(prefix.slice(1))&&!scope.has(prefix))cuts.push(token.at+1);
    if(previous?.kind==="number"&&/[\d０-９xXｘＸ]/.test(prefix)){
      splitUnits(token,prefix);
    }
    if(convert){
      if(to)cuts.push(token.at+to);
      if(target)cuts.push(token.at+to+1);
    }
  }
  if(!cuts.length)return multipliers(text,tokens,scope);
  let at=0,spaced="";
  for(const cut of cuts){spaced+=text.slice(at,cut)+" ";at=cut;}
  spaced+=text.slice(at);
  const result=multipliers(spaced,tokenize(spaced),scope);
  // Remove each inserted space from the subsequent UTF-16 offsets.
  let shift=0;
  for(const token of result){
    while(shift<cuts.length&&cuts[shift]+shift<token.at)shift++;
    token.at-=shift;
  }
  return result;

  function splitUnits(token:CalculationToken,prefix:string){
    // 1小时30分, 3cmx4cm. Lex the numbers again to include decimals and full-width digits.
    for(const part of prefix.matchAll(/[^\d０-９xXｘＸ]+/g)){
      const end=part.index+part[0].length;
      if(end<prefix.length&&(namedUnit(part[0])||part[0]==="mod"))cuts.push(token.at+end);
    }
  }
}

// A typed x can be a variable, part of a name or multiplication. Only split a
// compact name like aXb when its operands are known. An exact name wins.
function multipliers(text:string,tokens:CalculationToken[],scope:ReadonlyMap<string,unknown>){
  if(!times.test(text))return tokens;
  const operand=(s:string)=>scope.has(s)||/^[\d０-９]+$/.test(s);
  let chars:string[]|undefined;
  const mark=(at:number)=>{(chars??=text.split(""))[at]="×";};
  for(const [i,token] of tokens.entries()){
    if(token.kind!=="name"||!times.test(token.text))continue;
    const word=token.text,next=tokens[i+1];
    if(!i&&operation(next)==="="||operation(next)==="("&&/^(max|hex)$/i.test(word))continue;
    const prev=tokens[i-1];
    const leading=times.test(word[0])&&endsValue(prev)&&chars?.[prev.at+prev.text.length-1]!=="×";
    // A defined x in 2x+3 denotes a variable. The x in 2x3 or 2 x (3+4) is a multiplier.
    const tight=prev&&prev.at+prev.text.length===token.at;
    const following=next?.kind==="name"||next?.kind==="number"||["(","+","-","√","∛"].includes(operation(next));
    if(scope.has(word)&&(!leading||word.length>1||tight||!following))continue;
    const trailing=following&&times.test(word.at(-1)!)&&scope.has(word.slice(0,-1));
    if(leading&&(word.length>1||following))mark(token.at);
    if(trailing&&word.length>1)mark(token.at+word.length-1);
    const from=Number(leading),body=word.slice(from,word.length-Number(trailing));
    if(scope.has(body)||body.length<3)continue;
    markFactors(body,token.at+from);
  }
  // Lex again to keep decimals and grouped amounts intact (e.g. 3x1,200.50).
  return chars?tokenize(chars.join(""),text):tokens;

  function markFactors(body:string,start:number){
    // A single-case separator can preserve the x in names such as maxXtaxRate.
    for(const separator of [times,/[XＸ]/,/[xｘ]/]){
      const parts=body.split(separator);
      if(parts.length<2||!parts.every(operand))continue;
      let at=start;
      for(const part of parts.slice(0,-1)){at+=part.length;mark(at++);}
      break;
    }
  }
}


function displayToken(token:CalculationToken,op:string){
  return token.pretty??(op==="*"?"×":op==="/"?"÷":op==="-"?"−":op||token.text);
}

/** Normalize on line break or commit. Never change spelling inside a name or a comment. */
export function formatCalculationLine(row:CalculationRow){
  if(row.issues?.some(issue=>issue.kind==="syntax")||row.tokens.some(t=>t.kind==="invalid"))return row.text;
  const tokens=row.tokens;
  let result="",tight=false;
  for(let i=0;i<tokens.length;i++){
    const token=tokens[i],previous=tokens[i-1];
    if(token.role==="wrapper")continue;
    if(token.kind==="comment"){
      if(!previous)return row.text;
      const gap=row.text.slice(previous.at+previous.text.length,token.at);
      return result+(gap||"  ")+token.text;
    }
    const op=operation(token);
    const sign=(op==="+"||op==="-")&&!endsValue(previous);
    if(op==="^"){
      const power=writtenPower(i);
      if(power){result+=power.symbol;i+=power.length;tight=false;continue;}
    }
    const suffix=token.kind==="power"||token.role==="join"||token.role==="postfix"||[")",",","%","‰","!","^"].includes(op);
    if(token.implicit)result+=" × ";
    else if(previous&&previous.role!=="wrapper"&&!tight&&!suffix)result+=" ";
    if(isSimpleRoot(i)){
      result+=(token.text==="sqrt"?"√":"∛")+tokens[i+2].text;
      i+=3;tight=false;continue;
    }
    result+=displayToken(token,op);
    tight=sign||["(","^","√","∛","¥"].includes(op)||token.role==="join"||token.role==="fn";
  }
  return result||row.text;

  function writtenPower(i:number){
    const previous=tokens[i-1],next=tokens[i+1];
    const signed=operation(next)==="-"||operation(next)==="+";
    const digits=tokens[i+1+Number(signed)],after=tokens[i+2+Number(signed)];
    if(digits?.kind==="number"&&/^\d{1,5}$/.test(digits.text)&&operation(after)!=="^"&&
       !["!","%","‰"].includes(operation(after))&&after?.kind!=="power"&&after?.role!=="postfix"&&previous?.kind!=="power"){
      return {symbol:superscript((operation(next)==="-"?"-":"")+digits.text),length:1+Number(signed)};
    }
  }

  function isSimpleRoot(i:number){
    const token=tokens[i],next=tokens[i+1];
    return token.role==="fn"&&(token.text==="sqrt"||token.text==="cbrt")&&operation(next)==="("&&
       tokens[i+2]?.kind==="number"&&operation(tokens[i+3])===")";
  }
}
