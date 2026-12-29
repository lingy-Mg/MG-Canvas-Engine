import {test} from "node:test";
import assert from "node:assert/strict";
import {assertDocument,isCard,resolveEndpoint} from "../core/document.ts";
import {PORT_IDS,portWorld} from "../core/geometry.ts";
import {formatMarkdown,markdownState} from "../features/markdown-format.ts";
import {MAX_CARD_TEXT,validCardStyle} from "../core/card.ts";
import {cardBlocks,cardInk,cardLayout,cardOffsetAt,changeJsonView,stickyLinkAt,stickyLinkHref,defaultStickyFill,formulaFor,newCard,newFittedSticky,withCardPaper} from "../features/card-content.ts";
import {pastedJsonDocument} from "../features/json-document.ts";
import {captureClipboard,decodeClipboard,encodeClipboard,pasteClipboard} from "../features/clipboard.ts";
import {free,newConnector,shapePorts} from "../features/flow.ts";
import {AssetVault} from "../features/image-assets.ts";
import {MAX_TEXT_LENGTH} from "../features/plain-text.ts";
import {createText} from "../features/standalone.ts";
import {convertTextAndSticky,textConversionTarget} from "../features/text-conversion.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {encodeProjectArchive,readProjectArchive} from "../platform/project-archive.ts";
import {buildScene} from "../scene/board.ts";
import {EditorSession} from "../session/editor.ts";
import {demo} from "../app/demo.ts";
import "../platform/cli-formulas.ts";

const jsonBody=(source:string)=>["\x60\x60\x60json",source,"\x60\x60\x60"].join("\n");
test("pasting a JSON object or array only changes whitespace outside literals",()=>{
  const data={order:"A-1024",paid:true,items:[{name:"钢笔",qty:2},{name:"墨水",qty:1}],note:"}, [ a:b ] \" \n",empty:[{},[],false,null]};
  for(const value of [data,data.items,[[],{},true,1],{},[]]){
    const expected=jsonBody(JSON.stringify(value,null,2));
    assert.equal(pastedJsonDocument("\uFEFF  "+JSON.stringify(value)+" \r\n"),expected);
    assert.equal(pastedJsonDocument(JSON.stringify(value,null,"\t")),expected);
  }
  const raw='{"3":900719925474099312345,"1":-0.00,"3":1.230e-4,"q":"\\u4f60\\\\\\" { [ ] }","__proto__":null}';
  assert.equal(pastedJsonDocument(raw),jsonBody('{\n  "3": 900719925474099312345,\n  "1": -0.00,\n  "3": 1.230e-4,\n  "q": "\\u4f60\\\\\\" { [ ] }",\n  "__proto__": null\n}'));
  for(const text of ["","null","42","false",'"string"',"[x] done","[1,]","{} {}","{\"a\":","{'a':1}","{unquoted:1}","// comment\n{}"])
    assert.equal(pastedJsonDocument(text),undefined,text);
  assert.equal(pastedJsonDocument("[".repeat(50000)+"]".repeat(50000)),null);
  assert.equal(pastedJsonDocument('["'+"a".repeat(MAX_CARD_TEXT-4)+'"]'),null);
});

test("JSON views keep one source, fold branches, fit the paper, undo and reopen the selected view",async()=>{
  const raw='{"order":"A-1024","items":[{"name":"钢笔","qty":2},{"name":"墨水","gift":true}]}';
  const label=pastedJsonDocument(raw)!;
  const item=newCard("markdown",{x:0,y:0},label);
  const band=(card:typeof item)=>{
    const b=cardLayout(card).bands.find(b=>b.kind==="code");
    assert(b?.kind==="code"&&b.json);return b;
  };
  const source=(card:typeof item)=>card.label.slice(band(card).bodyStart,band(card).bodyEnd);
  const text=(card:typeof item)=>cardLayout(card).glyphs.filter(g=>!g.marker).map(g=>g.text).join("");
  assert.equal(text(item),source(item).replaceAll("\n",""));
  assert.equal(band(item).json?.mode,"code");assert(band(item).json?.table);
  assert(new Set(cardLayout(item).glyphs.map(g=>g.color)).size>=4);
  assert.equal(changeJsonView(item,band(item).bodyStart,"code"),undefined);
  const tree=changeJsonView(item,band(item).bodyStart,"tree")!;
  assert.equal(band(tree).json?.mode,"tree");assert.match(text(tree),/钢笔.*墨水/);
  const toggle={toggle:band(tree).json!.branches[1].offset};
  const folded=changeJsonView(tree,band(tree).bodyStart,toggle)!;
  assert.doesNotMatch(text(folded),/钢笔|墨水/);assert(folded.height<tree.height);
  assert.deepEqual(changeJsonView(folded,band(folded).bodyStart,toggle),tree);
  const table=changeJsonView(folded,band(folded).bodyStart,"table")!;
  assert.equal(band(table).json?.mode,"table");
  assert.match(text(table),/\$\.itemsnameqtygift钢笔2—墨水—true/);
  const editor=new EditorSession(demo,{offset:{x:0,y:0},zoom:1}),vault=new AssetVault();
  for(const value of [item,tree,folded,table]){
    assert.equal(source(value),JSON.stringify(JSON.parse(raw),null,2));
    assert(value.height>=cardLayout(value).height);
    assert(editor.commitEdit({label:"JSON",patches:[{op:"putObject",value}]},editor.generation));
  }
  editor.undo();assert.deepEqual(editor.doc.objects[item.id],folded);
  editor.redo();assert.deepEqual(editor.doc.objects[item.id],table);
  const archive=await encodeProjectArchive(editor.doc,vault);
  for(const project of [await readProjectArchive(archive),decodeProject(encodeProject(editor.doc,vault))]){
    const reopened=project.document.objects[item.id];assert(isCard(reopened));
    assert.deepEqual(cardLayout(reopened),cardLayout(table));
    assert.deepEqual(changeJsonView(reopened,band(reopened).bodyStart,"code"),item);
  }
});

