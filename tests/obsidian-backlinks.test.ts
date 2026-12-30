import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {BacklinkIndex,NoteAliases,type IndexedLink} from "../obsidian-plugin/src/backlinks-index.ts";
import {BacklinkScanner} from "../obsidian-plugin/src/backlinks-scan.ts";
import {BoardSearchScope} from "../obsidian-plugin/src/backlinks-query.ts";
import {boardLinks,boardReferences,boardTags,refinesBoardSearch,searchBoardText,vaultRelativeTarget,wikiLinks} from "../platform/obsidian/board-links.ts";
import {decodeProject} from "../platform/project.ts";
import {demo} from "../app/demo.ts";
import {EditorSession} from "../session/editor.ts";
import {AssetVault} from "../features/image-assets.ts";
import {commitCanvasFiles} from "../features/attachments.ts";
import {createTable} from "../features/table.ts";
import {newCard} from "../features/card-content.ts";
import {encodeProjectArchive, readProjectStructure} from "../platform/project-archive.ts";

type FileRef = {path: string; extension: string; stat: {mtime: number; ctime: number; size: number}};
function setup() {
  const files = new Map<string, FileRef>();
  function add(path: string) {
    const file = {path, extension: path.split(".").at(-1)!, stat: {mtime: 10, ctime: 2, size: 100}};
    files.set(path, file);
    return file;
  }
  function index(aliases: [string, string][] = [],frontmatter?:NoteAliases<FileRef>) {
    return new BacklinkIndex<FileRef>(
      path => files.get(path) ?? files.get(path + ".md") ?? null,
      path => files.get(path) ?? null, aliases,frontmatter);
  }
  function move(state: BacklinkIndex<FileRef>, file: FileRef, path: string) {
    files.delete(file.path);
    state.rename(file.path, path);
    file.path = path;
    files.set(path, file);
  }
  return {add, files, index, move};
}

test("Obsidian navigation and scans share ordered Markdown, Wiki, heading and block targets",()=>{
  const mixed="[[甲]]\r\n%% [[隐藏]] %% [第二项](B%20C.md#章节) 和 [[丙|第三项]]";
  assert.equal(wikiLinks(mixed,mixed.indexOf("第二项")).next().value,"B C.md#章节");
  assert.equal(wikiLinks(mixed,mixed.indexOf("第三项")).next().value,"丙");
  assert.equal(wikiLinks(mixed,mixed.indexOf("隐藏")).next().value,undefined);
  assert.equal(wikiLinks(mixed,mixed.indexOf("和")).next().value,undefined);
  const text=[
    "先看 [会议](项目/周%20会.md#%E5%B0%8F%E7%BB%93) 再看 ![[书#目录#章节|说明]]",
    "![图](<资料/路线 图.png>) [任务](../笔记/计划(二).md#^abc-2 \"提示\") [[卡片\\|表格别名]]",
    "\\[[转义]] `[[代码]]` <!-- [[注释]] --> [坏链接](%XX) [网页](https://example.com) [[#本页]]",
    "~~~js","[[代码块]]","~~~","%% [[跨行","注释]] [[笔记]] %% [[公开]]",
    "[远程](https%3A%2F%2Fexample.com) [网络](//server/a) [[file:foo]]",
  ].join("\n");
  assert.deepEqual([...wikiLinks(text)],["项目/周 会.md#小结","书#目录#章节","资料/路线 图.png","../笔记/计划(二).md#^abc-2","卡片","公开"]);
  const source="项目/画板/示例.mgcanvas";
  assert.equal(vaultRelativeTarget("../笔记/计划.md#^abc-2",source),"项目/笔记/计划.md#^abc-2");
  assert.equal(vaultRelativeTarget("./本地#标题",source),"项目/画板/本地#标题");
  assert.equal(vaultRelativeTarget("项目/笔记",source),"项目/笔记");
  for (const unsafe of ["../../../库外.md","..//根.md","./目录/../笔记.md","./","../#标题"])
    assert.equal(vaultRelativeTarget(unsafe,source),undefined);
});

