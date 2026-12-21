import {basicWrites,pureFunctions} from "./interaction-script.ts";
import {catalog,isCreation,isQuery} from "./interaction-catalog.ts";
import type {Operation} from "./interaction-catalog.ts";
import {hostActions} from "./interaction-host.ts";

export type Signature={name:string;usage:string;help:string;code:string;extended:boolean;policy:string;field?:string};
const short:Record<string,[string,string?]>={
  "task.complete":["完成任务"],"task.reopen":["重开任务"],"task.toggle":["切换完成"],
  "task.status":["设置状态",'"active"'],"task.progress":["更新进度","50"],"task.shift":["整体改期","1"],
  "task.start":["设置开始日",'"2026-06-16"'],"task.end":["设置结束日",'"2026-06-17"'],
  "task.duration":["设置天数","2"],"task.owner":["设置负责人",'"林工"'],
  "content.set":["设置正文",'"完成"'],"content.append":["追加文字",'"已确认"'], "note.set":["设置备注",'"已复核"'],
  "cell.set":["写入单元格",'"已签收"'],"value.set":["设置控件值",'"待办"'],
  "field.set":["设置字段",'"owner", "林工"'], "style.set":["设置样式",'"fill", "#D8EFE9"']
};
const functions:Record<string,[string,string]>={
  number:["转为数值",'"12"'],concat:["拼接文字",'"进度 ", 50, "%"'],trim:["去掉首尾空白",'" 交付 "'],
  contains:["包含文字",'"已签收", "签收"'],length:["文本长度",'"交付"'],round:["取整","1.5"],
  min:["最小值","2, 4"],max:["最大值","2, 4"],clamp:["限制范围","75, 0, 100"],abs:["绝对值","-2"],
  coalesce:["首个非空值",'null, "待定"'],addDays:["增减日期",'"2026-06-16", 1'],daysBetween:["相隔天数",'"2026-06-16", "2026-06-17"']
};
const examples:Record<string,string|boolean|number>={
  标题:"复核",正文:"交付记录",x:200,y:160,dx:20,dy:40,宽:240,高:160,偏移:1,序号:1,行数:3,列数:2,行号:1,列号:1,
  标题列号:1,键列号:1,角度:30,段号:1,层级:"front",线型:"dashed",形状:"open",路线:"auto",哪端:"to",端口:"east",
  起点x:20,起点y:40,终点x:220,终点y:40,布局:"right",折叠:true,曲线:true,闭合:true,锁定:true,显示:true,
  主题名:"mint",外形:"capsule",间距:24,对齐:"center",宽度:160,高度:40,颜色:"#336699",排列:"left",开始日:"2026-06-16",
  类型:"checkbox",名称:"已确认",字段:"status",任务键:"note",样式:"bold",链接:"https://example.org",缩进大纲:"交付\n  复核",
  属性:"fontSize",值:16,关键词:"复核",内容:"签收",等于:"完成"
};
function sample(name:string,p:string,i:number){
  if(p.startsWith("@"))return i?"other":"target";
  if(p==="方向")return JSON.stringify(name==="link.arrow"?"end":name==="table.sort"?"asc":"left");
  if(name==="range.check"&&p==="类型")return '"required"';
  if(name==="ink.style"&&p==="宽度")return "3";
  return JSON.stringify(examples[p]??p);
}
/** Built once, only for the open editor. Names, parameters and permissions follow the interpreter. */
let directory:Signature[]|undefined;
export function signatures():readonly Signature[]{
  if(directory)return directory;
  const list:Signature[]=[];
  for(const name of [...Object.keys(basicWrites),"field.set","style.set"]){
    const [help,args]=short[name]??[name,"0"],code=name+"(target"+(args?", "+args:"")+")";
    list.push({name,help,usage:code,code,field:basicWrites[name],extended:false,policy:"写入字段"});
  }
  for(const name of pureFunctions){
    const [help,args]=functions[name]??[name,"1"],usage=name+"("+args+")";
    list.push({name,help,usage,code:"let result = "+usage,extended:false,policy:"计算值"});
  }
  const counter="state count = 0\non press { set count = count + 1 }\nframe.text(target, count)";
  const appExamples=[
    ["app","应用入口。可填总秒数和播放控件，也可以不计时",counter],
    ["state","实例状态。复位后重新取初值",counter],
    ["set","事件中修改状态",counter],
    ["fn","定义可复用的计算","fn double(x) = x * 2\nframe.text(target, double(3))"],
    ["action","定义可复用的动作","state count = 0\naction add(n) { set count = count + n }\non press { add(1) }\nframe.text(target, count)"],
    ["on","响应另一个控件。press 表示主按钮，reset 表示复位",'state note = ""\non other { set note = event.value }\nframe.text(target, note)'],
    ["save","仅按钮事件可显式写回。一次事件可一起撤销",'state count = 0\non press { set count = count + 1\n save(target.text, count) }\nframe.text(other, count)'],
    ["frame.disabled","临时停用事件控件","state busy = false\non other { set busy = true }\nframe.disabled(other, busy)"]
  ];
  for(const [name,help,body] of appExamples){
    const code="app()\n"+body;
    list.push({name,help,usage:code.split("\n").find(line=>line.includes(name))!.trim(),code,extended:true,policy:"应用脚本"});
  }
  const motion=[
    ["timeline","播放时间轴，可选 seek、reset、rate、loop 命名参数","frame.move(target, 40 * event.time, 0)"],
    ["frame.move","沿画布平移","frame.move(target, 40 * event.time, 0)"],
    ["frame.pose","单个对象位移、缩放、旋转","frame.pose(target, 0, -20, 1, 30)"],
    ["frame.group","以成员为轴心变换所在组","frame.group(target, 0, -20, 1, 30)"],
    ["frame.follow","跟随已变换的对象","frame.move(target, event.time, 0)\nframe.follow(other, target)"],
    ["frame.attach","把子件锚点对准主体挂点。缩放与角度后可附加一对子件锚点 X、Y","frame.move(target, event.time, 0)\nframe.attach(other, target, 0, 24, 1, 0, 12, 8)"],
    ["frame.visible","按条件显示对象或组","frame.visible(target, event.time > 1)"],
    ["frame.text","更新文字","frame.text(target, clock(event.time))"],
    ["frame.size","改变图形宽高","frame.size(target, 100, 50)"],
    ["frame.fill","调整颜色",'frame.fill(target, "#FF7639")'],
    ["frame.value","更新进度条百分比或展示值","frame.value(target, keys(event.time, 0, 0, 5, 100))"]
  ];
  for(const [name,help,body] of motion){
    const code="timeline(5)\n"+body;
    list.push({name,help,usage:name==="timeline"?"timeline(5)":body.split("\n").at(-1)!,code,extended:true,policy:"仅预览动画"});
  }
  for(const name of Object.keys(catalog) as Operation[]){
    if(name==="board.request")continue;
    const {params,result,help}=catalog[name],args=params.filter(p=>!p.endsWith("?")).map((p,i)=>sample(name,p,i));
    const usage=name+"("+params.join(", ")+")"+(result==="ref"?" → 引用":result==="value"?" → 值":"");
    const policy=isQuery(name)?"只读":isCreation(name)&&name!=="group.create"?"自动时须命名并复用":"手动确认";
    list.push({name,usage,help,code:(result==="void"?"":"let result = ")+name+"("+args.join(", ")+")",extended:true,policy});
  }
  for(const [key,[,help]] of Object.entries(hostActions)){
    if(key==="attachment.save")continue;
    const code="board.request("+JSON.stringify(key)+")";
    list.push({name:"board.request",usage:code,help,code,extended:true,policy:"单独确认"});
  }
  return directory=list;
}
