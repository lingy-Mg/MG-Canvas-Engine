import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdtempSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {fileURLToPath} from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const skill = join(root, "skills", "mg-canvas-diagrams", "examples", "mgcanvas.py");

test("the skill edits a board through the repository's Node CLI", t => {
  const folder = mkdtempSync(join(tmpdir(), "mgcanvas-skill-public-"));
  t.after(() => rmSync(folder, {recursive: true, force: true}));

  const run = (...args: string[]) => {
    const python = process.platform === "win32" ? "python" : "python3";
    const result = spawnSync(python, ["-B", "-X", "utf8", skill, "--repo", root, ...args],
      {encoding: "utf8", windowsHide: true});
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };

  const board = join(folder, "approval.mgcanvas");
  const ops = join(folder, "ops.json");
  writeFileSync(ops, JSON.stringify([{
    op: "create",
    value: {
      id: "approval", kind: "shape", at: {x: 0, y: 0}, width: 140, height: 60, rotation: 0,
      shape: "rect", cornerRadius: 4, fill: "#ffffff", stroke: "#000000", label: "审核申请",
    },
  }]));

  run("new", board);
  const initial = run("inspect", board);
  run("apply", board, "--rev", initial.revision, "--ops", ops);
  const result = run("inspect", board, "--id", "approval");
  assert.equal(result.objects[0].object.label, "审核申请");
  assert.notEqual(result.revision, initial.revision);
  assert.equal(run("verify", board).verified, true);
});
