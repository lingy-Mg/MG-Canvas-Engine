import {sceneBuilder} from "../../skills/mg-canvas-diagrams/examples/native-scene.mjs";

export function counter(){
  const {operations,part,path,box,line,ellipse,label,control,aliases}=sceneBuilder();
  const dark="#142128",paper="#203139",grey="#AEC5CA",white="#F6F6EF",mint="#9BE6C6",orange="#FFAA67";
  part("sign",0,0,()=>{
    box(0,0,1080,620,dark);
    // A shipping carton is made of native polygons and can be unpacked in the editor.
    path([40,38,70,23,100,38,70,53],orange);
    path([40,38,70,53,70,87,40,72],"#E3864A");
    path([70,53,100,38,100,72,70,87],"#FC9959");
    path([52,32,60,28,90,43,90,58,82,62,82,47],"#FFE0A2");
    line(47,61,59,67,white,3);line(47,67,55,71,white,2);
    label("title",123,15,270,"打包计价",32,white,700);
    label("intro",125,77,467,"两笔订单独立计数，共用同一套计价规则",16,grey);
    label("brand",657,39,380,"PARCEL    /    双台试算",18,mint,600,"right");
    label("footnote",47,567,974,"点橙色按钮加购。下拉框只改本单价格，重置后恢复设定单价。",16,grey);
  });
  part("receipt",25,120,()=>{
    box(0,0,503,418,paper);
    box(0,0,503,4,mint);
    label("qtyLabel",31,30,105,"已选数量",17,grey);
    label("dueLabel",227,30,240,"应付金额",17,grey,500,"right");
    label("quantity",30,69,137,"0 件",36,white,700);
    label("due",180,69,289,"¥ 0.00",36,mint,700,"right");
    box(31,134,440,1,"#3A535C");
    label("details",31,233,438,"原价 ¥ 0.00      已省 ¥ 0.00",16,grey);
    ellipse(0,290,10,10,dark);ellipse(503,290,10,10,dark);
    for(let x=24;x<478;x+=16)line(x,290,x+7,290,"#66838B",1.5);
  });
  control("price",45,281,224,52,"单价","select",{value:"default",options:["default","12","18","24"],
    settings:{labels:["按设定单价","¥ 12 / 件","¥ 18 / 件","¥ 24 / 件"],required:true}});
  control("member",296,281,207,52,"会员九折","switch",{value:"false"});
  control("less",45,448,127,61,"减 1 件","button",{settings:{variant:"outline"}},white);
  control("clear",371,448,132,61,"重置","button",{settings:{variant:"outline"}},grey);
  operations.push({op:"setModule",name:"计价规则",source:[
    "fn payable(sum,vip) = pick(vip,round(sum * 90) / 100,sum)",
    'fn money(n) = concat("¥ ",fixed(n,2))',
    'fn receipt(unit,gross,net) = concat("单价 ",money(unit),"    原价 ",money(gross),"    已省 ",money(gross-net))'
  ].join("\n")});
  const script=[
    "app(reset=clear)",
    'use library("计价规则")',
    "state count = 0",
    "state unit = param.price",
    'state vip = member.value == "true"',
    "",
    "on press {",
    '  require(param.step > 0 && param.step % 1 == 0,"件数应为正整数")',
    '  require(unit >= 0,"单价不能为负数")',
    "  set count = count + param.step",
    "}",
    "on less { set count = max(0,count - 1) }",
    "on price {",
    '  if event.value == "default" { set unit = param.price }',
    "  else { set unit = number(event.value) }",
    "}",
    'on member { set vip = event.value == "true" }',
    "",
    "let gross = count * unit",
    "let net = payable(gross,vip)",
    'frame.text(quantity,concat(count," 件"))',
    "frame.text(due,money(net))",
    "frame.text(details,receipt(unit,gross,net))",
    "frame.disabled(less,count == 0)"
  ].join("\n");
  control("counter",184,448,175,61,"加 {param.step} 件","button",{command:"script",script,parameters:{step:1,price:12},
    aliases:aliases("quantity","due","details","price","member","less","clear")},orange);
  operations.push({op:"defineComponent",id:"counter",name:"计价器",labels:{step:"每次增加数量",price:"单价"}},
    {op:"insertComponent",name:"计价器",newId:"counterB",x:711,y:448,parameters:{step:3},linked:true});
  const trials=[{op:"previewScript",id:"counter",checksOnly:true,steps:[
    {event:"press",expect:{state:{count:1},objects:{due:{text:"¥ 12.00"}}}},
    {event:"price",value:"18",expect:{state:{unit:18},objects:{due:{text:"¥ 18.00"}}}},
    {event:"member",value:"true",expect:{objects:{due:{text:"¥ 16.20"}}}},
    {event:"less",expect:{state:{count:0},objects:{less:{disabled:true},due:{text:"¥ 0.00"}}}},
    {event:"reset",expect:{state:{unit:12,vip:false}}}
  ]},{op:"previewScript",id:"counterB",checksOnly:true,steps:[
    {event:"press",expect:{state:{count:3},objects:{"@due":{text:"¥ 36.00"}}}},
    {event:"press",expect:{state:{count:6},objects:{"@due":{text:"¥ 72.00"}}}},
    {event:"@member",value:"true",expect:{objects:{"@due":{text:"¥ 64.80"}}}},
    {event:"@less",expect:{state:{count:5},objects:{"@due":{text:"¥ 54.00"}}}},
    {event:"reset",expect:{state:{count:0},objects:{"@due":{text:"¥ 0.00"}}}}
  ]}];
  return {operations,trials};
}