test("JSON controls are scoped to valid fences, support nested record sets and wrap narrow cells",()=>{
  const list=JSON.stringify({"other list":[{"a":"汉字😀".repeat(33),"b":null}],"details":{"rows":[{"nested":{"x":[1,2]}}]}});
  const label=["# 标题",jsonBody("not JSON"),jsonBody('{"x":1}'),jsonBody(list),"结尾"].join("\n");
  const item=newCard("markdown",{x:1,y:2},label,undefined,168);
  const blocks=cardBlocks(label);
  assert.equal(changeJsonView(item,blocks[1].bodyStart,"tree"),undefined);
  assert.equal(changeJsonView(item,blocks[2].bodyStart,"table"),undefined);
  const next=changeJsonView(item,blocks[3].bodyStart,"table")!;
  assert(next.label.startsWith(label.slice(0,blocks[3].start)));
  const {glyphs}=cardLayout(next),text=glyphs.map(g=>g.text).join("");
  assert(text.includes('$["other list"]')&&text.includes("$.details.rows"));
  assert(text.includes("汉字😀".repeat(33))&&text.includes('{"x":[1,2]}'));
  for(const g of glyphs)assert(g.x>=0&&g.x+g.width<=next.width&&g.baseline<next.height,g.text);
  for(const text of ['[1,2,3]','[{"a":1,"a":2}]','[null,{"a":1}]']){
    const card=newCard("markdown",item.at,jsonBody(text));
    assert.equal(changeJsonView(card,cardBlocks(card.label)[0].bodyStart,"table"),undefined);
  }
});

test("card wrapping fits mixed Chinese and shortcut keys as a line, keeping source offsets",()=>{
  for(const kind of ["sticky","markdown"] as const)for(const shortcut of ["（T）","(V)"]){
    const label="选择文字"+shortcut+"后，如果没有进行任何输入，不保留空白的文本框。";
    for(const width of [134,149,155,174,245,390]){
      const card=newCard(kind,{x:0,y:0},label,undefined,width);
      const {glyphs}=cardLayout(card);
      const rows=new Map<number,string>();
      for(const glyph of glyphs){
        assert.equal(label.slice(glyph.at,glyph.at+glyph.text.length),glyph.text);
        rows.set(glyph.baseline,(rows.get(glyph.baseline)??"")+glyph.text);
      }
      assert.equal([...rows.values()].join(""),label);
      assert([...rows.values()].some(row=>row.includes(shortcut)));
      for(const row of rows.values())assert(!/^[），。)]|[（(]$/u.test(row),row);
      if(width===390)assert([...rows.values()][0].includes("进行任何"));
    }
  }
});

test("wrapped styled runs use the remaining line width and preserve explicit line breaks",()=>{
  const card=newCard("markdown",{x:0,y:0},"**选择**文字（T）后，继续输入。\n\n下一段",undefined,166);
  const layout=cardLayout(card),first=layout.glyphs[0];
  assert.equal(layout.glyphs.filter(g=>g.baseline===first.baseline).map(g=>g.text).join(""),"选择文字（T）");
  assert.equal(layout.glyphs.at(-1)?.at,card.label.indexOf("下一段"));
});

test("list numbers clear the text and align to its baseline even at three digits",()=>{
  const {glyphs}=cardLayout(newCard("markdown",{x:0,y:0},"1. 甲\n10. 乙\n123. 丙\n  123. 丁"));
  for(const [i,g] of glyphs.entries())if(g.marker){
    const text=glyphs[i+1];
    assert.equal(g.baseline,text.baseline);
    assert(g.x+g.width<text.x);
    assert.equal(cardBlocks(g.text+" 内容")[0].marker,g.text);
  }
  assert(glyphs.at(-1)!.x>glyphs.at(-3)!.x);
});

test("tabs advance to aligned stops and keep their literal offsets in code and stickies",()=>{
  for(const kind of ["markdown","sticky"] as const){
    const body="\tA\n1\tB\n12\tC";
    const label=kind==="markdown"?"~~~\n"+body+"\n~~~":body;
    const item=newCard(kind,{x:0,y:0},label,undefined,450),{glyphs}=cardLayout(item);
    const letters=glyphs.filter(g=>/[A-C]/.test(g.text));
    assert.equal(letters.length,3);
    for(const g of letters)assert(Math.abs(g.x-letters[0].x)<.01);
    for(const g of glyphs.filter(g=>g.text==="\t")){
      assert.equal(label[g.at],"\t");
      const y=g.baseline-g.size*.32;
      assert.equal(cardOffsetAt(item,{x:g.x+g.width*.25,y}),g.at);
      assert.equal(cardOffsetAt(item,{x:g.x+g.width*.75,y}),g.at+1);
    }
  }
});

