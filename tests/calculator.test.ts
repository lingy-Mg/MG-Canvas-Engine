import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {validCardStyle} from "../core/card.ts";
import {isCard,type BoardObject} from "../core/document.ts";
import {calculate,calculatedTSV,calculationMessage,calculationSummary,calculationTarget,formatCalculationLine} from "../features/calculator.ts";
import {cardLayout,cardOffsetAt,cardTitle,fittedCard,newCard} from "../features/card-content.ts";
import {calculatorLayout,calculatorMetrics,calculatorResult} from "../features/calculator-layout.ts";
import {arithmetic,roundDecimal} from "../features/calculator-decimal.ts";
import {knownFunction} from "../features/calculator-math.ts";
import {namedUnit} from "../features/calculator-units.ts";
import {captureClipboard,decodeClipboard,encodeClipboard,pasteClipboard} from "../features/clipboard.ts";
import {AssetVault} from "../features/image-assets.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {EditorSession} from "../session/editor.ts";
import {professionalObject} from "../app/workspace-mode.ts";
import {calculatorReference} from "../app/calculator-reference.ts";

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
  for(const raw of ["  # x=2*3","", "a=1+","2..2","1,23*2","a=2***3"]){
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
  assert.deepEqual(results("ma=5\nhe=20\nmax(2,3)\nhex(255)\nmax(2cm,15mm)转mm"),["3","0xFF","20 mm"]);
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
  for(const source of ["(","1+","n =","1 2","3?4","1..2","()","5 - )","x=1;alert(1)","globalThis.location","1e5e5"]){
    assert.ok(calculate(source)[0].issue,source);
  }
  assert.equal(calculate("(".repeat(5000)+"1"+")".repeat(5000))[0].issue?.kind,"depth");
  assert.equal(calculate("9".repeat(350))[0].issue?.kind,"range");
});

test("scientific operators obey precedence and round trip through compact entry and committed notation",()=>{
  const lines=["2**3","2^3^2","-2^2","(-2)^2","2^-3","sqrt(16)","√2","cbrt(-27)","∛8","ln(e)","log(100)",
    "log(8,2)","abs(-5)","5!","sin(30°)","cos(pi)","tan(π/4)","mod(10,3)","pi*5^2","round(3.14159,2)",
    "2.99e8","2.99E8","2.99×10^8","2.99 × 10⁸ m/s","1/2e3","0.000001","1e5","g0","光速","pow(4,0.5)"];
  const rows=calculate(lines.join("\n"));
  assert.deepEqual(rows.map(r=>r.result),["8","512","-4","4","0.125","4","1.414214","-3","2","1","2","3","5","120",
    "0.5","-1","1","1","78.539816","3.14","2.99 × 10⁸","2.99 × 10⁸","2.99 × 10⁸","2.99 × 10⁸ m/s","0.0005",
    "1 × 10⁻⁶","100,000","9.80665 m/s²","2.99792458 × 10⁸ m/s","2"]);
  const pretty=rows.map(formatCalculationLine),again=calculate(pretty.join("\n"));
  assert.deepEqual(pretty.slice(0,6),["2³","2^3²","−2²","(−2)²","2⁻³","√16"]);
  assert.equal(pretty[18],"π × 5²");
  assert.deepEqual(again.map(formatCalculationLine),pretty);
  assert.deepEqual(again.map(row=>row.result),rows.map(row=>row.result));
  assert.deepEqual(again.map(row=>row.value),rows.map(row=>row.value));
  assert.equal(calculatedTSV(calculate("速率=2.99×10^8 m/s\n微量=1e-6")),"速率\t299000000 m/s\n微量\t0.000001");
  for(const input of ["2^7折","2^3%","2⁻³","1/2e3","2.99e8 m/s","2**-3","2^(1+2)"]){
    const before=calculate(input)[0],after=calculate(formatCalculationLine(before))[0];
    assert.equal(before.issue,undefined,input);
    assert.equal(after.value,before.value,input);
  }
});

