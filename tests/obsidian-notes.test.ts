import {test} from "node:test";
import assert from "node:assert/strict";
import type {TFile} from "obsidian";
import {cardBlocks,cardLayout,cardOffsetAt,newCard} from "../features/card-content.ts";
import {wikiLinks} from "../platform/obsidian/board-links.ts";
import {excerptLabel} from "../platform/obsidian/note-card.ts";
import {calloutTitle,displayNoteLine} from "../platform/obsidian/note-display.ts";
import {insertVaultFiles} from "../obsidian-plugin/src/notes-insert.ts";
import {readNoteMedia} from "../obsidian-plugin/src/note-media.ts";
import {canOpenInVault, droppedTargets, excerptByteLimit, exportPath, isVaultDrag, noteExcerpt, noteTarget, visibleCenter} from "../obsidian-plugin/src/notes-model.ts";

test("note layouts retain task state, callout titles and original Wiki link hit targets without rewriting Markdown",()=>{
  const source=["**10:30** 换书","123123123","","- [x] 已分类","- [ ] 待归还",
    "> [!example]- 今日推荐","> 见 [[市集/余书#去向|另一篇笔记]]","> [!tip]","![[市集/书架#^shelf]]",
    "~~~","- [x] 原始代码","> [!example] 示例","~~~"].join("\n");
  const label=excerptLabel("[[市集/换书规则.md]]",source);
  const card=newCard("markdown",{x:0,y:0},label,undefined,500);
  const {glyphs}=cardLayout(card);
  assert.equal(card.label,label);
  assert.deepEqual(glyphs.filter(g=>g.marker).map(g=>g.text),["☑","☐"]);
  assert(glyphs.find(g=>g.text==="已分类")?.strike);
  assert(!glyphs.find(g=>g.text==="待归还")?.strike);
  const text=glyphs.map(g=>g.text).join("");
  assert(text.includes("123123123")&&text.includes("今日推荐")&&text.includes("提示"));
  assert(!text.includes("[!example]-")&&text.includes("[!example] 示例")&&text.includes("[x] 原始代码"));
  for(const [name,path] of [["另一篇笔记","市集/余书#去向"],["书架#^shelf","市集/书架#^shelf"],["换书规则","市集/换书规则.md"]]){
    const glyph=glyphs.findLast(g=>g.text===name)!;
    assert(glyph,name);
    assert.equal(label.slice(glyph.at,glyph.at+name.length),name);
    const at=cardOffsetAt(card,{x:glyph.x+glyph.width/2,y:glyph.baseline-glyph.size*.32},true);
    assert.notEqual(at,undefined);
    assert.equal(wikiLinks(label,at).next().value,path);
  }
  const ordinary=cardLayout(newCard("markdown",{x:0,y:0},source));
  assert(ordinary.glyphs.some(g=>g.text==="[!example]-"));
});

test("the picker inserts at the center of the visible frame, in frame coordinates",()=>{
  const viewport={innerWidth:1080,innerHeight:720};
  assert.deepEqual(visibleCenter({left:200,right:1000,top:64,bottom:664},viewport),{x:400,y:300});
  assert.deepEqual(visibleCenter({left:-60,right:880,top:120,bottom:800},viewport),{x:500,y:300});
  assert.equal(visibleCenter({left:1100,right:1300,top:48,bottom:380},viewport),undefined);
  assert.equal(visibleCenter({left:0,right:0,top:0,bottom:0},viewport),undefined);
});

function selectionFixtures() {
  const files=new Map<string,TFile>();
  const add=(path:string)=>{
    const name=path.split("/").at(-1)!;
    const file={path,name,extension:name.split(".").at(-1)!,stat:{size:4}} as TFile;
    files.set(path,file);
    return file;
  };
  const events:unknown[][]=[];
  const bytes=Uint8Array.of(0,1,2,255).buffer;
  const frame={
    note(...args:unknown[]){events.push(["note",...args]);},
    file(...args:unknown[]){events.push(["file",...args]);},
  };
  const vault={
    getFileByPath:(path:string)=>files.get(path)??null,
    cachedRead:async()=>"# 说明\n**摘要**",
    readBinary:async()=>bytes,
  };
  return {vault,frame,add,events,bytes};
}

