// Keep common decimal operations exact while their integer coefficients fit.
// Fall back to native arithmetic for long mantissas or widely separated orders.
// Do not round every result to a fixed precision or discard small differences.
function parts(value:number){
  if(Number.isSafeInteger(value))return {coefficient:value,order:0};
  const [digits,exponent="0"]=String(value).split("e");
  const dot=digits.indexOf(".");
  return {coefficient:Number(digits.replace(".","")),order:+exponent-(dot<0?0:digits.length-dot-1)};
}
function decimal(coefficient:number,order:number){
  return order?Number(coefficient+"e"+order):coefficient;
}
type Operator="+"|"*"|"/"|"%";
function apply(a:number,b:number,op:Operator){
  switch(op){
    case "+":return a+b;
    case "*":return a*b;
    case "/":return a/b;
    case "%":return a%b;
  }
}
export function arithmetic(a:number,b:number,op:Operator){
  if(!a||!b||Number.isInteger(a)&&Number.isInteger(b)||b===1&&(op==="*"||op==="/"))return apply(a,b,op);
  const left=parts(a),right=parts(b);
  if(op==="*"){
    const product=left.coefficient*right.coefficient;
    return Number.isSafeInteger(product)?decimal(product,left.order+right.order):a*b;
  }
  const order=Math.min(left.order,right.order);
  const x=left.coefficient*10**(left.order-order),y=right.coefficient*10**(right.order-order);
  if(Number.isSafeInteger(x)&&Number.isSafeInteger(y)){
    const n=apply(x,y,op);
    if(op==="/")return n;
    if(Number.isSafeInteger(n))return decimal(n,order);
  }
  return apply(a,b,op);
}

export function roundDecimal(value:number,digits:number){
  const [mantissa,order="0"]=String(Math.abs(value)).split("e");
  const shifted=Number(mantissa+"e"+(+order+digits));
  if(!Number.isFinite(shifted)||shifted>=Number.MAX_SAFE_INTEGER)return value;
  return decimal(Math.sign(value)*Math.round(shifted),-digits);
}

export function decimalPower(value:number,p:number){
  if(value===10&&Number.isInteger(p)&&Math.abs(p)<=324)return decimal(1,p);
  if(p===2)return arithmetic(value,value,"*");
  if(p===3)return arithmetic(arithmetic(value,value,"*"),value,"*");
  return Math.pow(value,p);
}