test("TeX in Markdown uses source offsets, skips code, escaped delimiters and currency, and keeps formatting outside math",()=>{
  const inline="$a_1*b_2*+c$",other="\\(x_1+x_2\\)",matrix="$$\n\\begin{bmatrix}a&b\\\\c&d\\end{bmatrix}\n$$";
  const source=["**面积 "+inline+"** 和 "+other,"$5 到 $10，\\$x\\$，\x60$x$\x60","~~~tex","$a$","~~~",
    matrix,"\\[x^2\\]","\\[\n\\sqrt{2}\n\\]","$$a+b$$","未闭合 $x","$$","正文"].join("\n");
  const rows=cardBlocks(source),math=rows.flatMap(b=>b.runs).filter(r=>r.math);
  assert.deepEqual(math.map(r=>r.text),[inline,other,matrix,"\\[x^2\\]","\\[\n\\sqrt{2}\n\\]","$$a+b$$"]);
  assert.equal(math[0].bold,true);assert(!math[0].italic);
  assert.equal(rows.filter(b=>b.kind==="math").length,4);
  assert.equal(rows.map(b=>source.slice(b.start,b.end)).join("\n"),source);
  for(const run of math){
    const start=run.at!,end=start+run.text.length;
    assert.equal(source.slice(start,end),run.text);
    assert.equal(formatMarkdown(source,{start,end},{mark:"bold"}),undefined);
    assert(!markdownState(source,{start:start+2,end:start+2}).canLink);
  }
  assert(!formatMarkdown(source,{start:math[2].at!,end:math[2].at!+4},{block:"h2"}));
  assert.equal(formatMarkdown("甲 $x_i$ 乙",{start:0,end:9},{mark:"bold"})?.source,"**甲 $x_i$ 乙**");
  assert(!cardLayout(newCard("sticky",{x:0,y:0},source)).glyphs.some(g=>g.formula));
});

test("offline inline and display SVG geometry is complete, reusable, fitted and hit-testable",()=>{
  const eq="$S=\\pi r^2$",block="$$\n\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}\n$$";
  const label=["圆 "+eq+"。","甲 $\\dfrac{1}{2}$ 乙",block,"\\[\\begin{bmatrix}a&b\\\\c&d\\end{bmatrix}\\]",
    "$$\\int_0^\\infty e^{-x^2}\\,dx=\\frac{\\sqrt{\\pi}}{2}$$","$\\mathbb{R}$","$\\text{面积}$"].join("\n");
  const item=newCard("markdown",{x:12,y:68},label),layout=cardLayout(item),math=layout.glyphs.filter(g=>g.formula);
  assert.equal(math.length,7);
  assert(math[0].formula!.shapes.length>=5); // both sides of the equals sign
  assert.strictEqual(math[0].formula,formulaFor(eq,false));
  assert.notStrictEqual(math[0].formula,formulaFor("$$S=\\pi r^2$$",true));
  assert(math.at(-1)!.formula!.shapes.some(s=>"text" in s&&s.text==="面积"));
  assert.equal(layout.glyphs.find(g=>g.text==="甲")!.baseline,math[1].baseline);
  assert.equal(layout.glyphs.find(g=>g.text==="乙")!.baseline,math[1].baseline);
  assert.equal(math[2].x+math[2].width/2,item.width/2);
  for(const [i,g] of math.entries()){
    const {top,height,width}=g.formula!,scale=g.width/width,y=g.baseline+top*scale;
    assert(y>=layout.blocks[i].top&&y+height*scale<=layout.blocks[i].bottom);
    const offset=cardOffsetAt(item,{x:g.x+g.width/2,y:y+1},true)!;
    assert(offset>g.at&&offset<g.at+g.text.length);
    assert.equal(label.slice(g.at,g.at+g.text.length),g.text);
  }
  const narrow=cardLayout({...item,width:160,label:"$$"+"x+".repeat(60)+"1$$"});
  assert.equal(narrow.glyphs.length,1);assert(narrow.glyphs[0].width<160);
  assert.deepEqual(JSON.parse(JSON.stringify(layout)),layout);
});