test("picker and drops share Markdown excerpts, exact source paths, image and attachment bytes",async()=>{
  const {vault,frame,add,events,bytes}=selectionFixtures();
  add("甲组/说明.md");
  const note=add("乙组/说明.md"), image=add("图.png"), doc=add("资料/附件.pdf");
  const center=()=>({x:240,y:190});
  assert.equal(await insertVaultFiles(vault,frame,[{file:note,subpath:""}],center),undefined);
  assert.equal(await insertVaultFiles(vault,frame,[{file:image,subpath:""},{file:doc,subpath:""}],center),undefined);
  assert.deepEqual(events,[
    ["note",note.path,240,190,"# 说明\n**摘要**"],
    ["file",image.path,bytes,240,190],
    ["file",doc.path,bytes,286,224],
  ]);
});

test("late picker reads cannot insert after switching frames or replacing the selected vault file",async()=>{
  const {vault,frame,add,events,bytes}=selectionFixtures();
  let active=true;
  const file=add("报告.pdf"), item={file,subpath:""};
  const destination=()=>active?{x:120,y:80}:undefined;
  vault.readBinary=async()=>{active=false;return bytes;};
  await insertVaultFiles(vault,frame,[item],destination);
  active=true;
  vault.readBinary=async()=>{add(file.path);return bytes;};
  assert.match((await insertVaultFiles(vault,frame,[item],destination))!,/替换/);
  const note=add("旧笔记.md");
  vault.cachedRead=async()=>{active=false;return "不应出现在新画板中";};
  await insertVaultFiles(vault,frame,[{file:note,subpath:""}],destination);
  assert.deepEqual(events,[]);
});

test("only an opted-in whole note can carry media, and only into the original frame",async()=>{
  const {vault,frame,add,events,bytes}=selectionFixtures();
  const file=add("计划.md"), item={file,subpath:""};
  const media={source:"![[a.png]]",files:[{path:"a.png",name:"a.png",data:bytes}]};
  let active=true, reads=0;
  const dest=()=>active?{x:30,y:40}:undefined;
  const read=async()=>{reads++;return media;};
  await insertVaultFiles(vault,frame,[item],dest);
  await insertVaultFiles(vault,frame,[{file,subpath:"#计划"}],dest,read);
  assert.equal(reads,0);
  await insertVaultFiles(vault,frame,[item],dest,read);
  assert.equal(reads,1);
  await insertVaultFiles(vault,frame,[item],dest,async()=>{active=false;return media;});
  assert.deepEqual(events,[
    ["note",file.path,30,40,"# 说明\n**摘要**"],
    ["note",file.path+"#计划",30,40,"# 说明\n**摘要**"],
    ["note",file.path,30,40,undefined,media],
  ]);
});

test("unresolved attachments never cause the entire note to be copied",async()=>{
  const {vault,add}=selectionFixtures();
  const file=add("计划.md");
  vault.cachedRead=async()=>"---\nsecret: 1\n---\n![[missing.png]]";
  const app={vault,metadataCache:{getFirstLinkpathDest:()=>null}};
  assert.equal(await readNoteMedia(app as unknown as Parameters<typeof readNoteMedia>[0],file.path),undefined);
});

test("plain text drags do not trigger vault lookup based on filenames or selected link text",()=>{
  const uri="obsidian://open?vault=Journal&file=Note.md";
  for(const text of ["Note.md","📄 文档.pdf","[[Note.md]]","a\nNote.md","https://example.org/Note.md",uri+"\n备注"])
    assert.equal(isVaultDrag(text,""),false,text);
  assert.equal(isVaultDrag("Note.md","# comment\r\n"+uri),true);
  assert.equal(isVaultDrag(uri+"\n"+uri,""),true);
});

test("note targets preserve vault folders, headings and block references",()=>{
  assert.equal(noteTarget(" 需要准备.md "),"需要准备.md");
  assert.equal(noteTarget("[[项目一/会议#总结|回顾]]"),"项目一/会议#总结");
  assert.equal(noteTarget("![[项目一/会议#^todo]]"),"项目一/会议#^todo");
  for(const invalid of [
    "", "#heading", "[[]]", "[[one]][[two]]", "a\nb", "file:///book.md", "https://host/note",
    "javascript:alert(1)", "obsidian://open?file=a", "../private", "/abs.md", "a/../b", "a\\b",
    "<img>", "a".repeat(2049),
  ])assert.equal(noteTarget(invalid),undefined,invalid);
});

