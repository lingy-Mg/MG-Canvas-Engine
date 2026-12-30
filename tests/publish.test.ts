import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { parseRemoteRefs, validatePackageVersion } from "../scripts/publish.mjs";
import { androidBuildArgs } from "../scripts/build-android.mjs";
import { editAnnouncements, validateAnnouncements } from "../scripts/announcements.mjs";
import { pluginUpdateInfo } from "../obsidian-plugin/src/plugin-update.ts";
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

test("NSIS defers the running-app override until Tauri has loaded process.nsh", () => {
  const hooks = readFileSync(new URL("../src-tauri/windows/installer-hooks.nsh", import.meta.url), "utf8");
  const override = readFileSync(new URL("../src-tauri/windows/installer-process.nsh", import.meta.url), "utf8");
  const preinstall = hooks.match(/!macro NSIS_HOOK_PREINSTALL\b([\s\S]*?)!macroend/)?.[1] ?? "";
  const include = '!include "${TAURIDIR}\\windows\\installer-process.nsh"';
  assert.ok(preinstall.includes(include));
  assert.ok(!hooks.replace(preinstall, "").includes(include));
  assert.doesNotMatch(hooks, /!macroundef CheckIfAppIsRunning/);
  assert.match(override, /!macroundef CheckIfAppIsRunning\s+!macro CheckIfAppIsRunning executablePath productName/);
  assert.ok(override.includes('!insertmacro CanvasWaitForExit "${executablePath}"'));
  assert.ok(override.includes('!insertmacro CanvasWaitForExit "$INSTDIR\\mgcanvas.exe"'));
  const uninstall = hooks.match(/!macro NSIS_HOOK_PREUNINSTALL\b([\s\S]*?)!macroend/)?.[1] ?? "";
  assert.match(uninstall.split("DeleteRegKey")[0], /!insertmacro CheckIfAppIsRunning/);
});

