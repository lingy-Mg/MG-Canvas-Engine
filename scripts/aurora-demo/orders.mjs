// Two independent copies of the same small, untimed application.
import {mkdir,writeFile,readFile} from "node:fs/promises";
const output=new URL("../../dist/qa/native-launch/",import.meta.url);
await mkdir(output,{recursive:true});
const script=(await readFile(new URL("order.mgs",import.meta.url),"utf8")).trim();
const ops=[],trials=[];
const white="#F3F6FE",muted="#BACADC";
function create(value){ops.push({op:"create",value});}
function rect(id,x,y,w,h,fill){
  create({id,kind:"path",at:{x,y},vertices:[{x:0,y:0},{x:w,y:0},{x:w,y:h},{x:0,y:h}],closed:true,fill,stroke:fill,strokeWidth:.5});
}
function text(id,x,y,width,label,fontSize,color=white,fontWeight=500,align="left"){
  create({id,kind:"text",at:{x,y},width,height:Math.ceil(fontSize*1.55),heightMode:"fixed",text:label,
    fontSize,fontWeight,colorMode:"custom",color,align,rotation:0});
}
rect("sheet",0,0,1272,765,"#0B1523");
text("title",40,22,462,"门店订货    /    双店试算",29,white,700);
text("hint",528,32,704,"选择商品，调整订货量。提交后更新对应行，可一次撤销。",17,muted,500,"right");
for(const [key,x,name,accent,price,stock] of [
  ["a",24,"A    /    南岸店","#6AE4C1",120,8],["b",644,"B    /    北街店","#FFB379",150,5]
]){
  const aliases={},id=k=>key+k;
  const control=(k,left,y,width,height,label,kind,config={},fill)=>{
    ops.push({op:"control",id:id(k),x:x+left,y,width,height,label,config:{version:2,kind,...config}});
    if(fill)ops.push({op:"update",id:id(k),fields:{fill,stroke:fill}});
  };
  rect(id("card"),x,90,604,651,"#142537");
  rect(id("accent"),x,90,604,5,accent);
  text(id("store"),x+28,119,264,name,24,accent,700);
  text(id("status"),x+306,125,270,"试算中",17,muted,500,"right");
  control("product",18,177,307,59,"商品","select",{options:["台灯","书架"],value:"台灯",settings:{required:true}});
  control("member",339,177,236,59,"会员九折","switch",{value:"false"});
  rect(id("rule"),x+28,257,548,1,"#34465A");
  text(id("qLabel"),x+28,272,202,"订货数量",16,muted);
  text(id("pLabel"),x+316,272,260,"应付金额",16,muted,500,"right");
  control("minus",16,310,86,58,"− 1","button",{settings:{variant:"outline"}},accent);
  text(id("qty"),x+114,319,72,"1 件",25,white,700,"center");
  text(id("amount"),x+293,312,282,"¥ "+price+".00",36,white,700,"right");
  control("ratio",16,381,569,57,"额度占用","progress",{value:String(Math.round(100/stock)),settings:{variant:"segments"}},accent);
  control("clear",16,450,159,66,"重置试算","button",{settings:{variant:"outline"}},accent);
  control("submit",191,450,394,66,"提交订单","button",{},accent);
  text(id("title"),x+28,545,552,"商品报价与最近一次提交",16,muted);
  ops.push({op:"table",id:id("table"),x:x+28,y:587,width:548,rowHeights:[40,40,40],columnWeights:[1,1,1,1,1,1.35],
    cells:[["商品","单价","可订","数量","类型","应付金额"],["台灯",String(price),String(stock),"—","—","—"],["书架","260","3","—","—","—"]]});
  for(const k of ["product","member","minus","clear","submit","ratio","qty","amount","status"])aliases[k]={id:id(k)};
  for(const row of [1,2])["price","capacity","qtyOut","offerOut","amountOut"].forEach((k,i)=>{
    aliases[k+(row===1?"":"B")]={id:id("table"),row,col:i+1};
  });
  control("plus",198,310,82,58,"+ 1","button",{aliases,command:"script",script},accent);
  trials.push({op:"previewScript",id:id("plus"),watch:["amount","submit"],steps:[
    {event:"press",expect:{state:{units:2},objects:{amount:{text:"¥ "+price*2+".00"}}}},
    {event:"member",value:"true",expect:{state:{rebate:true}}},
    {event:"product",value:"书架",expect:{state:{units:1},objects:{amount:{text:"¥ 234.00"}}}},
    {event:"submit",expect:{state:{posted:true},plannedWrites:3}},
    {event:"reset",expect:{state:{units:1,rebate:false,posted:false}}}
  ]});
}
await writeFile(new URL("orders.json",output),JSON.stringify([...ops,...trials]));
await writeFile(new URL("orders-replay.json",output),JSON.stringify(trials,null,2));
console.log(ops.length+" operations · "+trials.length+" applications");