test("drag payloads recognize note links and reject unrelated text and foreign vaults",()=>{
  assert.deepEqual(droppedTargets("项目一/会议.md","","笔记"),["项目一/会议.md"]);
  assert.deepEqual(droppedTargets("[[会议|计划]]","","笔记"),["会议"]);
  const uri="obsidian://open?vault=Journal&file=first%20note%23Heading";
  assert.deepEqual(droppedTargets("","# comment\r\n"+uri,"Journal"),["first note#Heading"]);
  assert.deepEqual(droppedTargets(uri,"","Journal"),["first note#Heading"]);
  assert.deepEqual(droppedTargets(uri,"","另一库"),[]);
  assert.deepEqual(droppedTargets("https://example.com/other.md","","笔记"),[]);
  assert.deepEqual(droppedTargets("只是几句话","","笔记"),[]);
});

test("explorer multi-select accepts mixed vault files exactly once in order",()=>{
  const files=["会议 计划","项目/照片.png","报告.pdf","统计.csv","会议 计划"];
  const urls=files.map(path=>"obsidian://open?vault=TestVault&file="+encodeURIComponent(path));
  assert.deepEqual(droppedTargets(urls.join("\n"),urls.join("\r\n"),"TestVault"),files.slice(0,4));
  assert.deepEqual(droppedTargets("![[图片.png|200]]\n[文档](a%20b.pdf#page=2)\n录音.wav","","TestVault"),
    ["图片.png","a b.pdf#page=2","录音.wav"]);
  assert.deepEqual(droppedTargets("[文件](../outside.md)\n[文件](file:///outside.pdf)\n[坏链接](%GG.png)","","TestVault"),[]);
});

test("only internally rendered vault formats can be opened by a card",()=>{
  for(const ext of ["md","canvas","mgcanvas","PDF","png","mp4","wav"])assert.equal(canOpenInVault(ext),true);
  for(const ext of ["exe","cmd","bat","lnk","url","js","htm","svg.exe",""])assert.equal(canOpenInVault(ext),false);
});

test("note cards summarize visible prose without YAML, code, media or link markup",()=>{
  const note=["---","private: metadata","---","# 舞台安排","![[照片.png]]","~~~js","secret();","~~~",
    "先读 [[资料/清单|工作清单]]，再看 [排期](Plan.md)。","- [ ] **准备** ![图片](banner.png) 场地"].join("\r\n");
  assert.equal(noteExcerpt(note),"# 舞台安排\n先读 工作清单，再看 排期。\n- [ ] **准备** 场地");
  assert.equal(noteExcerpt("🎨".repeat(200)),"🎨".repeat(139)+"…");
  assert.equal(noteExcerpt("![[照片.png]]\n```\ncode\n```"),undefined);
  assert.equal(noteExcerpt("---\nprivate: 1"),undefined);
  assert.equal(noteExcerpt("---\nexcalidraw-plugin: parsed\n---\nDrawing data"),undefined);
  assert.equal(noteExcerpt("%%\nprivate\n%%\n<!--\nhidden\n-->\nVisible"),"Visible");
  assert.equal(noteExcerpt("x".repeat(excerptByteLimit+1)),undefined);
});

test("Obsidian excerpts preserve callout titles, task state and numbered steps in card Markdown",()=>{
  const note=["# 换书规则","> [!example]- **换书示例**","> 1. 带上 [[书单|图书]]。","> 2) 领取号码牌。",
    "> - [x] 核对书名","> * [ ] 归还号码牌","","换书结束。","","","下次再见。"].join("\r\n");
  const excerpt=noteExcerpt(note);
  assert.equal(excerpt,["# 换书规则","> [!example]- **换书示例**","> 1. 带上 图书。","> 2) 领取号码牌。",
    "> - [x] 核对书名","> * [ ] 归还号码牌","","换书结束。","","下次再见。"].join("\n"));
  const blocks=cardBlocks(excerptLabel("[[规则.md]]",excerpt));
  assert.deepEqual(blocks.map(b=>b.kind),["heading","space","heading","quote","quote","quote","quote","quote",
    "space","paragraph","space","paragraph","space","quote"]);
  assert(blocks[3].runs.some(r=>r.bold&&r.text==="换书示例"));
  assert.equal(blocks.at(-1)?.runs[0].text,"[[规则.md]]");
});

