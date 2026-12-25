import {test} from "node:test";
import assert from "node:assert/strict";
import {BacklinkIndex} from "../obsidian-plugin/src/backlinks-index.ts";
import {BacklinkScanner} from "../obsidian-plugin/src/backlinks-scan.ts";
import {boardLinks} from "../platform/obsidian/board-links.ts";
import {demo} from "../app/demo.ts";
import {EditorSession} from "../session/editor.ts";
import {AssetVault} from "../features/image-assets.ts";
import {commitCanvasFiles} from "../features/attachments.ts";
import {encodeProjectArchive, readProjectStructure} from "../platform/project-archive.ts";

type FileRef = {path: string; extension: string; stat: {mtime: number; ctime: number; size: number}};
function setup() {
  const files = new Map<string, FileRef>();
  function add(path: string) {
    const file = {path, extension: path.split(".").at(-1)!, stat: {mtime: 10, ctime: 2, size: 100}};
    files.set(path, file);
    return file;
  }
  function index(aliases: [string, string][] = []) {
    return new BacklinkIndex<FileRef>(
      path => files.get(path) ?? files.get(path + ".md") ?? null,
      path => files.get(path) ?? null, aliases);
  }
  function move(state: BacklinkIndex<FileRef>, file: FileRef, path: string) {
    files.delete(file.path);
    state.rename(file.path, path);
    file.path = path;
    files.set(path, file);
  }
  return {add, files, index, move};
}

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
  function scanner(read = async () => ["计划.md"]) {
    const state = index();
    const scan = new BacklinkScanner(state, storage, async () => { reads++; return read(); },
      file => files.get(file.path) === file, () => {});
    return {scan, state};
  }
  return {board, note, move, scanner, storage, count: () => reads};
}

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
