import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {validCardStyle} from "../core/card.ts";
import {isCard,type BoardObject} from "../core/document.ts";
import {calculate,calculatedTSV,calculationMessage,calculationTarget,formatCalculationLine} from "../features/calculator.ts";
import {cardLayout,cardOffsetAt,cardTitle,fittedCard,newCard} from "../features/card-content.ts";
import {calculatorLayout,calculatorMetrics,calculatorResult} from "../features/calculator-layout.ts";
import {captureClipboard,decodeClipboard,encodeClipboard,pasteClipboard} from "../features/clipboard.ts";
import {AssetVault} from "../features/image-assets.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {EditorSession} from "../session/editor.ts";
import {professionalObject} from "../app/workspace-mode.ts";

const fixture=decodeProject(readFileSync(new URL("../docs/fixtures/Reading-Budget.mgcanvas",import.meta.url),"utf8"));
const card=fixture.document.objects.budget;
assert(isCard(card));
const budget=card.label;
const fewer=budget.replace("30","24");
const incomplete=fewer.replace("场地费 = 800\n","\n场地费 = 800 × 折扣");
const fixed=incomplete.replace("\n\n","\n折扣 = 0.9\n");
const results=(source:string)=>calculate(source).filter(line=>line.result).map(line=>line.result);

test("editing a long calculator remeasures changed rows and keeps paper and narrow editor offsets identical to cold layout",()=>{
  let reads=0;
  const context=(scale:number)=>({font:"",measureText(s:string){reads++;return {width:s.length*scale};}} as CanvasRenderingContext2D);
  const ctx=context(13),content={kind:"calculator",fontSize:22} as const;
  const middle=Array.from({length:250},(_,i)=>"项目"+i+" = "+i+" × 3 + 25").join("\n");
  const sources=["价 = 3","价 = 30","价 = 0","价 = 2 +","价 = 1 + 2 + 3 + 4 + 5 + 6 + 7 + 8","新价 = 21","价 = 9"]
    .map(first=>[first,"金额 = 33 ÷ 价",middle,"合计 = 金额 + 项目0","合计 ÷ 3"].join("\n"));
  for(const [i,label] of sources.entries())for(const width of [660,340]){
    const item={label,width,content};
    reads=0;
    const hot=calculatorLayout(item,ctx);
    if(i===1)assert(reads<100,"unrelated rows were remeasured");
    assert.deepEqual(hot,calculatorLayout({...item,content:{...content}},ctx));
    assert.equal(hot,calculatorLayout(item,ctx));
  }
  const item={label:sources.at(-1)!,width:660,content},other=context(18);
  assert.deepEqual(calculatorLayout(item,other),calculatorLayout({...item,content:{...content}},other));
});

test("calculator evaluates rows in order with local Chinese and English names, operators and full precision",()=>{
  assert.deepEqual(results("人数＝3\nfee_1 = 2.5 # 元\n(人数 + 1) × fee_1\n-2 + +3 * 4 / (1 + 1)\n# 空行\n\n10 ÷ 3"),["10","4","3.33"]);
  assert.deepEqual(results("a = 1 / 3\na * 3\na = a + 1\n（a－1）＊3"),["0.33","1","1.33","1"]);
  assert.equal(calculate("人数 + 1")[0].issue?.kind,"missing");
  assert.equal(calculate("y = x\nx = 5")[0].issue?.kind,"missing");
  assert.deepEqual(results("a=1.005\na\n0.1+0.2\n9999+.5"),["1.01","0.3","9,999.5"]);
  assert.deepEqual(results("constructor = 3\n__proto__ = 2\nconstructor + __proto__"),["5"]);
});

test("formatting operators on a completed line preserves amounts, signs, comments and results",()=>{
  const source=["a=123","b=321","c=a*b","d=aXb","e=axb","2x3X4","f=2 x (b+1)/-2",
    "总价＝（２，３００．５０－５０）＊９０％  # X * / 不改","a  +  - b","+3/-(-2)","2x1,200.50","(2+3)Ｘ4",
    "人数=30","餐费=人数x50","2*3# 2*3"].join("\n");
  const rows=calculate(source),formatted=rows.map(formatCalculationLine);
  assert.deepEqual(formatted,["a = 123","b = 321","c = a × b","d = a × b","e = a × b","2 × 3 × 4",
    "f = 2 × (b + 1) ÷ −2","总价 = (２，３００．５０ − ５０) × ９０%  # X * / 不改","a + −b","+3 ÷ −(−2)",
    "2 × 1,200.50","(2 + 3) × 4","人数 = 30","餐费 = 人数 × 50","2 × 3  # 2*3"]);
  assert.equal(rows[2].result,"39,483");
  const again=calculate(formatted.join("\n"));
  assert.ok(!again.some(r=>r.issue));
  assert.deepEqual(again.map(formatCalculationLine),formatted);
  assert.deepEqual(again.map(r=>r.value),rows.map(r=>r.value));
  for(const raw of ["  # x=2*3","", "a=1+","2..2","1,23*2","a=2**3"]){
    assert.equal(formatCalculationLine(calculate(raw)[0]),raw);
  }
});