test("unsupported and invalid TeX stays editable and cannot break later expressions or a saved project",()=>{
  assert(formulaFor("$\\DeclareMathOperator{\\sample}{abc}\\sample$",false));
  assert.equal(formulaFor("$\\sample$",false),null);
  assert.equal(formulaFor("$"+"a".repeat(4097)+"$",false),null);
  const label="$\\missing{1}$\n$$\\frac{x}{$$\n$\\href{https://example.org}{x}$\n$\\sqrt{4}$";
  const item=newCard("markdown",{x:0,y:0},label),layout=cardLayout(item);
  assert.deepEqual(layout.glyphs.filter(g=>g.formula).map(g=>g.text),["$\\sqrt{4}$"]);
  assert.equal(layout.glyphs.map(g=>g.text).join(""),label.replaceAll("\n",""));
  const editor=new EditorSession(demo,{offset:{x:0,y:0},zoom:1}),vault=new AssetVault();
  assert(editor.commitEdit({label:"公式",patches:[{op:"putObject",value:item}]},editor.generation));
  const raw=encodeProject(editor.doc,vault);
  assert(!raw.includes('"shapes":'));
  const reopened=decodeProject(raw).document.objects[item.id];assert(isCard(reopened));
  assert.equal(reopened.label,label);assert.deepEqual(cardLayout(reopened),layout);
});

const source=["# 会议简报","","中文与 **粗体**、[链接](https://example.com)","- 项目一","2. 第二项","> 引用","```js","const n = 123;","```"].join("\n");
test("Markdown offsets, rich runs, visible blocks and measured wraps preserve authored source",()=>{
  const item=newCard("markdown",{x:4,y:7},"\uFEFF"+source.replaceAll("\n","\r\n"));
  assert.equal(item.label,source);
  const blocks=cardBlocks(item.label);assert.deepEqual(blocks.map(b=>b.kind),["heading","space","paragraph","list","list","quote","code"]);
  assert.equal(blocks.map(b=>source.slice(b.start,b.end)).join("\n"),source);
  assert(blocks[2].runs.some(r=>r.bold&&r.text==="粗体"));assert(blocks[2].runs.some(r=>r.link==="https://example.com"));
  const rich=cardLayout(item);assert(rich.glyphs.some(r=>r.link));assert.equal(rich.bands.length,2);assert(item.height>=rich.height);
  const long={...item,label:"## 跟进\n"+"数据 1234567890 会议 ".repeat(35)};
  assert(cardLayout({...long,width:180}).height>cardLayout(long).height);
  assert(!validCardStyle({...item.content,fontSize:-1}));assert(!validCardStyle({...item.content,color:"red"}));
});

test("Markdown thematic breaks occupy one row, preserve source and take precedence over lists",()=>{
  const lines=["-".repeat(71)+"  ","  * * *","_\t_ __","---","- -","--","- * -","___x","    ---","正文---"];
  const label=[...lines,"```","---","```"].join("\n"),blocks=cardBlocks(label);
  assert.deepEqual(blocks.map(b=>b.kind),["rule","rule","rule","rule","list","paragraph","list","paragraph","paragraph","paragraph","code"]);
  assert.equal(blocks.map(b=>label.slice(b.start,b.end)).join("\n"),label);
  const rule=lines[0],card=newCard("markdown",{x:0,y:0},rule+"\n正文");
  for(const width of [160,800]){
    const layout=cardLayout({...card,width}),[band]=layout.bands;
    assert.equal(band.kind,"rule");assert.equal(band.width,width-2*band.x);
    assert.equal(band.y+band.height/2,(layout.blocks[0].top+layout.blocks[0].bottom)/2);
    assert.equal(layout.glyphs[0].at,rule.length+1);
    assert.equal(layout.height,cardLayout({...card,width,label:"甲\n正文"}).height);
  }
  const range={start:0,end:card.label.length};
  assert.equal(formatMarkdown(card.label,range,{mark:"bold"})?.source,rule+"\n**正文**");
  assert.equal(formatMarkdown(card.label,range,{block:"h2"})?.source,rule+"\n## 正文");
  assert(!markdownState(rule,{start:1,end:2}).canLink);
});

test("bare Markdown URLs keep punctuation, formatting, UTF-16 positions and full wrapped hit targets",()=>{
  const first="https://例子.测试/文档_(版本)?q=_abc_&b=2#标题",second="www.example.org/a",third="http://localhost:8080/p";
  const label="📎（"+first+"），**"+second+"**.\n- ("+third+").";
  const runs=cardBlocks(label).flatMap(b=>b.runs).filter(r=>r.link);
  assert.deepEqual(runs.map(r=>r.link),[first,second,third]);
  assert(runs[1].bold);
  assert.equal(cardBlocks("**("+second+")**")[0].runs.find(r=>r.link)?.link,second);
  assert.equal(cardBlocks("_"+third+"_")[0].runs[0].link,third);
  const card={...newCard("markdown",{x:0,y:0},label),width:154,height:1800};
  const glyphs=cardLayout(card).glyphs;
  assert(new Set(glyphs.filter(g=>g.link===first).map(g=>g.baseline)).size>1);
  for(const g of glyphs){
    if(!g.marker)assert.equal(label.slice(g.at,g.at+g.text.length),g.text);
    assert.equal(stickyLinkAt(card,{x:g.x+g.width/2,y:g.baseline-g.size*.3}),g.link);
  }
  const range={start:0,end:second.length};
  assert.equal(formatMarkdown(second,range,{link:"https://other.test"})?.source,"["+second+"](https://other.test)");
});

