import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { parseRemoteRefs, validatePackageVersion } from "../scripts/publish.mjs";
import { androidBuildArgs } from "../scripts/build-android.mjs";
import { editAnnouncements, validateAnnouncements } from "../scripts/announcements.mjs";
import announcements from "../app/announcements.json" with {type:"json"};

test("release versions fit Android version codes without overlapping the next minor or major", () => {
  for (const version of ["0.2.49", "1.0.0", "2099.999.999"]) validatePackageVersion(version);
  for (const version of ["0.0.0", "0.2.1000", "1.1000.0", "2101.0.0", "1.02.3", "1.2.3-beta"]) {
    assert.throws(() => validatePackageVersion(version));
  }
});

const bash = process.platform === "win32" ? join(process.env.ProgramFiles ?? "C:\\Program Files", "Git", "bin", "bash.exe") : "/bin/bash";
const workflow = readFileSync(new URL("../.github/workflows/windows.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");

test("local Android builds select one release ABI and keep local signing out of CI", () => {
  const scripts = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).scripts;
  for (const [command, target] of [["android:build", "aarch64"], ["android:build:emulator", "x86_64"]]) {
    assert.equal(scripts[command], "node scripts/build-android.mjs " + target);
    assert.deepEqual(androidBuildArgs(target),
      ["android", "build", "--ci", "--apk", "--split-per-abi", "--target", target, "--", "--locked"]);
  }
  assert.throws(() => androidBuildArgs("aarch64 x86_64"));
  // A cached native build may not regenerate Tauri's R8 rules. JNI still
  // resolves this method by its exact name on every cold start.
  const rules = readFileSync(new URL("../src-tauri/gen/android/app/proguard-rules.pro", import.meta.url), "utf8");
  assert.match(rules, /^-keep class app\.mgcanvas\.desktop\.TauriActivity\s*\{\s*public app\.tauri\.plugin\.PluginManager getPluginManager\(\);/m);
  assert.match(workflow, /npm run tauri -- android build --ci --apk --split-per-abi --target aarch64 x86_64 -- --locked/);
  assert.doesNotMatch(workflow, /MG_CANVAS_LOCAL_APK|npm run android:build|android-universal/);
});

test("the signing job rejects mixed architectures, swapped APKs and debuggable builds", {skip: !existsSync(bash)}, () => {
  const check = workflow.split("\n  sign-android:\n")[1].split('echo "$tools" >>')[0];
  const script = check.slice(check.indexOf("for arch in ")).replaceAll('"$tools/aapt"', "aapt").replaceAll('"$tools/zipalign"', "zipalign");
  const run = (arm: string, x86: string, extra = "") => spawnSync(bash, ["--noprofile", "--norc", "-eo", "pipefail"], {
    encoding:"utf8",
    input: `GITHUB_REF_TYPE=tag
VERSION=1.2.3
zipalign() { :; }
aapt() {
  echo "package: name='app.mgcanvas.desktop' versionCode='1002003' versionName='1.2.3'"
  case "$3" in
    unsigned-arm64.apk) echo "native-code: ${arm}" ;;
    unsigned-x86_64.apk) echo "native-code: ${x86}" ;;
    *) exit 1 ;;
  esac
  echo "${extra}"
}
${script}
`
  });
  const ok = run("'arm64-v8a'", "'x86_64'");
  assert.equal(ok.status, 0, ok.stderr);
  assert.notEqual(run("'arm64-v8a' 'x86_64'", "'x86_64'").status, 0);
  assert.notEqual(run("'x86_64'", "'arm64-v8a'").status, 0);
  assert.notEqual(run("'arm64-v8a'", "'arm64-v8a'").status, 0);
  assert.notEqual(run("'arm64-v8a'", "'x86_64'", "application-debuggable").status, 0);
});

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
  const mac = workflow.match(/^ +npm run tauri -- build .*universal-apple-darwin.*$/m)?.[0] ?? "";
  assert.match(mac, /--no-default-features/);
  assert.doesNotMatch(mac, /windows-cli|windows\/release\.toml/);
});

test("release job requires both Android APKs and both desktop packages with matching checksums",
  {skip: !existsSync(bash)}, t => {
    const publish = workflow.split("\n  publish:\n")[1];
    assert.doesNotMatch(workflow, /^\s*sdkmanager\s/m, "Ubuntu runners do not put sdkmanager on PATH");
    assert.match(workflow, /ANDROID_NDK_HOME/);
    assert.match(publish, /needs: \[verify, sign-android, macos\]/);
    const script = publish.split("        run: |\n")[1].replace(/^          /gm, "");
    const cwd = mkdtempSync(join(tmpdir(), "mg-release-"));
    t.after(() => rmSync(cwd, {recursive:true, force:true}));
    const files = ["windows-x64-setup.exe", "android-arm64.apk", "android-x86_64.apk", "macos-universal.dmg"]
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
    assert.deepEqual(success.stdout.split(/\r?\n/).slice(0, 4 + files.length * 2),
      ["release", "create", "v1.2.3", ...files.flatMap(file => [file, file + ".sha256"]), "--verify-tag"]);
    for (const file of files) {
      writeFileSync(join(cwd, file), "corrupt");
      assert.notEqual(run().status, 0);
      rmSync(join(cwd, file));
      assert.notEqual(run().status, 0);
      writeFileSync(join(cwd, file), file);
    }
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
