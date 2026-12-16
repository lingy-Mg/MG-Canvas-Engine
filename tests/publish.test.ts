import assert from "node:assert/strict";
import test from "node:test";
import { parseRemoteRefs } from "../scripts/publish.mjs";
import { editAnnouncements, validateAnnouncements } from "../scripts/announcements.mjs";
import announcements from "../app/announcements.json" with {type:"json"};

test("the offline announcement archive retains the earliest and recent desktop updates", () => {
  validateAnnouncements(announcements);
  assert.equal(announcements.history.at(-1)?.version, "0.2.0");
  assert.ok(announcements.history.some(entry => entry.version === "0.2.48"));
});

test("AI notes accumulate once, then archive under a higher version without changing prior announcements", () => {
  const initial = {pending:[],history:[{version:"0.2.9",title:"旧版",changes:["已有公告"]}]};
  const first = editAnnouncements(initial, "add", "支持复制。");
  const second = editAnnouncements(first, "add", "可以撤销。");
  const draft = editAnnouncements(second, "add", " 支持复制。 ");
  assert.deepEqual(draft.pending, ["支持复制。","可以撤销。"]);
  assert.throws(() => validateAnnouncements(draft, "0.2.9"), /归档/);
  for(const version of ["0.2.8","0.2.9"]) {
    assert.throws(() => editAnnouncements(draft, "archive", "新版", version), /从新到旧/);
  }
  const next = editAnnouncements(draft, "archive", "复制与撤销", "0.2.10");
  assert.deepEqual(next.history[0], {version:"0.2.10",title:"复制与撤销",changes:draft.pending});
  assert.deepEqual(next.history.slice(1), initial.history);
  assert.deepEqual(next.pending, []);
  validateAnnouncements(next, "0.2.10");
  assert.throws(() => validateAnnouncements(next, "0.2.11"), /归档/);
  assert.throws(() => editAnnouncements(next, "archive", "空版本", "0.2.11"), /没有待发布/);
  assert.throws(() => editAnnouncements(next, "add", "  "), /内容/);
});

test("remote release refs identify first releases and existing lightweight or annotated tags", () => {
  const branch = "refs/heads/main";
  const tag = "refs/tags/v0.2.0";
  const head = "a".repeat(40);
  const previous = "b".repeat(40);
  const annotation = "c".repeat(40);
  const main = `${head}\t${branch}\r\n`;
  const first = parseRemoteRefs(main);
  assert.equal(first.get(branch), head);
  assert.equal(first.get(tag), undefined);

  const lightweight = parseRemoteRefs(`${main}${head}\t${tag}\n`);
  assert.equal(lightweight.get(tag), head);

  const annotated = parseRemoteRefs(`${main}${annotation}\t${tag}\n${previous}\t${tag}^{}\n`);
  assert.equal(annotated.get(tag), annotation);
  assert.equal(annotated.get(`${tag}^{}`), previous);
});
