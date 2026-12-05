import assert from "node:assert/strict";
import {test} from "node:test";
import {noteBubbleSize,placeNoteBubble} from "../app/element-note-bubbles.ts";

const measure=(text:string)=>[...text].length*12;
const viewport={left:0,top:0,right:360,bottom:240};

test("bubble previews display short notes and shorten long notes at a grapheme boundary",()=>{
  assert.equal(noteBubbleSize("请 复核",184,2,measure).text,"请 复核");
  const family="👨‍👩‍👧‍👦",note="材料已收到"+family+"请完成完整的验收检查并签字";
  const summary=noteBubbleSize(note,150,2,measure);
  assert.equal(summary.text.split("\n").length,2);
  assert(summary.text.includes(family));
  assert(summary.text.endsWith("…"));
  assert(!summary.text.includes("签字"));
});

test("bubble placement changes sides to avoid a neighbor and remains in the viewport",()=>{
  const anchor={left:265,top:100,right:342,bottom:132},size=noteBubbleSize("待复核",184,2,measure);
  const result=placeNoteBubble(anchor,viewport,[size],area=>area.bottom<=100);
  assert(result);
  assert(result.area.right<=anchor.left);
  assert.equal(result.tail,"right");
  assert.equal(result.from.x,anchor.left);
  assert.equal(result.to.x,result.area.right);
});

test("dense layout can fall back to a pin without crossing an occupied area",()=>{
  const anchor={left:24,top:24,right:60,bottom:52},pin={width:28,height:28,text:""};
  const result=placeNoteBubble(anchor,{left:0,top:0,right:110,bottom:72},[noteBubbleSize("完整备注",184,2,measure),pin],
    area=>area.left<67||area.right>100);
  assert(result);
  assert.equal(result.size,pin);
  assert.equal(placeNoteBubble(anchor,viewport,[pin],()=>true),undefined);
});
