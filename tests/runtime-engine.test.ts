import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {mapReferences,type Interaction,type Reference} from "../core/interactions.ts";
import {type BoardDocument,type BoardObject} from "../core/document.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {EditorSession} from "../session/editor.ts";
import {captureClipboard,pasteClipboard,encodeClipboard,decodeClipboard} from "../features/clipboard.ts";
import {AssetVault} from "../features/image-assets.ts";
import {componentCode,componentSource} from "../features/component-code.ts";
import {contextFor,activateProgram} from "../features/interaction-programs.ts";
import {compileScript,renameScriptReference,runProgram} from "../features/interaction-script.ts";
import {prepareTimeline,timelineRoutes,timelineScript} from "../features/interaction-animation.ts";
import {lookup} from "../features/interaction-edits.ts";
import {mixed} from "./fixtures/mixed.ts";

const control=(id:string,config:Omit<Interaction,"version">):BoardObject=>({
  ...mixed.objects["shape-start"],id,label:id,interaction:{version:2,...config}
});
const report=decodeProject(readFileSync(new URL("../docs/fixtures/Interaction-Tasks.mgcanvas",import.meta.url),"utf8")).document.objects.report;
const objects:Record<string,BoardObject>={
  report,note:mixed.objects.note,
  qty:control("qty",{kind:"number",value:"2",min:1,max:40,step:1}),
  confirm:control("confirm",{kind:"button",settings:{confirm:"提交订单"}}),
  clear:control("clear",{kind:"button"}),
  discount:control("discount",{kind:"switch",value:"false"}),
  total:control("total",{kind:"display",value:"0"}),
  meter:control("meter",{kind:"progress",value:"0"}),
  rate:control("rate",{kind:"select",value:"1",options:["1","2","20"]}),
  seek:control("seek",{kind:"range",value:"2",min:2,max:12})
};
for(const key of ["qty","confirm","discount","note","total","meter","clear"]){
  const item=objects[key],id=key+"2";
  objects[id]={...item,id,...(item.kind==="text"?{text:id}:{label:id})};
}
const board:BoardDocument={schemaVersion:10,id:"appFixture",theme:"paper",objects,order:Object.keys(objects),assets:{}};
const aliases:Record<string,Reference>={
  qty:{id:"qty"},confirm:{id:"confirm"},clear:{id:"clear"},discount:{id:"discount"},
  label:{id:"note"},total:{id:"total"},meter:{id:"meter"},rate:{id:"rate"},seek:{id:"seek"},
  record:{id:"report",row:0,col:1}
};
const configured=(script:string):Interaction=>({version:2,kind:"button",command:"script",script,aliases,parameters:{price:4}});
const program=(c:Interaction)=>compileScript(c.script!,contextFor(c,lookup(board)),true);
const run=(script:string,allowed=(_id:string)=>true)=>{
  const c=configured(script);
  return prepareTimeline(board,c,structuredClone(program(c)),allowed);
};

const order=`// 单价由参数提供，输入和派生字段不改动工程
app(reset=clear)
state count = number(qty.value)
state status = record.text
state prev = ""
fn subtotal(n) = param.price * n
fn amount(n) = subtotal(n) * pick(discount.value == "true", 0.5, 1)
action add(n) { set count = count + n }
action change(n) { let oldCount = count
  add(n - oldCount)
  set prev = concat(event.source, " ", event.old)
}
on press { add(1) }
on qty { change(number(event.value)) }
on discount {}
on confirm { set status = "已下单"
  save(record.text, amount(count))
}
on reset { set status = "未提交" }
frame.value(total, concat("¥", amount(count)))
frame.disabled(confirm, count > 8)
frame.value(meter, 10 * count)
frame.text(label, status)`;

test("event state, live input projection, explicit save receipts and reset are isolated from document history",()=>{
  const before=JSON.stringify(board),p=run(order);
  assert.ok(timelineScript(configured(order))&&p.app&&p.duration===0);
  assert.deepEqual(timelineRoutes(configured(order)),{seek:undefined,reset:"clear",events:p.events});
  assert.equal(p.sample(0).displays.get("total"),"¥8");
  assert.equal(p.state.status,report.kind==="table"&&report.cells[0][1].text);
  p.dispatch("press");
  assert.equal(p.state.count,3);
  const event=p.dispatch("qty","5");
  assert.deepEqual(event.changes[0],{name:"count",from:3,to:5,line:8});
  assert.equal(p.state.prev,"qty 2");
  p.dispatch("discount","true");
  const frame=p.sample(0);
  assert.equal(frame.values.get("meter"),50);
  assert.equal(frame.objects.get("qty")?.interaction?.value,"5");
  assert.equal(frame.objects.get("total")?.interaction?.value,"¥10");
  assert.deepEqual(p.dispatch("confirm").writes,[{alias:"record",field:"text",value:"10"}]);
  assert.equal(p.state.status,"已下单");
  p.dispatch("qty","9");
  assert.equal(p.sample(0).objects.get("confirm")?.interaction?.disabled,true);
  assert.throws(()=>p.dispatch("confirm"),/不可用/);
  assert.throws(()=>p.dispatch("qty","0.5"),/步长/);
  assert.throws(()=>p.dispatch("discount","1"),/勾选/);
  assert.throws(()=>p.dispatch("missing"),/未声明/);
  assert.equal(p.trace.length,5);
  assert.equal(p.state.count,9);
  p.dispatch("reset");
  assert.deepEqual(p.state,{count:2,status:"未提交",prev:""});
  assert.deepEqual(p.inputs,{});
  assert.equal(p.sample(0).displays.get("total"),"¥8");
  assert.equal(JSON.stringify(board),before);
});