test("Markdown does not auto-link inside code, math, explicit links or invalid addresses",()=>{
  const url="https://site.test/path";
  const source=["`"+url+"` $"+url+"$","["+url+"](https://target.test)","```",url,"```",
    "https://user:pass@site.test/ https://a:bad/ ftp://www.site.test www.invalid xwww.site.test"].join("\n");
  const links=cardBlocks(source).flatMap(b=>b.runs).filter(r=>r.link);
  assert.deepEqual(links.map(r=>[r.text,r.link]),[[url,"https://target.test"]]);
  assert.equal(links[0].marks?.length,1);
});

test("toolbox lists preserve their own content, title and checkmarks without programming",()=>{
  const editor=new EditorSession(demo,{offset:{x:0,y:0},zoom:1}),vault=new AssetVault();
  editor.programmingEnabled=false;
  const card=newCard("todo",{x:20,y:10},"打包\n[x] 订票");
  const value={...card,content:{...card.content,title:"出发前",readOnly:true}};
  assert(editor.commitEdit({label:"待办清单",patches:[{op:"putObject",value}]},editor.generation));
  const board=decodeProject(encodeProject(editor.doc,vault)).document;
  assert.deepEqual(board.objects[value.id],value);
  const group=buildScene(board,undefined,[value.id])[0];
  const lines=group.items.flatMap(p=>p.kind==="textBlock"?p.lines:[]);
  assert.deepEqual(lines,["出发前","1/2","打包","订票"]);
  assert(group.items.some(p=>p.kind==="textBlock"&&p.strike&&p.lines[0]==="订票"));
  assert(!validCardStyle({...value.content,kind:"sticky"}));
});

test("cards round-trip and copy without offering new ports, while legacy ports still resolve",()=>{
  const editor=new EditorSession(demo,{offset:{x:0,y:0},zoom:1}),vault=new AssetVault();
  const doc=newCard("markdown",{x:10,y:15},source),note=newCard("sticky",{x:90,y:130},"便签第一行\n明天继续");
  assert(editor.commitEdit({label:"放置",patches:[{op:"putObject",value:doc},{op:"putObject",value:note}]},editor.generation,[doc.id,note.id]));
  const before=editor.doc,wire=encodeProject(before,vault);assertDocument(JSON.parse(wire).document);
  assert.deepEqual(decodeProject(wire).document,JSON.parse(JSON.stringify(before)));assert.deepEqual(decodeProject(encodeProject(demo,vault)).document,demo);
  for(const item of [doc,note]){
    assert.deepEqual(shapePorts(item),[]);
    for(const portId of PORT_IDS)assert.deepEqual(resolveEndpoint(before,{kind:"anchor",objectId:item.id,portId}),
      portWorld(item,item.shape,portId));
    const group=buildScene(before,undefined,[item.id])[0];assert(group.items.some(p=>p.kind==="cardText"));assert(!group.items.some(p=>p.kind==="nodeLabel"));
  }
  const fragment=captureClipboard(before,[doc.id,note.id],vault)!;
  const restored=decodeClipboard(encodeClipboard(fragment));assert(restored);
  assert(pasteClipboard(editor,vault,restored,{anchor:{x:700,y:100}}));
  for(const id of editor.selectedIds){const item=editor.doc.objects[id];assert(isCard(item));assert([source,note.label].includes(item.label));assert(![doc.id,note.id].includes(id));}
  const pasted=editor.doc;editor.undo();assert.strictEqual(editor.doc,before);editor.redo();assert.strictEqual(editor.doc,pasted);
});

test("sticky links preserve literal text and offsets, including wrapped, aligned and paperless notes",()=>{
  const first="https://例子.测试/文档_(版本)?q=1&b=2#标题",second="www.example.com/path";
  const label="📎查看（"+first+"），还有 "+second+"。\n(http://localhost:8080/a).";
  for(const fill of ["transparent",defaultStickyFill]){
    const draft=newCard("sticky",{x:0,y:0},label,fill);
    const note={...draft,width:128,height:2000,content:{...draft.content,align:"right" as const}};
    const {glyphs}=cardLayout(note);
    assert.equal(glyphs.map(g=>g.text).join(""),label.replaceAll("\n",""));
    assert.deepEqual([...new Set(glyphs.map(g=>g.link).filter(Boolean))],[first,second,"http://localhost:8080/a"]);
    assert(new Set(glyphs.filter(g=>g.link===first).map(g=>g.baseline)).size>1);
    for(const g of glyphs){
      assert.equal(label.slice(g.at,g.at+g.text.length),g.text);
      const point={x:g.x+g.width/2,y:g.baseline-g.size*.3};
      assert.equal(stickyLinkAt(note,point),g.link);
      if(g.link)assert.equal(stickyLinkAt({...note,label:""},point),undefined);
    }
    assert.equal(stickyLinkAt(note,{x:0,y:glyphs[1].baseline}),undefined);
    assert.equal(stickyLinkAt(note,{x:glyphs[1].x,y:0}),undefined);
  }
  assert.equal(stickyLinkHref(first),new URL(first).href);
  assert.equal(stickyLinkHref(second),"https://www.example.com/path");
  assert.equal(stickyLinkHref("HTTP://EXAMPLE.ORG"),"http://example.org/");
});