test("CI embeds the pinned key only for verified release tags and the isolated signer uses the locked CLI", () => {
  const [build, jobs] = workflow.split("\n  sign-updates:\n");
  const [sign, publish] = jobs.split("\n  publish:\n");
  assert.match(build, /MGCANVAS_UPDATE_PUBKEY: .*github\.repository == 'lingy-Mg\/MG-Canvas-Engine' && github\.ref_type == 'tag' && vars\.MGCANVAS_UPDATE_PUBKEY/);
  assert.match(build, /git merge-base --is-ancestor HEAD refs\/remotes\/origin\/main[\s\S]+node scripts\/publish\.mjs --check-version \$version[\s\S]+"public-key=\$env:MGCANVAS_UPDATE_PUBKEY"/);
  assert.match(build, /throw 'Configure the repository variable MGCANVAS_UPDATE_PUBKEY/);
  assert.ok(build.includes("$env:MGCANVAS_UPDATE_PUBKEY -cne (Get-Content -LiteralPath src-tauri/updater.pub -Raw).Trim()"));
  assert.ok(build.includes("Get-Content -LiteralPath src-tauri/android-release.sha256 -Raw"));
  assert.ok(build.includes("ANDROID_RELEASE_CERT: ${{ needs.release-info.outputs.android-cert }}"));
  for (const job of ["verify", "android", "macos"]) {
    const step = build.split("\n  "+job+":\n")[1].split(/\n  [\w-]+:\n/)[0];
    assert.match(step, /needs: release-info/);
    assert.ok(step.includes("ref: ${{ needs.release-info.outputs.commit }}"));
    assert.ok(step.includes("MGCANVAS_UPDATE_PUBKEY: ${{ needs.release-info.outputs.public-key }}"));
    assert.ok(step.includes("node scripts/check-update-key.mjs "));
  }
  assert.ok(build.includes("node scripts/announcements.mjs release-notes $env:RELEASE_VERSION"));
  assert.doesNotMatch(build + publish, /TAURI_SIGNING_PRIVATE/);
  for (const job of [sign, publish]) {
    assert.match(job, /if: github\.ref_type == 'tag' && github\.repository == 'lingy-Mg\/MG-Canvas-Engine'/);
    for (const source of ["verify", "sign-android", "macos"]) {
      assert.ok(job.includes("needs." + source + ".outputs.artifact"));
    }
    assert.doesNotMatch(job, /actions\/checkout|npm (ci|install|run)|scripts\//);
  }
  assert.match(sign, /needs: \[release-info, verify, sign-android, macos\]\s+environment: windows-updater\s+permissions: \{\}/);
  assert.doesNotMatch(sign, /needs\.android\.outputs\.artifact|ANDROID_KEY|contents: write/);
  assert.doesNotMatch(build, /contents: write/);
  const lock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8"));
  for (const name of ["cli", "cli-linux-x64-gnu"]) {
    const {version, integrity} = lock.packages["node_modules/@tauri-apps/" + name];
    assert.ok(sign.includes("$name-" + version + ".tgz"));
    assert.ok(sign.includes("fetch_signer_package " + name + " " + integrity.slice("sha512-".length)));
  }
  assert.match(sign, /openssl dgst -sha512/);
  assert.match(sign, /signer sign --app-version "\$VERSION"/);
  assert.match(sign, /path: packages\/Map-It-Out-.*-\*\.sig/);
  assert.match(publish, /needs\.sign-updates\.outputs\.artifact/);
  assert.ok(publish.includes("MGCANVAS_UPDATE_PUBKEY: ${{ needs.release-info.outputs.public-key }}"));
  assert.match(publish, /minisign -V -H -Q /);
});

test("local packages and official tags must embed the pinned key and branch builds must omit it", () => {
  const script = fileURLToPath(new URL("../scripts/check-update-key.mjs", import.meta.url));
  const scripts = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).scripts;
  assert.match(scripts["postdesktop:build"], /^node scripts\/check-update-key\.mjs .*mg-canvas-desktop\.exe$/);
  const pinned = readFileSync(new URL("../src-tauri/updater.pub", import.meta.url), "utf8").trim();
  const repo = "lingy-Mg/MG-Canvas-Engine";
  const check = (embedded: string, key = "", ref = "", repository = ref ? repo : "") => spawnSync(process.execPath, [script, "-"], {
    encoding:"utf8", input:Buffer.from("\0" + embedded + "\0"),
    env:{...process.env, GITHUB_ACTIONS:ref ? "true" : "", GITHUB_REF_TYPE:ref, GITHUB_REPOSITORY:repository, MGCANVAS_UPDATE_PUBKEY:key}
  });
  assert.equal(check(pinned).status, 0);
  assert.equal(check(pinned, pinned).status, 0);
  assert.notEqual(check("").status, 0);
  assert.notEqual(check(pinned, "wrong-key").status, 0);
  assert.equal(check(pinned, pinned, "tag").status, 0);
  assert.notEqual(check("", pinned, "tag").status, 0);
  assert.notEqual(check(pinned, "", "tag").status, 0);
  assert.notEqual(check("wrong-key", "wrong-key", "tag").status, 0);
  assert.notEqual(check(pinned, "", "branch").status, 0);
  assert.notEqual(check("", pinned, "branch").status, 0);
  assert.notEqual(check(pinned, pinned, "tag", "other/fork").status, 0);
  assert.equal(check("", "", "branch").status, 0);
  assert.equal(check("", "", "tag", "other/fork").status, 0);
});

test("Android CI checks one native ELF library for the advertised ABI before signing", {skip: !existsSync(bash)}, () => {
  const snippet = workflow.match(/abi=\$\{arch\/arm64\/arm64-v8a\}[^]*?(?=\s+cp "\$apk" "unsigned-\$arch\.apk")/)?.[0];
  assert.ok(snippet);
  const key = readFileSync(new URL("../src-tauri/updater.pub", import.meta.url), "utf8").trim();
  const check = (arch: string, machine: number, tag = true, extra = "") => {
    const elf = Buffer.alloc(64);
    elf.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]);
    elf.writeUInt16LE(3, 16);
    elf.writeUInt16LE(machine, 18);
    elf.writeUInt32LE(1, 20);
    elf.writeUInt16LE(64, 52);
    const embedded = tag ? key : "";
    return spawnSync(bash, ["--noprofile", "--norc", "-eo", "pipefail"], {
      encoding:"utf8", env:{...process.env, GITHUB_ACTIONS:"true", GITHUB_REPOSITORY:"lingy-Mg/MG-Canvas-Engine",
        GITHUB_REF_TYPE:tag ? "tag" : "branch", MGCANVAS_UPDATE_PUBKEY:embedded, arch,
        TEST_LIB:Buffer.concat([elf,Buffer.from(embedded)]).toString("base64"), EXTRA_ABI:extra},
      input:`apk=fake.apk
unzip() {
  case "$1" in
    -Z1) echo "$lib"
         if [[ -n "$EXTRA_ABI" && "$3" == 'lib/*/libmg_canvas_desktop.so' ]]; then
           echo "lib/$EXTRA_ABI/libmg_canvas_desktop.so"
         fi ;;
    -p) printf '%s' "$TEST_LIB" | base64 -d ;;
    *) exit 1 ;;
  esac
}
${snippet}
`
    });
  };
  for (const [arch, machine, other] of [["arm64", 183, 62],["x86_64", 62, 183]] as const) {
    for (const tag of [true,false]) {
      const valid = check(arch, machine, tag);
      assert.equal(valid.status, 0, valid.stderr);
      assert.notEqual(check(arch, other, tag).status, 0);
    }
    assert.notEqual(check(arch, machine, true, "arm64-v8a").status, 0);
    assert.notEqual(check(arch, machine, true, "x86_64").status, 0);
  }
});

