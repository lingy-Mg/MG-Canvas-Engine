import type {PrototypeShape} from "./prototype-shapes.ts";

type Options=Partial<Omit<PrototypeShape,"kind"|"category"|"label"|"keywords"|"width"|"height">>;
function family(category:string,keywords:string,width:number,height:number,base:Options={}){
  return (label:string,options:Options={},w=width,h=height):PrototypeShape=>
    ({kind:"prototype",category,label,keywords,width:w,height:h,mode:"rectangle",...base,...options});
}
const rect=family("矩形","rectangle box",160,88);
const circle=family("圆形与胶囊","circle round 圆",88,88,{mode:"circle"});
const pill=family("圆形与胶囊","capsule pill button 按钮",144,48,{mode:"capsule"});
const triangle=family("三角形","triangle",120,104,{mode:"triangle"});
const polygon=family("多边形","polygon",112,112);
const symbol=family("符号","symbol",104,104);
const line=family("线条与箭头","line 分隔线",168,24,{mode:"solid"});
const arrow=family("线条与箭头","arrow line",168,24,{mode:"solid",arrow:"end"});
const dashed={paint:"dash"} as const,filled={paint:"filled"} as const;

// Normalize the sampled bounds as well as the radius so the actual vertices
// reach every edge of the sizing preview, including for odd-sided polygons.
function radial(sides:number,inner=1){
  const count=inner===1?sides:sides*2;
  const vertices=Array.from({length:count},(_,i)=>{
    const angle=(i+(count%4===0&&inner===1?.5:0))*2*Math.PI/count,r=i%2?inner:1;
    return [r*Math.sin(angle),-r*Math.cos(angle)];
  });
  const axis=(i:number)=>{
    const values=vertices.map(p=>p[i]),min=Math.min(...values),span=Math.max(...values)-min;
    return (n:number)=>Math.round(1000*(n-min)/span)/10;
  };
  const x=axis(0),y=axis(1);
  return vertices.map(([a,b])=>[x(a),y(b)] as const);
}

export const prototypeShapes:readonly PrototypeShape[]=[
  rect("实线矩形",{paint:"tint"}),rect("虚线矩形",dashed),rect("实心矩形",filled),rect("空心矩形"),
  rect("圆角矩形",{radius:14}),rect("虚线圆角矩形",{radius:14,...dashed}),rect("实心圆角矩形",{radius:14,...filled}),rect("正方形",{square:true},96,96),
  circle("圆形"),circle("虚线圆形",dashed),circle("实心圆形",filled),circle("椭圆形",{mode:"rectangle",ellipse:true},144,80),
  pill("胶囊"),pill("虚线胶囊",dashed),pill("实心胶囊",filled),pill("竖向胶囊",{},48,144),
  triangle("三角形"),triangle("虚线三角形",dashed),triangle("实心三角形",filled),
  triangle("直角三角形",{points:[[0,0],[100,100],[0,100]]}),
  triangle("倒三角形",{points:[[0,0],[100,0],[50,100]]}),
  triangle("左三角形",{points:[[100,0],[100,100],[0,50]]},88,104),
  triangle("右三角形",{points:[[0,0],[100,50],[0,100]]},88,104),
  triangle("等腰三角形",{},96,144),
  polygon("任意多边形",{mode:"polygon",points:[[0,30],[60,0],[100,35],[74,100],[20,82]]}),
  polygon("菱形",{mode:"decision"},128,96),
  polygon("梯形",{points:[[20,0],[80,0],[100,100],[0,100]]},140,84),
  polygon("平行四边形",{points:[[20,0],[100,0],[80,100],[0,100]]},140,84),
  polygon("五边形",{points:radial(5)},114,108),polygon("六边形",{points:radial(6)},104,120),
  polygon("七边形",{points:radial(7)},114,111),polygon("八边形",{points:radial(8)}),
  symbol("五角星",{points:radial(5,.42)},112,106),symbol("实心五角星",{points:radial(5,.42),...filled},112,106),
  symbol("四角星",{points:radial(4,.34)}),symbol("星爆",{points:radial(12,.73)}),
  symbol("十字形",{points:[[33,0],[67,0],[67,33],[100,33],[100,67],[67,67],[67,100],[33,100],[33,67],[0,67],[0,33],[33,33]]}),
  symbol("对话框",{points:[[0,0],[100,0],[100,78],[38,78],[18,100],[18,78],[0,78]]},144,98),
  symbol("燕尾旗",{points:[[0,0],[100,0],[80,50],[100,100],[0,100]]},136,72),
  symbol("块箭头",{points:[[0,28],[62,28],[62,0],[100,50],[62,100],[62,72],[0,72]]},144,80),
  line("直线"),line("虚线",{mode:"dashed",pattern:"dashed"}),line("点线",{pattern:"dotted"}),line("点划线",{pattern:"dashDot"}),
  arrow("单向箭头"),arrow("虚线箭头",{pattern:"dashed"}),arrow("双向箭头",{arrow:"both"}),arrow("双向虚线箭头",{arrow:"both",pattern:"dashed"})
];
export const prototypeCategories=[...new Set(prototypeShapes.map(s=>s.category))];