test("only web URLs in sticky text are actionable, with no HTML or Markdown evaluation",()=>{
  const invalid=["javascript:alert(1)","file:///C:/a.txt","data:text/html,abc","mailto:x@test.org","ftp://www.example.org",
    "https://","https:///path","https://user:pass@example.org/","https://a:bad/","https://a\\b","https://a/\u202eabc",
    "https://a/\0","www.","www.invalid","https://a/"+"a".repeat(8192)];
  for(const text of invalid){
    assert.equal(stickyLinkHref(text),undefined);
    assert(!cardLayout(newCard("sticky",{x:0,y:0},text)).glyphs.some(g=>g.link));
  }
  const label='<a href="https://example.org/a">原文</a> [标题](https://example.org/b)';
  const {glyphs}=cardLayout(newCard("sticky",{x:0,y:0},label));
  assert.equal(glyphs.map(g=>g.text).join(""),label);
  assert.equal(glyphs.filter(g=>g.link).map(g=>g.text).join(""),"https://example.org/ahttps://example.org/b");
  const doc=newCard("markdown",{x:0,y:0},"[标题](https://example.org)");
  const glyph=cardLayout(doc).glyphs[0];
  assert.equal(stickyLinkAt(doc,{x:glyph.x+1,y:glyph.baseline}),undefined);
});

test("sticky text preserves literal Markdown and empty rows, with ink chosen from the painted background",()=>{
  const label="# 标题\n\n**数字123**\n- 中文",note=newCard("sticky",{x:0,y:0},label);
  const layout=cardLayout(note);
  assert.equal(layout.blocks.length,4);
  assert.equal(layout.glyphs.map(g=>g.text).join(""),label.replaceAll("\n",""));
  assert(layout.glyphs.every(g=>!g.marker&&!g.link&&g.size===note.content.fontSize));
  const legacy={...note,content:{...note.content,color:"#141414"}};
  assert.notEqual(cardInk({...legacy,fill:"#242424"},"light"),cardInk({...legacy,fill:"#fafafa"},"dark"));
});

test("new content grows by whole grid cells without rounding an explicitly supplied width",()=>{
  const at={x:7,y:9},text="需要保留的文字\n".repeat(20);
  for(const kind of ["sticky","markdown"] as const){
    const card=newCard(kind,at,text);
    assert.deepEqual(card.at,at);
    assert.equal(card.height,Math.ceil(cardLayout(card).height/22)*22);
    const exact=newCard(kind,at,text,undefined,317);
    assert.equal(exact.width,317);assert.equal(exact.height,cardLayout(exact).height);
  }
});
test("a text-fitted sticky sizes to the widest row and soft-wraps only above its width limit",()=>{
  const at={x:40,y:60},first="  # 备忘  ",middle="甲A 乙，".repeat(7),last="最后一行";
  const label=[first,"",middle,last,""].join("\n");
  const note=newFittedSticky(at,label.replaceAll("\n","\r\n")),layout=cardLayout(note);
  assert.equal(note.label,label);
  assert(note.width>newFittedSticky(at,first).width&&note.width<640);
  const line=note.content.fontSize*1.5;
  assert.deepEqual(layout.blocks.map(b=>Math.round((b.bottom-b.top)/line)),[1,1,1,1,1]);
  assert.equal(note.width%22,0);
  assert.equal(note.height,Math.ceil(layout.height/22)*22);
  const long="字".repeat(100),wide=newFittedSticky(at,[first,long,last].join("\n")),wrapped=cardLayout(wide);
  const rows=wrapped.blocks.map(b=>Math.round((b.bottom-b.top)/line));
  assert.equal(wide.width,638);
  assert.equal(rows[0],1);assert(rows[1]>1);assert.equal(rows[2],1);
  assert.equal(wrapped.glyphs.map(g=>g.text).join(""),first+long+last);
  assert.equal(wide.height,Math.ceil(wrapped.height/22)*22);
});

test("legacy text can become a sticky and switch paper without replacing the layer or reflowing",()=>{
  const editor=new EditorSession(demo,{offset:{x:0,y:0},zoom:1}),vault=new AssetVault();
  const text={...createText({x:37,y:64}),text:"第一行\n\n  **原样** \n",rotation:.3,background:"#d3e5c6",
    fontSize:22,fontFamily:"simsun" as const,fontWeight:700 as const,italic:true,align:"right" as const};
  assert(editor.commitEdit({label:"放置文字",patches:[{op:"putObject",value:text}]},editor.generation,[text.id]));
  const original=editor.doc;
  assert(convertTextAndSticky(editor,text.id,"sticky"));
  const converted=editor.doc,note=converted.objects[text.id];
  assert(isCard(note));assert.equal(note.label,text.text);
  assert.deepEqual(note.content,{kind:"sticky",fontSize:22,fontFamily:"simsun",fontWeight:700,italic:true,align:"right"});
  assert.equal(note.fill,text.background);assert.deepEqual(note.at,text.at);assert.equal(note.rotation,text.rotation);
  assert.deepEqual(converted.order,original.order);assert.deepEqual(editor.selectedIds,[text.id]);
  assert.deepEqual(decodeProject(encodeProject(converted,vault)).document,JSON.parse(JSON.stringify(converted)));
  editor.undo();assert.strictEqual(editor.doc,original);editor.redo();assert.strictEqual(editor.doc,converted);

  assert(convertTextAndSticky(editor,note.id,"text"));
  const restored=editor.doc,plain=restored.objects[text.id];
  assert.deepEqual(plain,{...note,fill:"transparent",strokeWidth:0});
  assert.equal(textConversionTarget(plain),"paper");
  assert(!convertTextAndSticky(editor,note.id,"text"));assert.strictEqual(editor.doc,restored);
  assert.deepEqual(restored.order,original.order);assert.deepEqual(editor.selectedIds,[text.id]);
  assert.deepEqual(decodeProject(encodeProject(restored,vault)).document,JSON.parse(JSON.stringify(restored)));
  editor.undo();assert.strictEqual(editor.doc,converted);editor.redo();assert.strictEqual(editor.doc,restored);
  assert(convertTextAndSticky(editor,note.id,"paper"));
  assert.deepEqual(editor.doc.objects[text.id],{...note,fill:defaultStickyFill});
});