test("the editable science board reopens with four independent calculators and does not persist derived results",()=>{
  const file=readFileSync(new URL("../docs/fixtures/Calculator-Science.mgcanvas",import.meta.url),"utf8");
  const sample=decodeProject(file),wire=encodeProject(sample.document,new AssetVault(sample.assets),{},"editable");
  assert(!wire.includes("6.66666667"));
  const reopened=decodeProject(wire).document;
  for(const id of ["tea","science","math","daily"]){
    const item=reopened.objects[id];assert(isCard(item));
    const rows=calculate(item.label);
    assert.equal(rows.some(r=>r.issue),false,id);
    if(id==="science")assert.deepEqual(rows.filter(r=>r.result).map(r=>r.result).slice(0,3),["1.5 h","24 km/h","6.66666667 m/s"]);
    assert.equal(rows.map(formatCalculationLine).join("\n"),item.label);
    assert.deepEqual(cardLayout(item).glyphs.flatMap(g=>g.result?[g.result]:[]),
      calculatedTSV(rows).split("\n").map(t=>t.split("\t")[1]));
  }
});

test("a mixed expense total treats bare prices as yuan without changing their definitions",()=>{
  const source="火锅 = 200 元\nktv = 3000\n洗脚 = 2000\n今日消费 = 火锅 + ktv + 洗脚";
  const rows=calculate(source);
  assert.equal(rows[3].result,"5,200 元");
  assert.equal(calculatedTSV(rows),"今日消费\t5200 元");
  assert.equal(rows[1].quantity?.unit,undefined);
  assert.equal(rows[2].quantity?.unit,undefined);
  const extra=["Ans / 2","ktv+火锅+洗脚","ktv+(洗脚+火锅)","ktv+洗脚+火锅","ktv-火锅","火锅-ktv","ktv/洗脚",
    "sum(洗脚,火锅,ktv)","avg(ktv,火锅)","0.1 + ¥0.2","1万元+20","20+1千元","100 - 30 CNY","2人民币 + 4 转 千元"];
  assert.deepEqual(results([source,...extra].join("\n")),["5,200 元","2,600 元","5,200 元","5,200 元","5,200 元","2,800 元",
    "-2,800 元","1.5","5,200 元","1,600 元","0.3 元","10,020 元","1,020 元","70 元","0.006 千元"]);
  for(const expr of ["1元+2kg","¥20-3h","1元+2026-12-25","2m+3","5转元","mod(4元,2)","sum(2,1元,3m)"]){
    assert.ok(calculate(expr)[0].issue,expr);
  }
  const bare=source.replace(" 元",""),plain=calculate(bare,rows);
  assert.equal(plain[3].result,"5,200");
  assert.deepEqual(calculate(source,plain),rows);
  assert.deepEqual(calculate(rows.map(formatCalculationLine).join("\n")),rows);
});

test("a power on a unit stays distinct from a power on an amount and reports both units",()=>{
  const source="火锅 = 200 元²\nktv = 3000 元\n洗脚 = 2000²\n今日消费 = 火锅 + ktv + 洗脚";
  const rows=calculate(source);
  assert.equal(rows[0].quantity?.unit?.symbol,"元²");
  assert.equal(rows[0].value,200);
  assert.equal(rows[2].result,"4,000,000");
  assert.equal(calculationSummary(rows[3]),"元与元²不能相加");
  assert.deepEqual(rows[3].issues?.map(e=>e.token?.text),["火锅","ktv"]);
  assert.equal(calculatedTSV(rows),"");
  const corrected=calculate(source.replace("200 元²","200² 元"),rows);
  assert.equal(corrected[0].result,"40,000 元");
  assert.equal(corrected[3].result,"4,043,000 元");
  assert.deepEqual(results("¥200²\n200^2 元\n200 元^2\n(200 元)²\n200 m²"),["40,000 元","40,000 元","200 元²","40,000 元²","200 m²"]);
});

