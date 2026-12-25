import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {validCardStyle} from "../core/card.ts";
import {isCard,type BoardObject} from "../core/document.ts";
import {calculate,calculatedTSV,calculationMessage} from "../features/calculator.ts";
import {cardLayout,cardOffsetAt,cardTitle,fittedCard,newCard} from "../features/card-content.ts";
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

test("calculator evaluates rows in order with local Chinese and English names, operators and full precision",()=>{
  assert.deepEqual(results("人数＝3\nfee_1 = 2.5 # 元\n(人数 + 1) × fee_1\n-2 + +3 * 4 / (1 + 1)\n# 空行\n\n10 ÷ 3"),["10","4","3.33"]);
  assert.deepEqual(results("a = 1 / 3\na * 3\na = a + 1\n（a－1）＊3"),["0.33","1","1.33","1"]);
  assert.equal(calculate("人数 + 1")[0].issue?.kind,"missing");
  assert.equal(calculate("y = x\nx = 5")[0].issue?.kind,"missing");
  assert.deepEqual(results("a=1.005\na\n0.1+0.2\n9999+.5"),["1.01","0.3","9,999.5"]);
  assert.deepEqual(results("constructor = 3\n__proto__ = 2\nconstructor + __proto__"),["5"]);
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
