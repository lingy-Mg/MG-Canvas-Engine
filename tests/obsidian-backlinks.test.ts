import {test} from "node:test";
import assert from "node:assert/strict";
import {BacklinkIndex} from "../obsidian-plugin/src/backlinks-index.ts";

type FileRef = {path: string; extension: string};
function setup() {
  const files = new Map<string, FileRef>();
  function add(path: string) {
    const file = {path, extension: path.split(".").at(-1)!};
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