test("x as a multiplier respects local names, assignments, raw offsets and changes to scope",()=>{
  const source="x=4\nX=2\nmax=10\ntaxRate=5%\nx1=6\nx*x1+X\nmax*taxRate\na=3\nb=5\naxb=a*b+2\naxb/x\na x x";
  const rows=calculate(source);
  assert.deepEqual(rows.map(formatCalculationLine),["x = 4","X = 2","max = 10","taxRate = 5%","x1 = 6",
    "x × x1 + X","max × taxRate","a = 3","b = 5","axb = a × b + 2","axb ÷ x","a × x"]);
  assert.equal(rows[10].result,"4.25");
  assert.equal(rows[11].result,"12");
  assert.deepEqual(results("max=10\ntaxRate=0.2\nmaxXtaxRate"),["2"]);
  assert.deepEqual(results("x=3\nX=7\nxXx\nXxX"),["9","49"]);
  const before=calculate("a=3\nb=2\naxb=7\naxb");
  const changed=calculate("a=3\nb=2\nother=7\naxb",before);
  assert.equal(changed[3].result,"6");
  assert.deepEqual(changed[3].tokens.map(t=>[t.text,t.at]),[["a",0],["x",1],["b",2]]);
  assert.deepEqual(calculate("a=3\nb=2\naxb=7\naxb",changed),before);
});

test("full-width input, grouped amounts and percentage discounts preserve source and calculation order",()=>{
  const source="人数＝２４\n每人餐费＝５０\n场地费＝８００\n折扣＝９０％\n合计＝人数×每人餐费＋场地费×折扣\n人均＝合计／人数";
  const rows=calculate(source);
  assert.deepEqual(results(source),["0.9","1,920","80"]);
  assert.equal(rows.map(r=>r.text).join("\n"),source);
  assert.equal(calculatedTSV(rows),"折扣\t0.9\n合计\t1920\n人均\t80");
  assert.deepEqual(results("原价 = ２，３００．５\n原价 * （１－１０％）\n(5+10)% * 1,000\n0.5％ * 200\n７ / １０%"),["2,070.45","150","1","70"]);
  for(const text of ["1,00","12,3456","12,34,567","1,,234","2%%","100%5","%10","12，34","1.2.3"]){
    assert.equal(calculate(text)[0].issue?.kind,"syntax",text);
  }
});

test("waiting results lead back to the exact fault even across renames and later redefinitions",()=>{
  const source="折扣 = 1\n场地 = 800 × 折扣率\n费用 = 场地 + 500\n场地 = 900\n人均 = 费用 / 24";
  const start=source.indexOf("折扣率"),rows=calculate(source);
  assert.deepEqual(calculationTarget(rows,4),{index:1,start,end:start+3});
  assert.deepEqual(calculationTarget(rows,1),calculationTarget(rows,4));
  assert.equal(calculationTarget(rows,3),undefined);
  const invalid="a = 10 / ０\na = a + 5\nb = a * 3";
  const target=calculationTarget(calculate(invalid),2)!;
  assert.equal(invalid.slice(target.start,target.end),"０");
});

test("reused lines match a fresh sheet after shifts, renames, shadowing and error recovery",()=>{
  const original="人数 = 30\n餐费 = 人数 * 50\n场地费 = 800\n合计 = 餐费 + 场地费\n人数 = 2\n领读 = 人数 * 30";
  const before=calculate(original),after=calculate(original.replace("30","120"),before);
  assert.equal(after[1].result,"6,000");
  assert.equal(after[2].tokens,before[2].tokens);
  assert.equal(after[2].start,before[2].start+1);
  assert.equal(after[5].tokens,before[5].tokens);
  assert.equal(after[5].result,"60");
  let last=before;
  for(const text of [original.replace("人数","读者"),original.replace("30","金额"),"申请 = 3\n"+original,
      original.replace("人数 = 30",""),original.replace("人数 = 2","人数 = 人数 - 12"),
      original.replace("人数 = 30","人数 = 20 / 0"),original,fewer,incomplete,fixed,budget]){
    const updated=calculate(text,last);
    assert.deepEqual(updated,calculate(text));
    last=updated;
  }
});