test("copying an app remaps control identity, while restore preserves only the selected instance",()=>{
  const c=configured(order),compiled=program(c);
  const source=prepareTimeline(board,c,compiled,()=>true);
  const copy=mapReferences(c,ref=>objects[ref.id+"2"]?{...ref,id:ref.id+"2"}:ref);
  const other=prepareTimeline(board,copy,compiled,()=>true);
  assert.equal(other.events.get("qty2"),"qty");
  assert.equal(other.events.has("qty"),false);
  source.dispatch("qty","5");
  other.dispatch("discount","true");
  assert.equal(other.sample(0).displays.get("total2"),"¥4");
  assert.equal(source.sample(0).displays.get("total"),"¥20");
  const refreshed=run(order);
  refreshed.restore(source.state,source.trace,source.inputs);
  assert.deepEqual(refreshed.sample(0),source.sample(0));
  assert.equal(refreshed.trace.length,1);
  for(let i=0;i<30;i++)refreshed.dispatch("press");
  assert.equal(refreshed.trace.length,20);
  assert.equal(source.state.count,5);
  assert.throws(()=>refreshed.restore({unknown:1}),/状态定义/);
  assert.throws(()=>refreshed.restore({...source.state,count:Infinity}),/数值/);
  assert.equal(refreshed.state.count,35);
  assert.ok(Object.isFrozen(refreshed.state)&&Object.isFrozen(refreshed.trace));
});

test("clipboard and project round trips keep app source and local routes but leave session state behind",()=>{
  const c=configured("app(reset=clear) state n=0 on qty { set n=number(event.value) } frame.text(label,n)");
  const owner=control("main",{...c,aliases:{qty:aliases.qty,clear:aliases.clear,label:aliases.label}});
  const seed={...board,objects:{main:owner,qty:objects.qty,clear:objects.clear,note:objects.note},order:["main","qty","clear","note"]};
  const e=new EditorSession(seed,{zoom:1,offset:{x:0,y:0}}),vault=new AssetVault();
  const packet=captureClipboard(e.doc,e.doc.order,vault)!;
  assert.ok(pasteClipboard(e,vault,decodeClipboard(encodeClipboard(packet))!));
  const copyId=e.selectedIds.find(id=>e.doc.objects[id].interaction?.script)!;
  const open=(doc:BoardDocument,id:string)=>{
    const config=doc.objects[id].interaction!;
    const compiled=compileScript(config.script!,contextFor(config,lookup(doc)),true);
    return prepareTimeline(doc,config,compiled,()=>true);
  };
  const copy=open(e.doc,copyId);
  copy.dispatch("qty","8");
  const projected=copy.sample(0).objects;
  assert.ok(e.selectedIds.includes(copy.reset!)&&e.selectedIds.every(id=>!seed.order.includes(id)));
  assert.ok(Array.from(projected.values()).some(item=>item.kind==="text"&&item.text==="8"));
  assert.ok(Array.from(projected.keys()).every(id=>e.selectedIds.includes(id)));
  const reopened=decodeProject(encodeProject(e.doc,vault)).document;
  assert.equal(reopened.objects[copyId].interaction?.script,c.script);
  assert.deepEqual(open(reopened,copyId).events,copy.events);
  assert.equal(open(reopened,copyId).state.n,0);
  assert.deepEqual(open(reopened,"main").events,new Map([["qty","qty"]]));
});

test("named transport inputs are session-local, /timeline/ remains stateless and time sampling cannot replay events",()=>{
  const code=`app(10, loop=discount, rate=rate, seek=seek, reset=clear)
state started = 0
on press { set started = event.time }
on confirm { set started = event.time }
frame.disabled(confirm,event.playing)
frame.text(label,clock(event.time-started))`;
  const p=run(code);
  assert.deepEqual(timelineRoutes(configured(code)).events,p.events);
  p.dispatch("rate","2");p.dispatch("discount","true");p.dispatch("press","",3);
  assert.equal(p.speed,2);assert.ok(p.repeat);
  assert.throws(()=>p.dispatch("rate","20"),/倍速/);
  assert.throws(()=>p.dispatch("confirm","",5,true),/不可用/);
  const at=p.sample(5).objects.get("note");
  assert.ok(at?.kind==="text"&&at.text==="+00:02.0");
  assert.equal(p.sample(5).objects.get("seek")?.interaction?.value,"7");
  assert.deepEqual(p.sample(5),p.sample(5));
  assert.equal(p.trace.length,3);
  p.dispatch("reset","",6);
  assert.deepEqual(p.state,{started:0});assert.equal(p.speed,1);assert.ok(!p.repeat);
  const old=run("timeline(10, rate=rate) frame.text(label, event.time)");
  assert.equal(old.app,false);assert.equal(old.events.size,0);
  assert.throws(()=>old.dispatch("press"),/没有应用事件/);
});