test("switching paper respects protected layers and preserves group membership, bindings and long source",()=>{
  const editor=new EditorSession(demo,{offset:{x:0,y:0},zoom:1}),note=newFittedSticky({x:30,y:50},"便签");
  const commit=(patches:Parameters<EditorSession["commitEdit"]>[0]["patches"])=>editor.commitEdit({label:"准备",patches},editor.generation);
  assert(commit([{op:"putObject",value:note}]));
  const ready=editor.history;
  assert(editor.setLayerLocks([note.id],true));assert(!convertTextAndSticky(editor,note.id,"text"));
  assert(editor.setLayerLocks([note.id],false));assert(editor.setLayerVisibility([note.id],false));
  assert(!convertTextAndSticky(editor,note.id,"text"));assert(editor.setLayerVisibility([note.id],true));
  assert.strictEqual(editor.history,ready);
  const line=newConnector({kind:"anchor",objectId:note.id,portId:"north"},free({x:500,y:900}),"straight");
  assert(commit([{op:"putObject",value:line}]));
  const member=demo.order.find(id=>demo.objects[id].kind==="shape")!;
  assert(commit([{op:"setFlowGroups",members:{"sticky-group":[note.id,member]}}]));
  const grouped=editor.doc;
  assert(convertTextAndSticky(editor,note.id,"text"));
  assert.deepEqual(editor.doc.objects[note.id],{...note,fill:"transparent",strokeWidth:0});
  assert.deepEqual(editor.doc.flowGroups,grouped.flowGroups);
  assert.deepEqual(editor.doc.objects[line.id],line);
  assert.deepEqual(resolveEndpoint(editor.doc,line.from),resolveEndpoint(grouped,line.from));
  editor.undo();assert.strictEqual(editor.doc,grouped);
  const long={...note,id:"long-sticky",label:"a".repeat(MAX_TEXT_LENGTH+1)};
  assert(commit([{op:"putObject",value:long}]));
  assert(convertTextAndSticky(editor,long.id,"text"));
  assert.deepEqual(editor.doc.objects[long.id],{...long,fill:"transparent",strokeWidth:0});
});

test("paperless notes keep their custom text color and copy as borderless editable stickies",()=>{
  const editor=new EditorSession(demo,{offset:{x:0,y:0},zoom:1}),vault=new AssetVault();
  const note=newCard("sticky",{x:90,y:112},"中文\n**原样**","transparent");
  const plain={...note,content:{...note.content,color:"#3567bd",italic:true}};
  assert.equal(plain.strokeWidth,0);assert.equal(plain.width,352);
  assert.equal(cardInk(plain,"dark"),plain.content.color);
  assert.strictEqual(withCardPaper(plain,"transparent"),plain);
  const paper=withCardPaper(plain,"#c2ebd9");
  assert.equal(paper.strokeWidth,1);assert.notEqual(cardInk(paper,"dark"),plain.content.color);
  assert.deepEqual(withCardPaper(paper,"transparent"),plain);
  const md=newCard("markdown",note.at);
  assert.deepEqual(withCardPaper(md,"transparent"),{...md,fill:"transparent"});
  assert(editor.commitEdit({label:"无底色便签",patches:[{op:"putObject",value:plain}]},editor.generation,[plain.id]));
  const fragment=captureClipboard(editor.doc,[plain.id],vault)!;
  const restored=decodeClipboard(encodeClipboard(fragment));assert(restored);
  assert(pasteClipboard(editor,vault,restored,{anchor:{x:700,y:100}}));
  const copy=editor.doc.objects[editor.selectedIds[0]];
  assert(isCard(copy));assert.notEqual(copy.id,plain.id);
  assert.deepEqual(copy,{...plain,id:copy.id,at:copy.at});
});