test("Obsidian indexes ownership across cells, calendar, Gantt and linked tasks without exposing scripts",()=>{
  const doc=decodeProject(readFileSync(new URL("../docs/fixtures/Task-Links.mgcanvas",import.meta.url),"utf8")).document;
  const {month,schedule,plan}=doc.objects;
  assert(month.kind==="calendar" && schedule.kind==="gantt" && plan.kind==="mindmap");
  const table=createTable({x:0,y:0});
  const modified={...doc,objects:{
    ...doc.objects,
    month:{...month,entries:{"2026-12-02":"[[周报]] #项目/冬季"},holidays:{"2026-12-03":"[[纪念日]]"},
      taskLinks:[{key:"check",date:"2026-12-03",progress:0,text:"[确认](负责人.md#^abc)"}]},
    schedule:{...schedule,title:"[[周报]]",tasks:schedule.tasks.map(t=>({...t,text:"[[排班]]"}))},
    plan:{...plan,summaries:[{id:"summary",topicIds:[plan.rootId],text:"[[总结]]"}]},
    [table.id]:{...table,cells:[[{text:"[[周报]] #项目/冬季"},{text:"[周报](周报)"}]]},
  }};
  Object.assign(modified,{scriptLibrary:{source:"[[隐藏]] #机密"}});
  const refs=boardReferences(modified);
  assert.deepEqual(refs.filter(ref=>ref.target==="周报").map(ref=>ref.id),["schedule","month",table.id]);
  assert.deepEqual(new Set(boardLinks(modified)),new Set(["周报","纪念日","负责人.md#^abc","排班","总结"]));
  assert.deepEqual(searchBoardText(modified,"#项目 周报").map(m=>m.id),["month",table.id]);
  assert.deepEqual(searchBoardText(modified,"隐藏"),[]);
});

test("Obsidian board text search matches NFC, nested whole tags and one bounded excerpt per object",()=>{
  const text="中文 #Meet/Review #会议/12 #✨ #123 ## [[开会#机密]] [读](记录.md#机密) %% #私有 %% `#代码` \\#示例";
  assert.deepEqual([...boardTags(text)],["Meet/Review","会议/12","✨"]);
  const card=newCard("markdown",{x:0,y:0},"前İe\u0301".repeat(1024)+"Cafe\u0301 "+text+"后".repeat(1024));
  const objects={[card.id]:{...card,note:"咖啡 #Meet/Review"}};
  const doc={...demo,objects,order:[card.id]};
  for (const query of ["CAFÉ","#meet","tag:Meet/REVIEW","tag:#会议","#✨","#MEET CAFÉ"]) {
    const matches=searchBoardText(doc,query);
    assert.equal(matches.length,1,query);
    assert.equal(matches[0].id,card.id);
    assert(matches[0].text.length<=122);
    assert.match(matches[0].text,/Café/);
  }
  for (const query of ["#me","#会议/1","#123","#机密","#私有","#代码","#示例","  "])
    assert.deepEqual(searchBoardText(doc,query),[],query);
});

test("Obsidian resolves frontmatter aliases only when unique, after exact paths and rename history",()=>{
  const {add,index,move,files}=setup();
  const board=add("团队/流程.mgcanvas"),a=add("甲.md"),b=add("乙.md");
  const names=new Map([[a,["ALPHA","小组"]],[b,["小组"]]]);
  const aliases=new NoteAliases(()=>[...files.values()],file=>names.get(file)??null);
  const state=index([],aliases);
  state.set(board,[{target:"alpha#标题",id:"one"},{target:"小组",id:"two"}]);
  state.rebuild();
  assert.deepEqual(state.sources(a),[{board,ids:["one"]}]);
  assert.deepEqual(state.sources(b),[]);
  assert.equal(aliases.update(a),false);
  names.set(a,["ALPHA"]);
  assert.equal(aliases.update(a),true);
  state.rebuild();
  assert.deepEqual(state.sources(b),[{board,ids:["two"]}]);
  const real=add("alpha.md");
  assert.equal(state.resolve("alpha",board),real);
  move(state,real,"其他.md");
  assert.equal(state.resolve("alpha",board),real);
  aliases.remove(b);
  assert.equal(state.resolve("小组",board),undefined);
});

