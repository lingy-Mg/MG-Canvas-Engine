import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test, {type TestContext} from "node:test";
import {gzipSync} from "node:zlib";
import {Uint8ArrayReader, Uint8ArrayWriter, ZipWriter} from "@zip.js/zip.js";
import {readObsidianManifest, stageObsidian} from "../scripts/obsidian-release.mjs";

const manifest = {id:"map-it-out", version:"0.7.12", minAppVersion:"1.8.0", isDesktopOnly:true};
const zip = "map-it-out-0.7.12.zip", inline = "map-it-out-0.7.12-community.zip";
const digest = (bytes:Uint8Array) => createHash("sha256").update(bytes).digest("hex");

function fixture(t:TestContext) {
  const root = mkdtempSync(join(tmpdir(), "obsidian-release-"));
  t.after(() => rmSync(root, {recursive:true, force:true}));
  const packages = join(root, "dist/obsidian");
  for (const dir of [packages, join(root, "dist/embedded"), join(root, "obsidian-plugin")])
    mkdirSync(dir, {recursive:true});
  const source = join(root, "obsidian-plugin/manifest.json");
  writeFileSync(source, JSON.stringify(manifest));
  writeFileSync(join(root, "dist/embedded/modules.json"), '["./nested/board.js"]');
  return {root, packages, source, target:join(root, "out")};
}

test("Obsidian preflight reads only the desktop manifest before npm ci, independently of Cargo", t => {
  const {root, source} = fixture(t);
  mkdirSync(join(root, "scripts"));
  const cli = join(root, "scripts/obsidian-release.mjs");
  copyFileSync(new URL("../scripts/obsidian-release.mjs", import.meta.url), cli);
  const run = (flag:string) => execFileSync(process.execPath, [cli, flag], {cwd:root, encoding:"utf8"}).trim();
  assert.equal(run("--version"), manifest.version);
  assert.deepEqual(JSON.parse(run("--info")), {version:manifest.version, minAppVersion:manifest.minAppVersion});
  assert.ok(Object.isFrozen(readObsidianManifest(root)));
  for (const change of [{id:"other"}, {isDesktopOnly:false}, {minAppVersion:"01.8.0"}, {minAppVersion:null},
    ...["0.0.0", "v0.3.0", "0.3", "0.03.0", "0.1.0-alpha", "0.1.0\nother=value", "1.2.9007199254740992"].map(version => ({version}))]) {
    writeFileSync(source, JSON.stringify({...manifest, ...change}));
    assert.throws(() => readObsidianManifest(root), /manifest.json/);
  }
});

function files(community:boolean) {
  const resources = [
    ["editor.html", gzipSync("<html>editor</html>")],
    ["board.js", gzipSync("export const board = 1")],
  ] as const;
  const entries = new Map<string, Uint8Array>([
    ["manifest.json", Buffer.from(JSON.stringify(manifest))],
    ["main.js", Buffer.from(resources.map(([,data]) => community ? data.toString("base64") : digest(data)).join(";"))],
    ["styles.css", Buffer.from("body{}")],
    ["LICENSE", Buffer.from("License")],
    ["THIRD-PARTY-NOTICES.md", Buffer.from("Notices")],
  ]);
  if (!community) for (const [name,data] of resources) entries.set("runtime/" + name + ".gz", data);
  return entries;
}

async function pack(entries:ReturnType<typeof files>) {
  const writer = new ZipWriter(new Uint8ArrayWriter(), {useWebWorkers:false});
  for (const [name, data] of entries) await writer.add("map-it-out/" + name, new Uint8ArrayReader(data));
  return Buffer.from(await writer.close());
}

test("staging copies just the two current desktop ZIPs and their matching portable checksum files", async t => {
  const {root, packages, target} = fixture(t);
  const standard = await pack(files(false)), community = await pack(files(true));
  writeFileSync(join(packages, zip), standard);
  writeFileSync(join(packages, inline), community);
  for (const name of ["map-it-out-0.1.0.zip", "map-it-out-0.7.12-mobile-preview.zip"]) writeFileSync(join(packages, name), "ignore");
  await stageObsidian(target, root);
  assert.deepEqual(readdirSync(target).sort(), [zip, inline, zip + ".sha256", inline + ".sha256"].sort());
  for (const [name, bytes] of [[zip, standard], [inline, community]] as const) {
    assert.deepEqual(readFileSync(join(target, name)), bytes);
    assert.equal(readFileSync(join(target, name + ".sha256"), "utf8"), digest(bytes) + "  " + name + "\n");
  }
  await assert.rejects(stageObsidian(target, root), /空目录/);
});

test("staging fails before publishing either ZIP for stale or malformed plugin packages", async t => {
  const {root, packages, target} = fixture(t);
  const reject = async (standard:ReturnType<typeof files>, community = files(true)) => {
    // ZIP writers reject duplicate names. Give the test entry an equal-length alias first.
    const packed = await pack(standard);
    writeFileSync(join(packages, zip), Buffer.from(packed.toString("latin1").replaceAll("styles.cs2", "styles.css"), "latin1"));
    writeFileSync(join(packages, inline), await pack(community));
    await assert.rejects(stageObsidian(target, root));
    assert.equal(existsSync(target), false);
  };
  for (const change of [{version:"0.7.11"}, {isDesktopOnly:false}]) {
    const stale = Buffer.from(JSON.stringify({...manifest,...change}));
    await reject(files(false).set("manifest.json", stale), files(true).set("manifest.json", stale));
  }
  for (const name of ["runtime/editor.html.gz", "runtime/board.js.gz", "main.js", "LICENSE"]) {
    const incomplete = files(false);
    incomplete.delete(name);
    await reject(incomplete);
  }
  for (const name of ["../other", "styles.cs2", "runtime/foreign.js.gz"]) await reject(files(false).set(name, Buffer.from("x")));
  await reject(files(false).set("styles.css", Buffer.alloc(0)));
  await reject(files(false), files(false));
  await reject(files(false), files(true).set("main.js", files(false).get("main.js")!));
  await reject(files(false).set("runtime/board.js.gz", gzipSync("stale")));
});
