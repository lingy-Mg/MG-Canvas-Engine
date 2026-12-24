import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { parseRemoteRefs, validatePackageVersion } from "../scripts/publish.mjs";
import { editAnnouncements, validateAnnouncements } from "../scripts/announcements.mjs";
import announcements from "../app/announcements.json" with {type:"json"};

test("release versions fit Android version codes without overlapping the next minor or major", () => {
  for (const version of ["0.2.49", "1.0.0", "2099.999.999"]) validatePackageVersion(version);
  for (const version of ["0.0.0", "0.2.1000", "1.1000.0", "2101.0.0", "1.02.3", "1.2.3-beta"]) {
    assert.throws(() => validatePackageVersion(version));
  }
});

const bash = process.platform === "win32" ? join(process.env.ProgramFiles ?? "C:\\Program Files", "Git", "bin", "bash.exe") : "/bin/bash";
test("only the Windows installer requests the mgcanvas CLI binary and size profile", () => {
  const read = (name: string) => readFileSync(new URL("../" + name, import.meta.url), "utf8");
  assert.match(read("src-tauri/Cargo.toml"), /name = "mgcanvas"\s+path = "src\/bin\/mgcanvas.rs"\s+required-features = \["windows-cli"\]/);
  const windows = JSON.parse(read("package.json")).scripts["desktop:build"];
  assert.match(windows, /--features windows-cli\b/);
  assert.match(windows, /cargo build --config src-tauri\/windows\/release\.toml\b/);
  assert.match(windows, /tauri build .* -- --locked --config windows\/release\.toml\b/);
  const profile = read("src-tauri/windows/release.toml");
  assert.match(profile, /\[profile\.release\]\s+opt-level = "s"\s+lto = "fat"\s+codegen-units = 1\s+strip = "symbols"/);
  assert.doesNotMatch(profile, /panic\s*=\s*"abort"/);
  const mac = read(".github/workflows/windows.yml").match(/^ +npm run tauri -- build .*universal-apple-darwin.*$/m)?.[0] ?? "";
  assert.match(mac, /--no-default-features/);
  assert.doesNotMatch(mac, /windows-cli|windows\/release\.toml/);
});

test("release job requires three matching packages and checksums before creating one release",
  {skip: !existsSync(bash)}, t => {
    const workflow = readFileSync(new URL("../.github/workflows/windows.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");
    const publish = workflow.split("\n  publish:\n")[1];
    assert.doesNotMatch(workflow, /^\s*sdkmanager\s/m, "Ubuntu runners do not put sdkmanager on PATH");
    assert.match(workflow, /ANDROID_NDK_HOME/);
    assert.match(publish, /needs: \[verify, sign-android, macos\]/);
    const script = publish.split("        run: |\n")[1].replace(/^          /gm, "");
    const cwd = mkdtempSync(join(tmpdir(), "mg-release-"));
    t.after(() => rmSync(cwd, {recursive:true, force:true}));
    const files = ["windows-x64-setup.exe", "android-universal.apk", "macos-universal.dmg"]
      .map(suffix => "Map-It-Out-1.2.3-" + suffix);
    const run = () => spawnSync(bash, ["--noprofile", "--norc", "-eo", "pipefail"], {
      cwd, encoding:"utf8",
      input: `VERSION=1.2.3
COMMIT=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
GITHUB_REF=refs/tags/v1.2.3
if ! command -v sha256sum >/dev/null; then sha256sum() { shasum -a 256 "$@"; }; fi
git() { printf '%s\\t%s\\n' "$COMMIT" "$GITHUB_REF"; }
gh() { if [[ "$1" == release ]]; then printf '%s\\n' "$@"; fi; }
${script}`
    });
    for (const file of files) {
      writeFileSync(join(cwd, file), file);
      const digest = createHash("sha256").update(file).digest("hex");
      writeFileSync(join(cwd, file + ".sha256"), digest + "  " + file + (file.endsWith(".exe") ? "\r\n" : "\n"));
    }
    const success = run();
    assert.equal(success.status, 0, success.stderr + success.stdout);
    assert.deepEqual(success.stdout.split(/\r?\n/).slice(0, 10),
      ["release", "create", "v1.2.3", ...files.flatMap(file => [file, file + ".sha256"]), "--verify-tag"]);
    writeFileSync(join(cwd, files[1]), "corrupt");
    assert.notEqual(run().status, 0);
    writeFileSync(join(cwd, files[1]), files[1]);
    rmSync(join(cwd, files[2]));
    assert.notEqual(run().status, 0);
  });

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