test("Obsidian resolves each changed board once across scan batches and preserves other source lists",()=>{
  const {add,files}=setup();
  const notes=["A.md","B.md","C.md","D.md"].map(add);
  const boards=Array.from({length:5000},(_,i)=>add("画板"+i+".mgcanvas"));
  let calls=0;
  const index=new BacklinkIndex<FileRef>(path=>{calls++;return files.get(path)??null;},path=>files.get(path)??null,[]);
  for (const [i,board] of boards.entries()) {
    index.set(board,notes.map(note=>({id:"card",target:note.path})));
    if (i%100===99) index.sync(false);
  }
  assert.equal(calls,20000);
  const sources=index.sources(notes[0]);
  assert.equal(sources.length,5000);
  assert.strictEqual(index.sources(notes[0]),sources);
  const extra=add("额外画板.mgcanvas");
  index.set(extra,["B.md"]);
  index.sync();
  assert.strictEqual(index.sources(notes[0]),sources);
  calls=0;
  for (let i=0;i<20;i++) {
    index.set(boards[0],notes.map(note=>({id:"card"+i,target:note.path})));
    index.sync();
  }
  assert.equal(calls,80);
  assert.deepEqual(index.sources(notes[0]).find(row=>row.board===boards[0])?.ids,["card19"]);
  index.remove(boards[0]);
  index.sync();
  assert.equal(index.sources(notes[0]).length,4999);
});

test("Obsidian incremental alias counts survive other updates and prune the last removed owner",()=>{
  const {add,index,move}=setup(),state=index();
  const a=add("a.mgcanvas"),b=add("b.mgcanvas"),note=add("会议.md");
  state.set(a,["会议.md","会议"]);
  state.set(b,["会议"]);
  move(state,note,"周会.md");
  const aliases=[["会议.md","周会.md"]];
  assert.deepEqual(state.rebuild(false),aliases);
  state.remove(a);
  assert.deepEqual(state.sync(),aliases);
  assert.deepEqual(state.boards(note),[b]);
  state.set(b,["周会.md"]);
  assert.deepEqual(state.sync(),[]);
  assert.deepEqual(state.boards(note),[b]);
});

test("Obsidian narrowing a search skips misses only while stamp, identity and vault events agree",()=>{
  const {add}=setup(),scope=new BoardSearchScope<FileRef>();
  const boards=Array.from({length:1000},(_,i)=>add(i+".mgcanvas"));
  function read(query:string) {
    scope.begin(query);
    let calls=0;
    for (const [i,file] of boards.entries()) {
      const done=scope.check(file);
      if (!done) continue;
      calls++;
      assert(done(i>=5));
    }
    return calls;
  }
  assert.equal(read("会"),1000);
  assert.equal(read("会议 #计划"),5);
  boards[5].stat.mtime++;
  scope.invalidate(boards[6]);
  boards[7]=add(boards[7].path);
  assert.equal(read("#计划/项目 会议"),8);
  assert.equal(read("#计划/项目二 会议"),1000);
  assert.equal(read("会议"),1000);
  const done=scope.check(boards[0])!;
  scope.invalidate(boards[0]);
  assert.equal(done(true),false);
  assert.equal(read("会议"),5);
});

test("Obsidian tag filtering preserves whole tags, conjunctive terms and NFC when refining a query",()=>{
  assert(refinesBoardSearch("Cafe\u0301 tag:Meet","tag:#meet/team CAFÉ 新词"));
  assert(!refinesBoardSearch("#计划","#计划书"));
  assert(!refinesBoardSearch("tag","tag:项目"));
  const card=newCard("markdown",{x:0,y:0},"会议 #计划/本月 #Meet %% #隐藏 %% [档案](周记.md#本年)");
  const doc={...demo,objects:{[card.id]:card},order:[card.id]};
  assert.equal(searchBoardText(doc,"#计划 会议 tag:Meet #计划/本月").length,1);
  assert.equal(searchBoardText(doc,"#计划 #隐藏").length,0);
  assert.equal(searchBoardText(doc,"#计划 #本年").length,0);
});