test("independent problems are marked together, individually selectable and never yield partial totals",()=>{
  for(const [expr,marks] of [
    ["甲+乙+丙",["甲","乙","丙"]],["sum(甲,乙,丙)",["甲","乙","丙"]],["甲*乙/丙",["甲","乙","丙"]],
    ["sqrt(-1)+10/0+漏项",["sqrt","0","漏项"]],["1元+3kg-4h",["元","kg","h"]],
    ["sum(1元,3kg,4h)",["元","kg","h"]],["1坏+2错+3误",["坏","错","误"]],
    ["(1m转s)+(2m转h)+(3m转kg)",["s","h","kg"]]
  ] as const){
    const text="总计 = "+expr+"\n翻倍 = 总计*2\n3+4",rows=calculate(text),first=rows[0];
    assert.deepEqual(first.issues?.map(issue=>issue.token?.text),marks,expr);
    assert.deepEqual(first.tokens.filter(token=>token.invalid).map(token=>token.text),marks,expr);
    assert.match(calculationSummary(first),/^3 /);
    assert.match(calculationSummary(first,true),/^3 /);
    assert.equal(first.quantity,undefined);
    assert.equal(rows[1].issue?.kind,"waiting");
    assert.equal(rows[2].result,"7");
    assert.equal(calculatedTSV(rows),"");
    for(const [i,expected] of marks.entries()){
      const target=calculationTarget(rows,0,i)!;
      assert.equal(text.slice(target.start,target.end),expected);
    }
    assert.deepEqual(calculationTarget(rows,1),calculationTarget(rows,0));
    const {glyphs}=cardLayout(newCard("calculator",{x:0,y:0},text));
    assert.deepEqual(glyphs.filter(g=>g.underline).map(g=>g.text),marks);
    assert.ok(glyphs.some(g=>g.marker&&g.text===calculationSummary(first)));
  }
  const broken="甲=1/0\n乙=2/0\n丙=3/0\n合计=甲+乙+丙",rows=calculate(broken);
  assert.equal(calculationSummary(rows[3]),"3 项待计算");
  for(let i=0;i<3;i++)assert.equal(calculationTarget(rows,3,i)?.index,i);
  const fixed=broken.replaceAll("/0","");
  assert.deepEqual(calculate(fixed,rows),calculate(fixed));
  assert.equal(calculate(fixed,rows)[3].result,"6");
});

test("unit algebra derives, simplifies and converts quantities with English or Chinese suffixes",()=>{
  const samples=[
    ["1 m + 30 cm","1.3 m"],["2kg + 500g","2.5 kg"],["3公里+500米","3.5 km"],["2小时 + 45分钟","2.75 h"],
    ["3m*4m","12 m²"],["3cm*4cm","12 cm²"],["sqrt(9 cm²)","3 cm"],["1cm^3 转 mL","1 mL"],
    ["1 L 转 m³","0.001 m³"],["12 km ÷ 30 min","24 km/h"],["100 m ÷ 20 s","5 m/s"],["36km/h 转 m/s","10 m/s"],
    ["2 m / 50 cm","4"],["3 cm/m","0.03"],["1 min² 转 s²","3,600 s²"],["9.8m/s^2*2s","19.6 m/s"],
    ["1 kg·m/s² 转 N","1 N"],["10 kg * 9.8 m/s²","98 N"],["1N/2m²","0.5 Pa"],["1 N * 4 m","4 J"],
    ["2V*3A","6 W"],["6V/2A","3 Ω"],["2kW*1h","2 kWh"],["1 kWh 转 J","3,600,000 J"],
    ["0.25 mol 转 mmol","250 mmol"],["1t 转 kg","1,000 kg"],["1000mg 转 g","1 g"],["1天 转 ms","86,400,000 ms"],
    ["0℃ 转 K","273.15 K"],["32°F 转 °C","0 °C"],["-40 °C 转 °F","-40 °F"],["100°C 转 华氏度","212 °F"],
    ["1 GiB 转 MB","1,073.741824 MB"],["1GB 转 KB","1,000,000 KB"],["1 KiB 转 B","1,024 B"],
    ["180° 转 rad","π rad"],["π rad 转 °","180°"],["acos(-1) 转 度","180°"],["1.5万+3000","18,000"],
    ["80*8折","64"],["120 × 8.5折","102"],["2亿","2 × 10⁸"],
  ];
  for(const [input,output] of samples){
    const row=calculate(input)[0],formatted=formatCalculationLine(row);
    assert.equal(row.result,output,input);
    assert.equal(calculate(formatted)[0].result,output,formatted);
    assert.equal(formatCalculationLine(calculate(formatted)[0]),formatted,input);
  }
});