test("failed handlers, rejected save sources and broken derived values roll back the whole event",()=>{
  for(const body of ['require(false, "拒绝")','set n = number("x")','save(record.text, n)','set n = 4']){
    const p=run(`app() state n=0 on qty { set n = 1 ${body} } frame.value(total,1 / (n-4))`);
    assert.throws(()=>p.dispatch("qty","3"),/第 1 行/);
    assert.deepEqual(p.inputs,{});assert.equal(p.state.n,0);assert.equal(p.trace.length,0);
  }
  assert.throws(()=>run(order,id=>id!=="report"),/不可用/);
  assert.throws(()=>run(order,id=>id!=="confirm"),/事件需要/);
  const disabled=run("app() state n=0 on press {set n=1} frame.text(label,pick(n==0,1,1/0))");
  assert.throws(()=>disabled.dispatch("press"),/除以零/);
  assert.equal(disabled.state.n,0);
  const denied=run("app() action write(){ save(label.text, 1) } on reset { write() }");
  assert.throws(()=>denied.dispatch("reset"),/只有按钮事件/);
});

test("disabled owners can be previewed but reject all events, and clockless previews never play",()=>{
  const c={...configured("app // 备注\n () on qty{} frame.text(label,event.playing)"),disabled:true as const};
  assert.ok(timelineScript(c));
  const p=prepareTimeline(board,c,program(c),()=>true);
  const text=p.sample(7,true).objects.get("note");
  assert.ok(text?.kind==="text"&&text.text==="false");
  for(const alias of ["press","reset","qty"])assert.throws(()=>p.dispatch(alias),/应用按钮不可用/);
  assert.equal(p.trace.length,0);
});

test("static scope, recursion, budget and ordinary command restrictions are enforced for app scripts",()=>{
  for(const code of ["app(0)","app(seek=seek)","app(3,rate=rate,loop=rate)","app() state n=n",
      "app() fn f(x)=f(x)","app() action hit(){hit()}","app() on press{} on press{}","app() on unknown{}",
      "app() on press{let n=1} frame.text(label,n)","app() on press {set unknown=0}",
      "app() on press {frame.text(label,1)}","app() save(label.text,1)","app() on press{save(event.value,1)}",
      "app() on press{save(qty.disabled,false)}",
      "app() set n=1","app() on press{board.request(\"save\")}","app() state constructor=1",
      "app() action f(x){set x=1}","app() on press{content.set(label,1)}","app() on press{if false{ eval(1) }}",
      "app() fn f(x)=x frame.text(label,f(1,2))","app() on press{set x=1} state x=0",
      "app() "+Array.from({length:33},(_,i)=>"state s"+i+"=0").join(" ")+" on press{}"]){
    assert.throws(()=>program(configured(code)),code);
  }
  assert.throws(()=>run("app() on label {}"),/事件需要/);
  const c=configured(order),p=program(c);
  assert.throws(()=>runProgram(p,{}),/时间轴按钮/);
  assert.throws(()=>activateProgram(c,p),/时间轴/);
  const expansion=Array.from({length:13},(_,i)=>`fn f${i+1}(x)=f${i}(x)+f${i}(x)`).join("\n");
  const blocked=run("app() state n=0 fn f0(x)=x "+expansion+" on press {set n=f13(1)}");
  assert.throws(()=>blocked.dispatch("press"),/执行超过上限/);
  assert.equal(blocked.state.n,0);
});

test("the editor resolves object names once, including events, save targets and named transports",()=>{
  const c=componentCode(board,"owner",{kind:"button",version:2},
    'app(reset=object("clear")) state count=0 on object("qty") {set count=number(event.value)} '+
    'on press{save(object("独立文字").text,count)} frame.value(object("total"),count)');
  const p=prepareTimeline(board,c,program(c),()=>true);
  p.dispatch(p.events.get("qty")!,"3");
  assert.equal(p.sample(0).displays.get("total"),"3");
  assert.equal(p.dispatch("press").writes[0].value,"3");
  assert.equal(componentCode(board,"owner",c,componentSource(board,c)).script,c.script);
  const code='app(reset=aux) on aux {save(aux.text,"aux")} // aux';
  assert.equal(renameScriptReference(code,"aux","alt"),'app(reset=alt) on alt {save(alt.text,"aux")} // aux');
});