test("Obsidian board backlinks deduplicate aliases and headings and filter non-note targets", () => {
  const {add, index} = setup(), state = index();
  const note = add("项目/计划.md"), a = add("A.mgcanvas"), b = add("B.mgcanvas"), png = add("截图.png");
  state.set(b, ["项目/计划#一", "项目/计划.md|说明", "[[项目/计划.md]]", "截图.png", "https://example.org"]);
  state.set(a, ["项目/计划"]);
  assert.deepEqual(state.rebuild(), []);
  assert.deepEqual(state.boards(note), [a, b]);
  assert.deepEqual(state.boards(png), []);
  assert.equal(state.resolve("截图.png", a), png);
  state.set(a, []);
  state.rebuild();
  assert.deepEqual(state.boards(note), [b]);
  state.remove(b);
  state.rebuild();
  assert.deepEqual(state.boards(note), []);
});

test("Obsidian renames persist only aliases referenced by boards and collapse rename chains", () => {
  const {add, index, move} = setup(), state = index();
  const note = add("会议.md"), board = add("团队/讨论.mgcanvas");
  state.set(board, ["会议#决定"]);
  state.rebuild();
  move(state, note, "团队/例会.md");
  move(state, note, "归档/例会.md");
  move(state, add("不相关.md"), "无需保留.md");
  const aliases = state.rebuild();
  assert.deepEqual(aliases, [["会议.md", "归档/例会.md"]]);
  const next = index(aliases);
  next.rebuild(false); // A slower board later in the initial scan still needs the alias.
  next.set(board, ["会议.md"]);
  next.rebuild();
  assert.equal(next.resolve("会议.md", board), note);
  assert.deepEqual(next.boards(note), [board]);
  const replacement = add("会议.md");
  assert.deepEqual(next.rebuild(), []);
  assert.deepEqual(next.boards(replacement), [board]);
  assert.deepEqual(next.boards(note), []);
});

test("Obsidian moved notes respect nearby short links, skip ambiguous paths and remove deleted targets", () => {
  const {add, files, index, move} = setup(), state = index();
  const a = add("工作/计划.md"), b = add("个人/计划.md");
  const local = add("工作/脑图.mgcanvas"), other = add("其他/脑图.mgcanvas");
  state.set(local, ["计划"]);
  state.set(other, ["计划"]);
  move(state, a, "工作/年计划.md");
  move(state, b, "个人/月计划.md");
  state.rebuild(false);
  assert.deepEqual(state.boards(a), [local]);
  assert.deepEqual(state.boards(b), []);
  files.delete(a.path);
  assert.deepEqual(state.rebuild(), []);
  assert.deepEqual(state.boards(a), []);
});

test("Obsidian resolves a later note creation and retains only live boards after folder changes", () => {
  const {add, index, move, files} = setup(), state = index();
  const board = add("草稿/讨论.mgcanvas");
  state.set(board, ["计划"]);
  state.rebuild();
  const note = add("计划.md");
  move(state, board, "归档/讨论.mgcanvas");
  state.rebuild();
  assert.deepEqual(state.boards(note), [board]);
  files.delete(board.path);
  state.rebuild();
  assert.deepEqual(state.boards(note), []);
});

function scanFixture() {
  const {add, index, files, move} = setup();
  const board = add("团队/流程.mgcanvas");
  const note = add("计划.md");
  const storage = {
    data: null as unknown,
    loadLocalStorage() { return structuredClone(this.data); },
    saveLocalStorage(_key: string, data: unknown) { this.data = structuredClone(data); },
  };
  let reads = 0;
  function scanner(read:()=>Promise<IndexedLink[]> = async () => ["计划.md"]) {
    const state = index();
    const scan = new BacklinkScanner(state, storage, async () => { reads++; return read(); },
      file => files.get(file.path) === file, () => {});
    return {scan, state};
  }
  return {board, note, move, scanner, storage, count: () => reads};
}