test("mixed units are one signed operand and compact conversions survive formatting",()=>{
  const samples=[
    ["2小时45分钟转分钟","165 min"],["１小时３０分转秒","5,400 s"],["1天12小时30分20秒转秒","131,420 s"],
    ["2×1h30min","3 h"],["3km/1h30min","2 km/h"],["3h-1h30min","1.5 h"],["-1h30min","-1.5 h"],
    ["1h30.5min 转秒","5,430 s"],["1米20厘米+3米50厘米","4.7 m"],["1.5L250mL转mL","1,750 mL"],
    ["3公里转米","3,000 m"],["2kg 50g转 克","2,050 g"],["3cmX4cmx2cm","24 cm³"],
    ["24cm³/6cm²","4 cm"],["4mm*4mm*4mm","64 mm³"],["200cmＸ10.2cm","2,040 cm²"],
    ["0xFF转十进制","255"],["15转十六进制","0xF"],["(1m转cm)+50cm","150 cm"],
    ["round(12km/30min转m/s,8)","6.66666667 m/s"],["光速转km/s","299,792.458 km/s"],
    ["2.99e8 km/h","2.99 × 10⁸ km/h"],["1.5e3m²30cm²","1,500.003 m²"],["2e-1°C","0.2 °C"],
  ];
  for(const [source,expected] of samples){
    const row=calculate(source)[0],pretty=formatCalculationLine(row),again=calculate(pretty)[0];
    assert.equal(row.result,expected,source);
    assert.equal(again.value,row.value,pretty);
    assert.equal(again.result,expected,pretty);
    assert.equal(formatCalculationLine(again),pretty,source);
    for(const t of row.tokens)assert.equal(source.slice(t.at,t.at+t.text.length),t.text,source);
  }
  for(const source of ["1h30","1m30千克","1cm2m","1h2h","1°C2°F","1m转英克","1 2"])
    assert.ok(calculate(source)[0].issue,source);
});

test("a compact quantity points back to the bad suffix and preserves digits, 转 and x in names",()=>{
  const input="时段2=1小时30分钟\n转场=20分钟\n总时长=时段2+转场\n总时长转分钟  # 转秒 X 2\n盒子=3cmx4cmX2cm";
  const rows=calculate(input);
  assert.equal(formatCalculationLine(rows[3]),"总时长 转 分钟  # 转秒 X 2");
  assert.equal(formatCalculationLine(rows[4]),"盒子 = 3 cm × 4 cm × 2 cm");
  assert.equal(rows[3].result,"110 min");
  for(const bad of ["千克","分鈡"]){
    const broken=input.replace("30分钟","30"+bad),errors=calculate(broken,rows);
    assert.equal(errors[3].issue?.kind,"waiting");
    assert.equal(errors[4].tokens,rows[4].tokens);
    assert.equal(calculatedTSV(errors),"");
    const range=calculationTarget(errors,3)!;
    assert.equal(broken.slice(range.start,range.end),bad);
    assert.deepEqual(calculate(input,errors),rows);
  }
  const shadow="时间=2h\n时间转分钟=7\n时间转分钟",plain=shadow.replace("时间转分钟=7","别名=7");
  const before=calculate(shadow),after=calculate(plain,before);
  assert.equal(before[2].result,"7");
  assert.equal(after[2].result,"120 min");
  assert.deepEqual(calculate(shadow,after),before);
});

test("decimal coefficients and rounding handle signed fractions and scientific exponents",()=>{
  assert.equal(arithmetic(1e-8,2e-8,"+"),3e-8);
  assert.equal(arithmetic(-1.25e-8,0.4,"*"),-5e-9);
  assert.equal(arithmetic(1.5e21,0.5,"/"),3e21);
  assert.equal(roundDecimal(-1.235e-8,10),-1.24e-8);
  assert.equal(roundDecimal(1.25e21,-20),1.3e21);
  assert.equal(roundDecimal(Number.MAX_VALUE,2),Number.MAX_VALUE);
});