test("painted graphemes map back into original nested Markdown and list syntax",()=>{
  const doc=newCard("markdown",{x:0,y:0},"## 标题\n1) __粗体 [入口](https://example.org)__\n\n`行内`");
  const layout=cardLayout(doc),g=layout.glyphs.find(g=>g.text==="入口")!;
  assert.equal(cardOffsetAt(doc,{x:g.x+.1,y:g.baseline-g.size*.3},true),doc.label.indexOf("入口"));
  assert.equal(cardOffsetAt(doc,{x:g.x+g.width-.1,y:g.baseline-g.size*.3},true),doc.label.indexOf("入口")+2);
  assert.equal(cardOffsetAt(doc,{x:doc.width-2,y:g.baseline},true),undefined);
  for(const glyph of layout.glyphs.filter(g=>!g.marker))assert.equal(doc.label.slice(glyph.at,glyph.at+glyph.text.length),glyph.text);
});

test("escaped topic punctuation displays literally and keeps source offsets through formatting",()=>{
  const source="# \\[规划\\] \\*保留\\* \\<标签\\> \\\\n";
  const item=newCard("markdown",{x:0,y:0},source);
  const literal="[规划] *保留* <标签> \\n";
  assert.equal(cardBlocks(item.label)[0].runs.map(run=>run.text).join(""),literal);
  const glyphs=cardLayout(item).glyphs;
  assert(glyphs.every(glyph=>source.slice(glyph.at,glyph.at+glyph.text.length)===glyph.text));
  const bold=formatMarkdown(source,{start:3,end:source.length},{mark:"bold"})!;
  const runs=cardBlocks(bold.source)[0].runs;
  assert.equal(runs.map(run=>run.text).join(""),literal);
  assert(runs.every(run=>run.bold));
});

test("Markdown paragraph actions preserve the source selection, indentation and fenced code",()=>{
  const source="## 会议\n  - 任务\n保留正文\n\x60\x60\x60js\n原文\n\x60\x60\x60";
  const r={start:source.indexOf("会议"),end:source.indexOf("任务")+2};
  const edit=formatMarkdown(source,r,{block:"number"})!;
  assert.equal(edit.source,"1. 会议\n  2. 任务\n保留正文\n\x60\x60\x60js\n原文\n\x60\x60\x60");
  assert.equal(edit.source.slice(edit.start,edit.end),"会议\n  2. 任务");
  assert.equal(markdownState(edit.source,{start:edit.start,end:edit.start}).block,"number");
  const code=source.indexOf("原文");assert.equal(formatMarkdown(source,{start:code,end:code+2},{mark:"bold"}),undefined);
});
test("inline toggles preserve surrounding glyphs and combine emphasis on the selected substring only",()=>{
  const source="混排 Ab中文与 \x60code\x60 及 [参考](https://example.org)";
  const at=source.indexOf("Ab"),bold=formatMarkdown(source,{start:at,end:at+4},{mark:"bold"})!;
  const italic=formatMarkdown(bold.source,{start:bold.start+1,end:bold.end},{mark:"italic"})!;
  const flags=(s:string)=>cardBlocks(s).flatMap(b=>b.runs).flatMap(r=>[...r.text].map(c=>[c,!!r.bold,!!r.italic]));
  const chars=flags(italic.source);
  assert.equal(chars.map(v=>v[0]).join(""),"混排 Ab中文与 code 及 参考");
  assert.deepEqual(chars.slice(3,7),[["A",true,false],["b",true,true],["中",true,true],["文",true,true]]);
  assert.equal(markdownState(italic.source,italic).italic,true);
  const withoutBold=formatMarkdown(italic.source,italic,{mark:"bold"})!;
  assert.deepEqual(flags(withoutBold.source).slice(3,7),[["A",true,false],["b",false,true],["中",false,true],["文",false,true]]);
  const reverse=formatMarkdown(source,{start:at,end:at+4},{mark:"italic"})!;
  const inWord=formatMarkdown(reverse.source,{start:reverse.start+1,end:reverse.end-1},{mark:"bold"})!;
  assert.deepEqual(flags(inWord.source).slice(3,7),[["A",false,true],["b",true,true],["中",true,true],["文",false,true]]);
});
test("links use the selected text or caret, keep existing markup and expose the resulting range",()=>{
  const spaced=formatMarkdown("甲 ab 乙",{start:1,end:5},{mark:"bold"})!;
  assert.equal(spaced.source,"甲 **ab** 乙");assert.equal(markdownState("plain",{start:2,end:2}).canMark,false);
  const mixed="[A **B** C](https://old.test)";
  assert.equal(formatMarkdown(mixed,{start:1,end:mixed.indexOf("C")+1},{link:"https://new.test"})?.source,mixed.replace("old.test","new.test"));
  const source="一 [**说明**](https://old.test) 二";
  const at=source.indexOf("说明");
  const edit=formatMarkdown(source,{start:at,end:at+2},{link:"https://new.test"})!;
  assert.equal(edit.source,source.replace("old.test","new.test"));assert.equal(edit.source.slice(edit.start,edit.end),"说明");
  const linked=formatMarkdown("版本甲",{start:2,end:3},{link:"https://m.test"})!;
  assert.equal(linked.source,"版本[甲](https://m.test)");assert.equal(linked.source.slice(linked.start,linked.end),"甲");
  const caret=formatMarkdown("",{start:0,end:0},{link:"https://m.test"})!;
  assert.equal(caret.source,"[https://m.test](https://m.test)");assert.equal(markdownState(caret.source,caret).link,"https://m.test");
});