test("excerpt lines support folded and custom callouts without consuming ordinary links or list nesting",()=>{
  assert.equal(calloutTitle("EXAMPLE"),"示例");
  assert.equal(calloutTitle("project-news"),"project-news");
  assert.equal(displayNoteLine("> [!Example]+"),"> [!Example]+");
  assert.equal(displayNoteLine("> [!custom|wide]-换书要求"),"> [!custom]- 换书要求");
  assert.equal(displayNoteLine("[!note] 旧摘录"),"> [!note] 旧摘录");
  assert.equal(displayNoteLine("- [x]验收"),"- [x] 验收");
  for(const line of ["[!note](Note.md)","[!name]: doc.md","[x](done.md)","[[规则]]","普通 [!example] 文本"])
    assert.equal(displayNoteLine(line),line);
  const list=["- 新书","  * 小说","+ 二手书","1. [X] 验收","- [ ] 上架","[x] 整理 ^done"].join("\n");
  assert.equal(noteExcerpt(list),"- 新书\n  * 小说\n+ 二手书\n1. [X] 验收\n- [ ] 上架\n- [x] 整理");
  const quoted="> [!tip]\n> - 开始\n>   - 后续\n>\n> 补充。";
  assert.equal(noteExcerpt(quoted),quoted);
});

test("quotes and lists cannot expose skipped code, private comments or media through an excerpt",()=>{
  const note=["> [!warning]","> ~~~ts","> private();","> ~~~","> %%","> 秘密","> %%",
    "> <!--","> 注释","> -->",">     code","> ![[图.png]]","- [ ] ![图](hidden.png)",
    "```md","> ```","- [ ] private task","```","- [ ] 公开"].join("\n");
  assert.equal(noteExcerpt(note),"> [!warning]\n- [ ] 公开");
  assert.equal(noteExcerpt("正文\0秘密"),undefined);
});

test("excerpt privacy filters multiline annotations, code and link destinations before applying the limit",()=>{
  const note=["\uFEFF---","private: secret","---","## **交接** %%隐私",
    "> [!secret]","隐私%% 开始","见 [[私密位置/计划.md#地址|**日程**]] 和 [清单](https://secret/a(b(c)))。",
    "参考 [[私密位置/书目.md#^shelf]]、[手册][private]。","[private]: secret.md",
    "> [!note|secret]+ 提示","> 注意 <!-- secret","secret --> 安全","缺页 \x60\x60secret \x60 info\x60\x60 请补。"].join("\n");
  assert.equal(noteExcerpt(note),"## **交接**\n开始\n见 **日程** 和 清单。\n参考 书目、手册。\n> [!note]+ 提示\n> 注意\n安全\n缺页 请补。");
  assert.equal(noteExcerpt("%%\n> [!secret] secret\n%%\n![[private|width]]\n![alt](folder/img(1).png)"),undefined);
  assert.equal(noteExcerpt(["见 [清单](","  private/file.md",")","说明 [资料][key]","[key]:",
    "  secret/path.md","  'private title'","obsidian://open?file=secret","结束"].join("\n")),"见 清单\n说明 资料\n结束");
});

test("excerpt limits include the ellipsis and never cut a task, callout or bold marker",()=>{
  const exact="🎨".repeat(140);
  assert.equal(noteExcerpt(exact+"\n%%secret%%\n![[secret]]"),exact);
  assert.equal(noteExcerpt(exact+"\n多一行"),"🎨".repeat(139)+"…");
  assert.equal(noteExcerpt("🎨".repeat(137)+"\n- [ ] 清单"),"🎨".repeat(137)+"…");
  assert.equal(noteExcerpt("🎨".repeat(133)+"\n> [!example] 示例"),"🎨".repeat(133)+"…");
  const prefix="## 今日\n> [!example] 推荐\n> - [x] ";
  const clipped=noteExcerpt(prefix+"**"+"🎨".repeat(200)+"**");
  assert.equal(clipped,prefix+"**"+"🎨".repeat(140-prefix.length-5)+"**…");
  assert.equal(Array.from(clipped!).length,140);
  assert.equal(noteExcerpt("字".repeat(137)+"**会超出**"),"字".repeat(137)+"…");
});

test("branch titles cannot create a Markdown export outside the board folder",()=>{
  assert.equal(exportPath("图/画板.mgcanvas","会议.md"),"图/会议.md");
  assert.equal(exportPath("画板.mgcanvas","会议",1),"会议 (1).md");
  assert.equal(exportPath("图/画板.mgcanvas","../其他/文档"),"图/其他 文档.md");
  assert.equal(exportPath("图/画板.mgcanvas","..\\CON.md"),"图/_CON.md");
  assert.equal(exportPath("画板.mgcanvas"," .. "),"画板笔记.md");
  assert.equal(exportPath("画板.mgcanvas","🎨".repeat(81)),"🎨".repeat(80)+".md");
});