test("decimal amounts cancel without suppressing small measurements or rounding copied results twice",()=>{
  for(const expr of ["0.1+0.2-0.3","1-0.9-0.1","0.29*100-29","0.3/0.1-3","0.1^2-0.01","0.1^3-0.001",
      "19.98*10*8折-159.84","mod(0.3,0.1)","mod(30cm,0.1m)","0.1m+0.2m-30cm","0.1L+0.2L-300mL",
      "sum(0.1,0.2,-0.3)","avg(0.1,0.2)-0.15","median(0.1,0.2)-0.15"]){
    assert.equal(calculate(expr)[0].value,0,expr);
  }
  assert.deepEqual(results("1e-16\n1.000000000000001-1\n1e15+1-1e15\nround(-1.005,2)\nround(1234,-2)"),
    ["1 × 10⁻¹⁶","1 × 10⁻¹⁵","1","-1.01","1,200"]);
  const input="精度=round(1.23456789,8)\n读数=精度\n浓度=round(0.000012345678912,15)\n微量=2.34e-8mm";
  const rows=calculate(input);
  assert.equal(calculatedTSV(rows),"精度\t1.23456789\n读数\t1.23456789\n浓度\t0.000012345678912\n微量\t2.34e-8 mm");
  const ordinary=input.replace("round(1.23456789,8)","abs(1.23456789)");
  const updated=calculate(ordinary,rows);
  assert.equal(updated[1].result,"1.234568");
  assert.deepEqual(calculate(input,updated),rows);
});

test("tea procurement updates through unit changes, errors and shadowed names even when digits are unchanged",()=>{
  const recipe="# 茶水\n人数=30\n用量=250mL\n茶水=人数*用量\n容量=1.5L\n瓶数=ceil(茶水/容量)\n花费=瓶数*6";
  const rows=calculate(recipe);
  assert.equal(calculatedTSV(rows),"茶水\t7.5 L\n瓶数\t5\n花费\t30");
  assert.equal(calculatedTSV(calculate(recipe.replace("30","31"),rows)),"茶水\t7.75 L\n瓶数\t6\n花费\t36");
  const source="路程=12 km\n耗时=30 min\n速度=路程/耗时\n速度 转 m/s\n1+1";
  let earlier=calculate(source);
  for(const next of [source.replace("min","s"),source.replace("12 km","12000 m"),source.replace("min","m"),source]){
    const updated=calculate(next,earlier);
    assert.deepEqual(updated,calculate(next));
    assert.equal(updated[4].tokens,earlier[4].tokens);
    earlier=updated;
  }
  assert.deepEqual(results("m=10\ns=2\nmin=8\nm/s\n25 m/s\nmin(5,6)\nmin + 2"),["5","25 m/s","5","10"]);
  assert.deepEqual(results("pi=4\ne=3\nπ=8\npi+e+π\nc0=10\nc0*2"),["15","20"]);
  const same="x=1m\ny=x+1m\nz=y/2";
  const invalid=calculate(same.replace("1m","1kg"),calculate(same));
  assert.equal(calculationMessage(calculate("3m+2kg")[0].issue!),"长度和质量不能相加");
  assert.equal(invalid[1].issue?.kind,"dimension");
  assert.equal(invalid[2].issue?.kind,"waiting");
  assert.equal(calculatedTSV(invalid),"");
  assert.equal(calculationTarget(invalid,2)?.index,1);
  assert.equal(calculatedTSV(calculate(same,invalid)),"y\t2 m\nz\t1 m");
});