test("narrow output keeps the amount readable and copies its unabridged value",()=>{
  const {output}=calculatorMetrics(336,22);
  for(const amount of ["100,800","2,300.50","1,999,999.99"]){
    const display=calculatorResult(amount,output,22);
    assert.ok(display.width<=output);
    assert.equal(display.text.replaceAll(",",""),amount.replaceAll(",",""));
  }
  const sheet=newCard("calculator",{x:0,y:0},"金额 = 99999999999999 * 100",undefined,336);
  const amount=cardLayout(sheet).glyphs.find(g=>g.result)!;
  assert.equal(amount.result,"9999999999999900");
  assert.ok(!amount.text.includes("…")&&amount.width<=output);
  const formula="合计 = 场地费 + 餐费";
  const narrow=cardLayout({...sheet,label:formula});
  assert.ok(narrow.glyphs.some(g=>g.text==="餐费"));
});

test("the reading budget recomputes dependent results, invalidates stale values and copies only complete rows",()=>{
  assert.deepEqual(results(budget),["1,500","2,300","76.67"]);
  assert.equal(calculatedTSV(calculate(budget)),"餐费\t1500\n合计\t2300\n人均\t76.67");
  assert.deepEqual(results(fewer),["1,200","2,000","83.33"]);
  const rows=calculate(incomplete);
  assert.deepEqual(rows.flatMap(r=>r.issue?[calculationMessage(r.issue)]:[]),["请先定义「折扣」","等待「场地费」","等待「合计」"]);
  assert.deepEqual(results(incomplete),["1,200"]);
  assert.equal(calculatedTSV(rows),"");
  assert.equal(calculatedTSV(calculate(fixed)),"场地费\t720\n餐费\t1200\n合计\t1920\n人均\t80");
  assert.deepEqual(results(budget),["1,500","2,300","76.67"]);
});

test("invalid arithmetic stays on the offending line, including divide by zero, deep input and incomplete edits",()=>{
  const rows=calculate("x = 3\nx = 7 / 0\ny = x + 1\nz = y * 2\n2+4\nx=5\nx*2");
  assert.deepEqual(rows.map(r=>r.issue?.kind??r.value),[3,"zero","waiting","waiting",6,5,10]);
  for(const source of ["(","1+","n =","1 2","3?4","1..2","()","5 - )","x=1;alert(1)","globalThis.location","1e5"]){
    assert.ok(calculate(source)[0].issue,source);
  }
  assert.equal(calculate("(".repeat(5000)+"1"+")".repeat(5000))[0].issue?.kind,"depth");
  assert.equal(calculate("9".repeat(350))[0].issue?.kind,"range");
});

test("title and source persist as a card, and computed glyphs stay out of the file, clipboard and other cards",()=>{
  assert(isCard(card));
  assert.equal(cardTitle(card),"活动预算（元）");
  assert.equal(professionalObject(card),true);
  assert.equal(validCardStyle({...card.content,kind:"sticky"}),false);
  assert.equal(validCardStyle({...card.content,title:"a\nb"}),false);
  assert.equal(validCardStyle({...card.content,title:"a".repeat(97)}),false);
  const layout=cardLayout(card);
  assert.deepEqual(layout.glyphs.flatMap(g=>g.result?[g.result]:[]),["1500","2300","76.67"]);
  assert.equal(layout.height,card.height);
  assert.equal(cardOffsetAt(card,{x:0,y:layout.blocks[4].top+15}),budget.indexOf("餐费 = 人数"));
  const narrow=fittedCard({...card,width:336});
  assert.ok(narrow.height>card.height);
  const editor=new EditorSession(fixture.document,{zoom:1,offset:{x:0,y:0}}),vault=new AssetVault(fixture.assets);
  const fragment=captureClipboard(editor.doc,[card.id],vault)!;
  const decoded=decodeClipboard(encodeClipboard(fragment));
  assert(decoded&&pasteClipboard(editor,vault,decoded,{anchor:{x:1200,y:0}}));
  const copy=editor.doc.objects[editor.selectedIds[0]];
  assert(isCard(copy));assert.notEqual(copy.id,card.id);
  assert.deepEqual(copy.content,card.content);
  assert(editor.commitEdit({label:"修改副本",patches:[{op:"putObject",value:{...copy,label:fixed}}]},editor.generation));
  assert.deepEqual(editor.doc.objects[card.id],card);
  for(const encoding of ["legacy","editable"] as const){
    const wire=encodeProject(editor.doc,vault,{},encoding);
    assert(!wire.includes("76.67"));
    const reopened:BoardObject=decodeProject(wire).document.objects[copy.id];
    assert(isCard(reopened));assert.equal(reopened.label,fixed);assert.equal(cardTitle(reopened),cardTitle(card));
    assert.equal(results(reopened.label).at(-1),"80");
  }
  for(const type of ["sticky","markdown"] as const){
    const plain=newCard(type,{x:0,y:0},budget);
    assert(!cardLayout(plain).glyphs.some(g=>g.result));
  }
});