test("Android release signing checks the sole APK signer against the certificate trusted by clients", {skip: !existsSync(bash)}, () => {
  const pin = readFileSync(new URL("../src-tauri/android-release.sha256", import.meta.url), "utf8").trim();
  assert.match(pin, /^[a-f0-9]{64}$/);
  const snippet = workflow.match(/report=\$\(apksigner verify[^]*?(?=\s+sha256sum "\$name")/)?.[0];
  assert.ok(snippet);
  const check = (report: string, ref = "tag", code = 0) => spawnSync(bash, ["-e", "-s"], {
    encoding:"utf8",
    input:'apksigner() { echo "$TEST_REPORT"; return "$TEST_CODE"; }\n' + snippet + "\n",
    env:{...process.env, TEST_REPORT:report, TEST_CODE:String(code), ANDROID_RELEASE_CERT:pin, GITHUB_REF_TYPE:ref}
  });
  const signer = "V3.0 Signer #1 certificate SHA-256 digest: " + pin;
  assert.equal(check(signer).status, 0);
  assert.notEqual(check(signer, "tag", 1).status, 0);
  assert.notEqual(check("").status, 0);
  assert.notEqual(check(signer + "\n" + signer).status, 0);
  assert.notEqual(check(signer.replace(pin, "0".repeat(64))).status, 0);
  assert.equal(check("test signer", "branch").status, 0);
});

test("the updater signs exactly one current archive entry with bounded plain text", () => {
  const version="1.2.3";
  const title="🎨".repeat(160), changes=["中".repeat(1024)];
  const entry={version,title,changes};
  const payload=(overrides={},pending:string[]=[])=>validateAnnouncements({
    pending, history:[{...entry,...overrides},{version:"1.2.2",title:"旧版",changes:["历史内容"]}]
  },version);
  assert.equal(payload(),JSON.stringify(entry));
  assert.throws(()=>payload({version:"1.2.4"}));
  assert.throws(()=>payload({},["尚未归档"]));
  assert.throws(()=>payload({title:title+"a"}));
  assert.throws(()=>payload({changes:[changes[0]+"a"]}));
  assert.throws(()=>payload({changes:[]}));
  assert.throws(()=>payload({changes:Array.from({length:101},(_,i)=>String(i))}));
  assert.throws(()=>payload({changes:Array.from({length:18},(_,i)=>"中".repeat(1000)+i)}),/48 KiB/);
  for (const malformed of ["", " 前缀", "结尾 ", "段\n落", "换\u2028行", "双\u202e向", "控\u0080制", "代\ud800码"]) {
    assert.throws(()=>payload({title:malformed}));
    assert.throws(()=>payload({changes:[malformed]}));
  }
});

test("Obsidian desktop builds are checked independently and never enter the native signing job", () => {
  const [before, jobs] = workflow.split("\n  sign-updates:\n");
  const [sign, publish] = jobs.split("\n  publish:\n");
  const plugin = before.split("\n  obsidian:\n")[1];
  assert.match(before, /node scripts\/obsidian-release\.mjs --info/);
  assert.match(plugin, /needs: release-info/);
  assert.ok(plugin.includes("ref: ${{ needs.release-info.outputs.commit }}"));
  assert.match(plugin, /npm ci\s+npm run obsidian:build\s+node --test tests\/obsidian-\*\.test\.ts/);
  assert.match(plugin, /node scripts\/obsidian-release\.mjs --stage dist\/obsidian-release/);
  assert.match(plugin, /path: dist\/obsidian-release\//);
  assert.doesNotMatch(plugin, /secrets\.|--mobile|mobile-preview|contents: write|TAURI_SIGNING/);
  assert.doesNotMatch(sign, /obsidian/i);
  assert.match(publish, /artifact-ids: \$\{\{ needs\.obsidian\.outputs\.artifact \}\}\s+path: release\/obsidian/);
  for (const field of ["version","min-app"])
    assert.ok(publish.includes("needs.release-info.outputs.obsidian-" + field));
  for (const kind of ["standard","community"])
    assert.ok(publish.includes("needs.obsidian.outputs." + kind));
});

test("release requires four signed native packages, signed notes and both independently versioned plugin ZIPs",
  {skip: !existsSync(bash)}, t => {
    const signing = workflow.split("\n  sign-updates:\n")[1].split("\n  publish:\n")[0];
    const publish = workflow.split("\n  publish:\n")[1];
    assert.doesNotMatch(workflow, /^\s*sdkmanager\s/m, "Ubuntu runners do not put sdkmanager on PATH");
    assert.match(workflow, /ANDROID_NDK_HOME/);
    assert.match(publish, /needs: \[release-info, verify, sign-updates, sign-android, macos, obsidian\]/);
    const script = publish.split("        run: |\n")[1].replace(/^          /gm, "");
    const root = mkdtempSync(join(tmpdir(), "mg-release-"));
    t.after(() => rmSync(root, {recursive:true, force:true}));
    const cwd = join(root, "dist", "github-release");
    const files = ["windows-x64-setup.exe", "android-arm64.apk", "android-x86_64.apk", "macos-universal.dmg"]
      .map(suffix => "Map-It-Out-1.2.3-" + suffix);
    const windows = files[0];
    const notes = "Map-It-Out-1.2.3-notes.json";
    const noteFile = join(cwd,notes);
    const entry = {version:"1.2.3",title:"画板与更新 🎨",changes:[
      "可以选择「稍后再说」。", '纯文本 $(touch injected) `echo hidden` "quoted" \\path ::notice::不可执行'
    ]};
    for (const dir of ["scripts","src-tauri","app"]) mkdirSync(join(root,dir));
    copyFileSync(new URL("../scripts/announcements.mjs",import.meta.url),join(root,"scripts","announcements.mjs"));
    writeFileSync(join(root,"src-tauri","Cargo.toml"),'[package]\nversion = "1.2.3"\n');
    writeFileSync(join(root,"app","announcements.json"),JSON.stringify({pending:[],history:[entry]}));
    const generate = (version: string) => spawnSync(process.execPath, ["scripts/announcements.mjs","release-notes",version], {
      cwd:root, encoding:"utf8"
    });
    assert.notEqual(generate("1.2.2").status,0);
    const generated = generate(entry.version);
    assert.equal(generated.status,0,generated.stderr);
    assert.equal(generated.stdout+generated.stderr,"");
    const body = readFileSync(noteFile,"utf8");
    assert.equal(body,JSON.stringify(entry));
    const cli = fileURLToPath(new URL("../node_modules/@tauri-apps/cli/tauri.js", import.meta.url));
    const signer = (...args: string[]) => {
      const result = spawnSync(process.execPath, [cli, "signer", ...args], {
        cwd, encoding:"utf8", env: {...process.env,
          TAURI_SIGNING_PRIVATE_KEY: args[0] === "sign" ? readFileSync(join(cwd, "test.key"), "utf8").trim() : undefined,
          TAURI_SIGNING_PRIVATE_KEY_PATH: undefined, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "ci-test-only"}
      });
      assert.equal(result.status, 0, result.stderr);
    };
    signer("generate", "--ci", "-p", "ci-test-only", "-w", "test.key");
    const publicKey = readFileSync(join(cwd, "test.key.pub"), "utf8").trim();
    const plugin = ["map-it-out-0.8.10.zip","map-it-out-0.8.10-community.zip"];
    const hash = (bytes: string) => createHash("sha256").update(bytes).digest("hex");
    const run = (key = publicKey, tag = "v1.2.3", pluginVersion = "0.8.10") => spawnSync(bash, ["--noprofile", "--norc", "-eo", "pipefail"], {
      cwd, encoding:"utf8", env: {...process.env, GH_REPO:"lingy-Mg/MG-Canvas-Engine",
        OBSIDIAN_VERSION:pluginVersion, OBSIDIAN_MIN_APP:"1.8.0",
        OBSIDIAN_STANDARD:hash(plugin[0]), OBSIDIAN_COMMUNITY:hash(plugin[1]),
        MGCANVAS_UPDATE_PUBKEY:key, GITHUB_REF:"refs/tags/" + tag},
      input: `VERSION=1.2.3
COMMIT=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
if ! command -v sha256sum >/dev/null; then sha256sum() { shasum -a 256 "$@"; }; fi
git() { printf '%s\\t%s\\n' "$COMMIT" "$GITHUB_REF"; }
gh() { if [[ "$1" == release ]]; then printf '%s\\n' "$@"; fi; }
# Git for Windows has no minisign. Verify each Tauri signature with Node there.
if ! command -v minisign >/dev/null; then
  minisign() {
    [[ "$*" == "-V -H -Q -p updater.pub -x updater.minisig -m $9" ]] || return 1
    node --input-type=module - "$9" <<'JS'
import {readFileSync as read} from 'node:fs';
import {createHash, createPublicKey, verify} from 'node:crypto';
import assert from 'node:assert/strict';
const pub = Buffer.from(read("updater.pub","utf8").split("\\n")[1],"base64");
const [,body,comment,global] = read("updater.minisig","utf8").split("\\n");
const packet = Buffer.from(body,"base64"), sig = packet.subarray(10);
assert.equal(packet.subarray(0,2).toString(),"ED");
assert.deepEqual(packet.subarray(2,10),pub.subarray(2,10));
const key = createPublicKey({format:"jwk",key:{kty:"OKP",crv:"Ed25519",x:pub.subarray(10).toString("base64url")}});
assert.ok(verify(null,createHash("blake2b512").update(read(process.argv[2])).digest(),key,sig));
const trusted = comment.slice("trusted comment: ".length);
assert.ok(verify(null,Buffer.concat([sig,Buffer.from(trusted)]),key,Buffer.from(global,"base64")));
console.log(trusted);
JS
  }
fi
${script}`
    });
    const writePackage = (file: string, content = file) => {
      writeFileSync(join(cwd, file), content);
      const digest = createHash("sha256").update(content).digest("hex");
      writeFileSync(join(cwd, file + ".sha256"), digest + "  " + file + (file.endsWith(".exe") ? "\r\n" : "\n"));
    };
    for (const file of files) writePackage(file);
    const pluginDir = join(cwd, "obsidian");
    mkdirSync(pluginDir);
    const writePlugin = (file:string, contents=file) => {
      writeFileSync(join(pluginDir,file),contents);
      writeFileSync(join(pluginDir,file+".sha256"),hash(contents)+"  "+file+"\n");
    };
    for (const file of plugin) writePlugin(file);
    // Execute the actual staging and signing loops, with the matching local CLI and no network access.
    const staged = join(root, "packages"), verified = join(root, "verified");
    mkdirSync(verified);
    for (const file of [...files.flatMap(file => [file,file+".sha256"]),notes]) {
      copyFileSync(join(cwd,file),join(verified,file));
    }
    writeFileSync(join(verified,"Map-It-Out-1.2.3-extra.apk"),"unexpected file");
    const [,prepare,sign] = signing.split("        run: |\n").map(block => block.replace(/^          /gm, ""));
    const stageScript = prepare.split("# Match package-lock.json")[0];
    assert.doesNotMatch(stageScript, /curl|npm|https?:/);
    const stage = spawnSync(bash, ["--noprofile","--norc","-eo","pipefail"], {
      cwd:root, encoding:"utf8", env:{...process.env,VERSION:"1.2.3",GITHUB_REF:"refs/tags/v1.2.3"},
      input:'if ! command -v sha256sum >/dev/null; then sha256sum() { shasum -a 256 "$@"; }; fi\n'+stageScript
    });
    assert.equal(stage.status,0,stage.stderr);
    assert.equal(existsSync(join(staged,"Map-It-Out-1.2.3-extra.apk")),false);
    const signed = spawnSync(bash, ["--noprofile","--norc","-eo","pipefail"], {
      cwd:staged, encoding:"utf8", env:{...process.env,VERSION:"1.2.3",CLI:cli,
        TAURI_SIGNING_PRIVATE_KEY:readFileSync(join(cwd,"test.key"),"utf8").trim(),
        TAURI_SIGNING_PRIVATE_KEY_PATH:undefined, TAURI_SIGNING_PRIVATE_KEY_PASSWORD:"ci-test-only"},
      input:sign.split("      - uses:")[0].replace("../node_modules/@tauri-apps/cli/tauri.js",'"$CLI"')
    });
    assert.equal(signed.status,0,signed.stderr);
    for (const file of [...files.slice(1),notes]) copyFileSync(join(staged,file+".sig"),join(cwd,file+".sig"));
    assert.notEqual(run().status, 0, "missing signature");
    signer("sign", "--app-version", "1.2.2", windows);
    assert.notEqual(run().status, 0, "valid signature for an earlier version");
    const signaturePath = join(cwd, windows + ".sig");
    const old = Buffer.from(readFileSync(signaturePath, "utf8"), "base64").toString("utf8");
    writeFileSync(signaturePath, Buffer.from(old.replace("version:1.2.2", "version:1.2.3")).toString("base64"));
    assert.notEqual(run().status, 0, "forged version in the trusted comment");
    copyFileSync(join(staged,windows+".sig"),signaturePath);
    assert.notEqual(run("").status, 0, "no public key");
    assert.notEqual(run(publicKey, "v1.2.4").status, 0, "wrong tag");
    for (const file of files) {
      writePackage(file,"changed after signing");
      assert.notEqual(run().status, 0, "changed package with matching new checksum: "+file);
      writePackage(file);
    }
    // A valid ARM64 package, checksum and signature must not pass as an x86_64 APK.
    writePackage(files[2],files[1]);
    copyFileSync(join(staged,files[1]+".sig"),join(cwd,files[2]+".sig"));
    assert.notEqual(run().status,0,"the trusted filename must match the selected architecture");
    writePackage(files[2]);
    copyFileSync(join(staged,files[2]+".sig"),join(cwd,files[2]+".sig"));
    const notesSignature = readFileSync(noteFile+".sig","utf8").trim();
    rmSync(noteFile+".sig");
    assert.notEqual(run().status,0,"missing notes signature");
    writeFileSync(noteFile+".sig",notesSignature);
    writeFileSync(noteFile,body.replace("画板","篡改"));
    assert.notEqual(run().status,0,"notes modified after signing");
    const tooLarge = {...entry,changes:Array.from({length:20},(_,i)=>"\\".repeat(1000)+i)};
    const heavyBody = validateAnnouncements({pending:[],history:[tooLarge]},entry.version)!;
    assert.ok(Buffer.byteLength(heavyBody)<48*1024 && Buffer.byteLength(JSON.stringify(heavyBody))>64*1024);
    for(const invalid of [JSON.stringify({...entry,version:"1.2.2"}),JSON.stringify({...entry,title:"双\u202e向"}),heavyBody]){
      writeFileSync(noteFile,invalid);
      signer("sign","--app-version","1.2.3",notes);
      const fail=run();
      assert.notEqual(fail.status,0,"reject signed notes with wrong version, unsafe text or an oversized manifest");
      assert.doesNotMatch(fail.stdout+fail.stderr,/不可执行|画板与更新/);
    }
    writeFileSync(noteFile,body);
    writeFileSync(noteFile+".sig",notesSignature);
    const success = run();
    assert.equal(success.status, 0, success.stderr + success.stdout);
    assert.doesNotMatch(success.stdout+success.stderr,/不可执行|画板与更新/);
    assert.equal(existsSync(join(cwd,"injected")),false);
    const args = success.stdout.split(/\r?\n/);
    assert.deepEqual(args.slice(0, args.indexOf("--verify-tag")), [
      "release", "create", "v1.2.3",
      ...plugin.flatMap(file=>["obsidian/"+file,"obsidian/"+file+".sha256"]), "obsidian-latest.json",
      ...files.flatMap(file => [file, file + ".sha256"]), "latest.json"
    ]);
    assert.match(success.stdout,/Obsidian 桌面插件 0\.8\.10/);
    for (const file of plugin) {
      const url = "https://github.com/lingy-Mg/MG-Canvas-Engine/releases/download/v1.2.3/" + file;
      assert.ok(success.stdout.includes("(" + url + ")"));
      assert.ok(success.stdout.includes("(" + url + ".sha256)"));
    }
    const index = JSON.parse(readFileSync(join(cwd,"obsidian-latest.json"),"utf8"));
    const releases = "https://github.com/lingy-Mg/MG-Canvas-Engine/releases";
    assert.deepEqual(index, {id:"map-it-out", version:"0.8.10", minAppVersion:"1.8.0", tag:"v1.2.3",
      packages:Object.fromEntries(plugin.map((file,i) => [i?"community":"standard",{
        url:releases+"/download/v1.2.3/"+file, sha256:hash(file), size:Buffer.byteLength(file)
      }]))
    });
    assert.equal(pluginUpdateInfo(index,"0.8.9",()=>true).release,releases+"/tag/v1.2.3");
    assert.equal(pluginUpdateInfo(index,"0.8.10",()=>true).release,undefined);
    assert.equal(pluginUpdateInfo(index,"0.9.0",()=>true).release,undefined);
    const platforms = ["windows-x86_64", "android-aarch64", "android-x86_64", "darwin-universal"];
    assert.deepEqual(JSON.parse(readFileSync(join(cwd, "latest.json"), "utf8")), {
      version:"1.2.3", releaseNotes:{body,signature:notesSignature},
      platforms:Object.fromEntries(files.map((file,i)=>[platforms[i],{
        url:"https://github.com/lingy-Mg/MG-Canvas-Engine/releases/download/v1.2.3/" + file,
        size:Buffer.byteLength(file), signature:readFileSync(join(staged,file+".sig"),"utf8").trim()
      }]))
    });
    const blocked = (version="0.8.10") => {
      const output = run(publicKey,"v1.2.3",version);
      assert.notEqual(output.status,0);
      assert.doesNotMatch(output.stdout,/^release$/m);
    };
    blocked("1.2.3");
    blocked("0.8.10-preview");
    writePlugin("map-it-out-0.8.10-mobile-preview.zip");
    blocked();
    for (const suffix of ["",".sha256"]) rmSync(join(pluginDir,"map-it-out-0.8.10-mobile-preview.zip"+suffix));
    for (const file of plugin) {
      rmSync(join(pluginDir,file));
      blocked();
      writePlugin(file,"modified after build");
      blocked();
      writePlugin(file);
      writeFileSync(join(pluginDir,file+".sha256"),hash(file)+"  other.zip\n");
      blocked();
      writePlugin(file);
    }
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