test("implicit products, operator letters and spreadsheet equals round trip without changing assignments",()=>{
  const source=["x=4","r=5cm","人数=30","2x+3","2x^2+3x+5","2x3","2x(3+4)","2人数","2(3+4)","(2+1)(4+3)",
    "2πr","πr²","3√9","3sqrt(4)","2sin(30°)","2min(4,5)","=SUM(1,2,3)","＝（３＋４）＊２＝","总计=人数*50=  # 餐费"];
  const rows=calculate(source.join("\n")),pretty=rows.map(formatCalculationLine);
  assert.deepEqual(rows.slice(3).map(row=>row.result),["11","49","6","56","60","14","21","31.415927 cm",
    "78.539816 cm²","9","6","1","8","6","14","1,500"]);
  assert.equal(pretty[3],"2 × x + 3");
  assert.equal(pretty[9],"(2 + 1) × (4 + 3)");
  assert.equal(pretty[11],"π × r²");
  assert.equal(pretty[16],"SUM(1, 2, 3)");
  assert.equal(pretty.at(-1),"总计 = 人数 × 50  # 餐费");
  const again=calculate(pretty.join("\n"));
  assert.deepEqual(again.map(formatCalculationLine),pretty);
  assert.deepEqual(again.map(r=>r.value),rows.map(r=>r.value));
  const original="r=5\nπr=8\nπr²";
  assert.equal(calculate(original.replace("πr=8","n=8"),calculate(original))[2].result,"78.539816");
  assert.deepEqual(results("m=4\n2m\n2*m\n2×m"),["2 m","8","8"]);
  for(const s of ["=","a=","2==","1+2=3","a==4","1 2","3..5"])assert.ok(calculate(s)[0].issue,s);
});

test("Ans follows the last calculation across comments and never jumps past an error",()=>{
  const input="人数=30\n餐费=人数*￥50\n# 场地\n\n合计=Ans+800元\n人均=ans/人数\n独立=3+4";
  const rows=calculate(input);
  assert.equal(calculatedTSV(rows),"餐费\t1500 元\n合计\t2300 元\n人均\t76.67 元\n独立\t7");
  let prior=rows;
  for(const text of [input.replace("30","24"),input.replace("￥50","单价"),input.replace("# 场地","¥100"),input]){
    const next=calculate(text,prior);
    assert.deepEqual(next,calculate(text));
    assert.equal(next[6].tokens,prior[6].tokens);
    if(text.includes("24"))assert.equal(next[5].result,"83.33 元");
    if(text.includes("单价")){
      assert.equal(next[5].issue?.kind,"waiting");
      assert.equal(calculatedTSV(next),"");
      const target=calculationTarget(next,5)!;
      assert.equal(text.slice(target.start,target.end),"单价");
    }
    prior=next;
  }
  assert.deepEqual(results("1/3\nans*3\nAns=7\n2+3\nAns+1"),["0.33","1","5","8"]);
  assert.equal(calculationMessage(calculate("# 注释\nAns")[1].issue!),"上方还没有结果");
  assert.equal(calculate("Ans")[0].issue?.kind,"missing");
});

test("formal inputs support rates, amounts, units and math functions without colloquial or clock parsing",()=>{
  const lines=["17 mod 5","17mod5","17 mod 0","3‰*1000","lg(100)","log2(32)","hypot(3cm,40mm)",
    "1.5万元转元","￥１，２００×８５％","¥50*30+800元","1斤2两转克","1mi转km","3ft2in转厘米","2ft*3ft","2周转天"];
  const rows=calculate(lines.join("\n"));
  assert.deepEqual(rows.map(r=>r.result??r.issue?.kind),["2","2","zero","3","2","5","5 cm","15,000 元",
    "1,020 元","2,300 元","600 g","1.609344 km","96.52 cm","6 ft²","14 d"]);
  assert.deepEqual(calculate(rows.map(formatCalculationLine).join("\n")).map(r=>r.value),rows.map(r=>r.value));
  for(const expr of ["原价打85折","原价涨10%","原价降10%","原价的20%","17:30-14:00","17：30－14：00","¥12kg","¥20+3m"]){
    const row=calculate("原价=200\n"+expr)[1];
    assert.ok(row.issue,expr);
    assert.equal(row.result,undefined,expr);
  }
  assert.deepEqual(results("原价=200\n原价*85%\n原价*(1+10%)\n3h+30min"),["170","220","3.5 h"]);
});