test("Obsidian replaces v1 caches, retains owner IDs only and refreshes moved source links",async()=>{
  const {board,note,scanner,storage,count}=scanFixture();
  storage.data={version:1,rows:[[board.path,"2/10/100",["旧路径.md"]]]};
  const refs=[{target:"../计划.md#私密标题",id:"card"},{target:"../计划.md#^block",id:"card"},
    {target:"计划.md#标题",id:"flow"}];
  const cold=scanner(async()=>refs);
  await cold.scan.start([board]);
  cold.scan.dispose();
  assert.equal(count(),1);
  assert.doesNotMatch(JSON.stringify(storage.data),/私密|block|标题|旧路径/);
  const warm=scanner(async()=>refs);
  await warm.scan.start([board]);
  assert.equal(count(),1);
  warm.state.rebuild();
  assert.deepEqual(warm.state.sources(note),[{board,ids:["card","flow"]}]);
  assert.equal(warm.state.set(board,refs),false);
  assert.equal(warm.state.set(board,[{target:"../计划.md",id:"other"},refs[2]]),true);
  warm.state.rebuild();
  assert.deepEqual(warm.state.sources(note),[{board,ids:["other","flow"]}]);
  storage.data={version:2,rows:[[board.path,"2/10/100",[{target:"计划.md",id:"../bad"}]]]};
  const invalid=scanner(async()=>refs);
  await invalid.scan.start([board]);
  assert.equal(count(),2);
  invalid.scan.dispose();
  warm.scan.dispose();
});

test("Obsidian warm index skips an attachment ZIP, keeps only paths and re-resolves a note rename", async () => {
  const {board, note, scanner, storage, count, move} = scanFixture();
  const doc = structuredClone(demo);
  const shape = doc.objects["flow-source"];
  assert(shape.kind === "shape");
  Object.assign(shape, {label: "私密摘录 [[计划.md#章节|标题]]"});
  const editor = new EditorSession(doc, {offset: {x:0,y:0}, zoom:1});
  const assets = new AssetVault();
  assert(commitCanvasFiles(editor, assets, [{name:"私密附件.bin", bytes:new Uint8Array(1024*1024)}],
    {x:10,y:20}, editor.generation));
  const data = new Uint8Array(await (await encodeProjectArchive(editor.doc, assets)).arrayBuffer());
  board.stat.size = data.length;
  const read = async () => boardLinks((await readProjectStructure(data)).document);
  const cold = scanner(read);
  await cold.scan.start([board]);
  cold.scan.dispose();
  assert.equal(count(), 1);
  assert.doesNotMatch(JSON.stringify(storage.data), /私密|标题|章节/);
  const warm = scanner(read);
  await warm.scan.start([board]);
  assert.equal(count(), 1);
  move(warm.state, note, "新计划.md");
  assert.deepEqual(warm.state.rebuild(), [["计划.md","新计划.md"]]);
  assert.deepEqual(warm.state.boards(note), [board]);
  await warm.scan.start([board], true);
  assert.equal(count(), 2);
});

test("Obsidian only trusts the same board stamp and handles invalid or unavailable storage", async () => {
  const {board, scanner, count, storage} = scanFixture();
  async function boot() {
    const {scan} = scanner();
    await scan.start([board]);
    scan.dispose();
  }
  await boot();
  await boot();
  assert.equal(count(), 1);
  for (const key of ["mtime","ctime","size"] as const) {
    board.stat[key]++;
    await boot();
  }
  assert.equal(count(), 4);
  storage.data = {version:1, rows:[[board.path,"3/11/101",["不合法#正文"]]]};
  await boot();
  storage.data = {version:99, rows:[]};
  await boot();
  storage.loadLocalStorage = () => { throw new Error("bad serialization"); };
  storage.saveLocalStorage = () => { throw new Error("no quota"); };
  await boot();
  assert.equal(count(), 7);
});

test("Obsidian bounded index gives priority to larger boards and caches empty results", async () => {
  const {add, index} = setup();
  const small = add("索引A.mgcanvas"), large = add("索引B.mgcanvas"), empty = add("索引C.mgcanvas");
  large.stat.size = 8 * 1024 * 1024;
  const storage = scanFixture().storage;
  const links = Array.from({length:300}, (_, i) => "x".repeat(1000) + i);
  const reads: string[] = [];
  async function boot() {
    const scan = new BacklinkScanner(index(), storage, async file => {
      reads.push(file.path);
      return file === empty ? [] : links;
    }, () => true, () => {});
    await scan.start([small, large, empty]);
    scan.dispose();
  }
  await boot();
  assert(JSON.stringify(storage.data).length <= 512 * 1024);
  reads.length = 0;
  await boot();
  assert.deepEqual(reads, [small.path]);
});

test("Obsidian reuses cached rows, skips unchanged storage and invalidates same-stamp edits",async()=>{
  const {add,index}=setup();
  const a=add("A.mgcanvas"),b=add("B.mgcanvas"),c=add("C.mgcanvas");
  a.stat.size=1000;
  b.stat.size=500;
  const large=Array.from({length:300},(_,i)=>"x".repeat(1000)+i);
  const links=new Map([[a,large],[b,large],[c,["原位置.md"]]]);
  let writes=0;
  const storage=scanFixture().storage,save=storage.saveLocalStorage.bind(storage);
  storage.saveLocalStorage=(key,value)=>{writes++;save(key,value);};
  const scan=new BacklinkScanner(index(),storage,async file=>links.get(file)!,()=>true,()=>{});
  await scan.start([a,b,c]);
  scan.flush();
  assert.equal(writes,1);
  b.stat.mtime++;
  await scan.start([b],true);
  scan.flush();
  assert.equal(writes,1);
  links.set(c,["新位置.md"]);
  await scan.start([c],true);
  scan.flush();
  assert.equal(writes,2);
  const warm=index(),reads:FileRef[]=[];
  const scanner=new BacklinkScanner(warm,storage,async file=>{reads.push(file);return large;},()=>true,()=>{});
  await scanner.start([a,b,c]);
  assert.deepEqual(reads,[b]);
  assert.deepEqual(warm.paths(c),new Set(["新位置.md"]));
  scan.remove(a);
  scan.flush();
  assert.equal(writes,3);
  assert.doesNotMatch(JSON.stringify(storage.data),/A\.mgcanvas/u);
  assert.match(JSON.stringify(storage.data),/B\.mgcanvas/u);
});

test("Obsidian coalesces save bursts but invalidates matching timestamps and rejects superseded reads", async t => {
  t.mock.timers.enable({apis:["setTimeout","Date"]});
  const {board, note, scanner, count} = scanFixture();
  const first = Promise.withResolvers<string[]>();
  const {scan,state} = scanner(() => count() === 1 ? first.promise : Promise.resolve(["计划.md"]));
  const reading = scan.start([board]);
  for (let i=0;i<8;i++) {
    scan.update(board);
    t.mock.timers.tick(490);
  }
  assert.equal(count(), 1);
  first.resolve(["旧笔记"]);
  await reading;
  assert.equal(state.paths(board), undefined);
  t.mock.timers.tick(80);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(count(), 2);
  state.rebuild();
  assert.deepEqual(state.boards(note), [board]);
  scan.update(board);
  scan.remove(board);
  t.mock.timers.tick(5000);
  assert.equal(count(), 2);
  scan.dispose();
});

test("Obsidian indexes only the latest saved copy and skips resolution when references are unchanged", async t => {
  t.mock.timers.enable({apis:["setTimeout","Date"]});
  const {add,index} = setup();
  const board = add("图.mgcanvas"), state = index();
  let reads = 0, resolves = 0, copies = 0;
  const scan = new BacklinkScanner(state, scanFixture().storage, async (_file, source) => {
    if (source) return [new TextDecoder().decode(source)];
    reads++;
    return ["磁盘.md"];
  }, () => true, changed => { if (changed) resolves++; });
  async function idle() {
    t.mock.timers.tick(1300);
    await new Promise(resolve => setImmediate(resolve));
  }
  function saved(link:string) {
    return () => { copies++; return new TextEncoder().encode(link).buffer; };
  }
  await scan.start([board]);
  resolves = 0;
  scan.update(board, saved("过时.md"));
  scan.update(board, saved("磁盘.md#标题"));
  await idle();
  assert.deepEqual({reads,copies,resolves}, {reads:1,copies:1,resolves:0});
  scan.update(board, saved("新目标.md"));
  await idle();
  assert.deepEqual({reads,copies,resolves}, {reads:1,copies:2,resolves:1});
  assert.deepEqual(state.paths(board), new Set(["新目标.md"]));
  scan.update(board, saved("待写.md"));
  scan.update(board); // External notification supersedes the pending local copy.
  await idle();
  assert.deepEqual({reads,copies,resolves}, {reads:2,copies:2,resolves:2});
  scan.update(board, saved("另一个.md"));
  await scan.start([board], true);
  assert.equal(reads, 3);
  assert.equal(copies, 2);
  scan.dispose();
});