test("each documented function and unit spelling works in a card, including the reference budget",()=>{
  const doc=readFileSync(new URL("../docs/Calculator.md",import.meta.url),"utf8").replaceAll("\r\n","\n");
  const cells=(title:string,column:number)=>doc.split("## "+title)[1].split("## ")[0].split("\n")
    .filter(s=>s.startsWith("|")).slice(2).map(s=>Array.from(s.split("|")[column].matchAll(/`([^`]+)`/g),m=>m[1]));
  const groups=cells("全部内置单位",2);
  assert.equal(groups.length,68);
  assert.equal(new Set(groups.flat()).size,147);
  for(const group of groups)for(const name of group){
    assert.ok(namedUnit(name),name);
    assert.equal(namedUnit(name),namedUnit(group[0]),name);
    const row=calculate("1 "+name)[0];
    assert.ok(row.result,name);
    assert.equal(calculate(formatCalculationLine(row))[0].result,row.result,name);
  }
  const functions=cells("全部函数",1).flat();
  assert.equal(new Set(functions).size,33);
  for(const english of [false,true]){
    const [,fn,unit]=calculatorReference(english);
    const names=new Set(fn.rows.flatMap(row=>row.slice(1)));
    const symbols=new Set(unit.rows.flatMap(row=>row.slice(1)));
    for(const name of functions)assert.ok(names.has(name),name);
    for(const [symbol] of groups)assert.ok(symbols.has(symbol),symbol);
    assert.equal(calculate(unit.example)[0].result,"10 m/s");
  }
  for(const name of functions){
    assert.ok(knownFunction(name),name);
    const args=["mod","pow","hypot"].includes(name)?"3,2":"1";
    assert.ok(calculate(name+"("+args+")")[0].result,name);
  }
  const example=doc.split("```text\n")[1].split("```")[0];
  assert.deepEqual(results(example),["1,500 元","2,300 元","76.67 元"]);
});

test("dates are independent of local time, statistics accept compatible units and radix output is reversible",()=>{
  assert.deepEqual(results("开始=2026-12-25\n结束=开始+7天\n结束-开始\n2024-03-01-1天\n2024-02-28 + 24h"),
    ["2027-01-01","7 d","2024-02-29","2024-02-29"]);
  assert.deepEqual(results("sum(1,2,3)\nmin(-2,5)\nmax(2,3)\navg(1,2,4)\nmedian(8,4,7,2)\nstd(2,4,4,4,5,5,7,9)\nceil(2.1)\nfloor(-1.2)"),
    ["6","-2","3","2.333333","5.5","2","3","-2"]);
  assert.deepEqual(results("avg(1m,50cm)\nmin(2kg,100g)\nround(1.005,2)\nsum(1,200)\n1,200+5"),
    ["0.75 m","0.1 kg","1.01","201","1,205"]);
  assert.deepEqual(results("0xFF\n0b1010+0o10\n255 转 十六进制\nbin(10)\ndec(0x10)\noct(8)"),
    ["255","18","0xFF","0b1010","16","0o10"]);
});

test("invalid scientific expressions give local diagnostics, bounded recursion and recoverable dependencies",()=>{
  for(const expr of ["3 m + 2 kg","1m 转 s","1kg 转 xx","sin(1m)","sqrt(3m)","log(-3)","log(8,1)","sqrt(-1)",
    "(-1)!","171!","2^1024","0^-2","1e999","1e-999","2026-02-29","2024-01-01+3h","9999-12-31+1天",
    "min()","sum(2kg,3m)","avg(1,,3)","0 K 转 秒","-300°C","30°C*2","tan(90°)","unknown(1)","1m^0","bin(1.5)"]){
    const rows=calculate("a="+expr+"\nb=a+1\n3*3");
    assert.ok(rows[0].issue,expr);
    assert.ok(calculationMessage(rows[0].issue,true),expr);
    assert.equal(rows[1].issue?.kind,"waiting",expr);
    assert.equal(rows[2].result,"9",expr);
  }
  for(const source of ["2^".repeat(2000)+"3","√".repeat(2000)+"2","sin(".repeat(2000)+"1"+")".repeat(2000)]){
    assert.equal(calculate(source)[0].issue?.kind,"depth");
  }
  const narrow=newCard("calculator",{x:0,y:0},"光速\n2026-12-25+7天\n180° 转 rad\n1.23456e-8 m/s",undefined,336);
  const output=calculatorMetrics(336,22).output;
  const glyphs=cardLayout(narrow).glyphs.filter(x=>x.result);
  assert.deepEqual(glyphs.map(x=>x.result),["299792458 m/s","2027-01-01","π rad","1.23456e-8 m/s"]);
  for(const g of glyphs)assert.ok(!g.text.includes("NaN")&&g.width<=output,g.text);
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
