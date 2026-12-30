import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { prepareAndroidSigner, takeAndroidSigning, validateAndroidApk, validateAndroidLibrary, verifyAndroidUpdateKey } from "../scripts/build-android.mjs";

test("Android local signing opts in only with a complete external keystore and clears inherited credentials", () => {
  const empty = { MG_CANVAS_LOCAL_APK: "1" };
  assert.equal(takeAndroidSigning(empty), null);
  assert.deepEqual(empty, {});
  const partial = { ANDROID_KEY_ALIAS: "local-test", ANDROID_KEYSTORE_PASSWORD: "sample" };
  assert.throws(() => takeAndroidSigning(partial), /ANDROID_KEYSTORE_PATH/);
  assert.deepEqual(partial, {});
  assert.throws(() => takeAndroidSigning({
    ANDROID_KEY_ALIAS: "sample", ANDROID_KEYSTORE_PASSWORD: "sample",
    ANDROID_KEYSTORE_PATH: resolve("src-tauri/android-release.sha256"),
  }), /仓库外/);
  assert.match(readFileSync("src-tauri/android-release.sha256", "utf8"), /^[a-f0-9]{64}\r?\n$/);
});

test("signing rejects debug builds, wrong package, version fields and architecture", () => {
  const good = "package: name='app.mgcanvas.desktop' versionCode='1002003' versionName='1.2.3'\nnative-code: 'arm64-v8a'";
  const verify = (info: string) => validateAndroidApk(info, "arm64", "1.2.3");
  verify(good);
  for (const bad of [good + "\napplication-debuggable", good.replace("desktop", "other"),
    good.replace("1002003", "1002002"), good.replace("1.2.3", "1.2.2"),
    good.replace("arm64-v8a", "x86_64"), good + " 'x86_64'"]) assert.throws(() => verify(bad));
});

function elf(machine: number): Buffer {
  const bytes = Buffer.alloc(64);
  bytes.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]);
  bytes.writeUInt16LE(3, 16);
  bytes.writeUInt16LE(machine, 18);
  bytes.writeUInt32LE(1, 20);
  bytes.writeUInt16LE(64, 52);
  return bytes;
}

test("Android native code must be an ELF64 shared object for the selected ABI", () => {
  validateAndroidLibrary(elf(62), "x86_64");
  validateAndroidLibrary(elf(183), "arm64");
  assert.throws(() => validateAndroidLibrary(elf(62), "arm64"), /原生库/);
  assert.throws(() => validateAndroidLibrary(elf(183), "x86_64"), /原生库/);
  assert.throws(() => validateAndroidLibrary(elf(62).subarray(0, 32), "x86_64"), /原生库/);
  for (const offset of [0, 4, 5, 6, 16, 18, 20, 52]) {
    const invalid = elf(62);
    invalid[offset] = 0;
    assert.throws(() => validateAndroidLibrary(invalid, "x86_64"), /原生库/);
  }
});

const sdk = process.env.ANDROID_HOME ?? "";
const jdk = process.env.JAVA_HOME ?? "";
const exe = process.platform === "win32" ? ".exe" : "";
const keytool = join(jdk, "bin/keytool" + exe);
const jar = join(jdk, "bin/jar" + exe);
const tools = join(sdk, "build-tools/37.0.0");
const aapt = join(tools, "aapt2" + exe);
const platform = ["android-37.0", "android-37"].map(api => join(sdk, "platforms", api, "android.jar")).find(existsSync);

test("SDK signs an isolated APK with a disposable certificate, while the real release pin rejects it", {
  skip: !sdk || !jdk || !platform || ![keytool, jar, aapt, join(tools, "lib/apksigner.jar")].every(existsSync),
}, async () => {
  // The isolated build script must resolve the same locked ZIP dependency.
  mkdirSync("dist/qa", { recursive: true });
  const root = mkdtempSync(resolve("dist/qa/android-signing-"));
  const base = mkdtempSync(join(tmpdir(), "android-signing-"));
  try {
    const out = join(root, "src-tauri/gen/android/app/build/outputs/apk/x86_64/release");
    const apk = join(out, "app-x86_64-release-unsigned.apk");
    const store = join(base, "test.p12");
    const password = randomBytes(24).toString("hex");
    const { SystemRoot, TEMP, TMP, TMPDIR, HOME, USERPROFILE, PATH } = process.env;
    const env = { SystemRoot, TEMP, TMP, TMPDIR, HOME, USERPROFILE, PATH, TEST_PASSWORD: password };
    const execute = (bin: string, args: string[]) => execFileSync(bin, args, { env, windowsHide: true, stdio: "pipe" });
    execute(keytool, ["-genkeypair", "-keystore", store, "-storepass:env", "TEST_PASSWORD", "-alias", "qa",
      "-keyalg", "RSA", "-validity", "1", "-dname", "CN=Disposable Android Test"]);
    const cert = execute(keytool, ["-exportcert", "-keystore", store, "-storepass:env", "TEST_PASSWORD", "-alias", "qa"]);
    const config = { ANDROID_KEYSTORE_PATH: store, ANDROID_KEYSTORE_PASSWORD: password, ANDROID_KEY_ALIAS: "qa" };
    const key = takeAndroidSigning(config);
    assert.deepEqual(config, {});
    assert.ok(key);
    assert.equal(key.keyPassword, password);
    assert.throws(() => prepareAndroidSigner(key), /不匹配/);

    // Use only the temporary copy's pin. Neither a real signing key nor an installed app is needed.
    mkdirSync(out, { recursive: true });
    mkdirSync(join(root, "scripts"));
    const script = join(root, "scripts/build-android.mjs");
    copyFileSync("scripts/build-android.mjs", script);
    copyFileSync("src-tauri/updater.pub", join(root, "src-tauri/updater.pub"));
    writeFileSync(join(root, "src-tauri/android-release.sha256"), createHash("sha256").update(cert).digest("hex") + "\n");
    writeFileSync(join(root, "src-tauri/Cargo.toml"), '[package]\nversion = "1.2.3"\n');
    const manifest = join(root, "AndroidManifest.xml");
    writeFileSync(manifest, '<manifest xmlns:android="http://schemas.android.com/apk/res/android" ' +
      'package="app.mgcanvas.desktop" android:versionCode="1002003" android:versionName="1.2.3">' +
      '<uses-sdk android:minSdkVersion="28" android:targetSdkVersion="37"/><application/></manifest>');
    execute(aapt, ["link", "-I", platform!, "--manifest", manifest, "-o", apk]);
    mkdirSync(join(root, "lib/x86_64"), { recursive: true });
    const library = (bytes: Buffer) => {
      writeFileSync(join(root, "lib/x86_64/libmg_canvas_desktop.so"), bytes);
      execute(jar, ["--update", "--file", apk, "-C", root, "lib"]);
    };
    const fixture = await import(pathToFileURL(script).href);
    const sign = fixture.prepareAndroidSigner(key);
    library(elf(62));
    await assert.rejects(sign("x86_64"), /缺少.*公钥/);
    await assert.rejects(verifyAndroidUpdateKey(apk, "arm64"), /原生库/);
    const publicKey = readFileSync("src-tauri/updater.pub");
    library(Buffer.concat([elf(183), publicKey]));
    await assert.rejects(sign("x86_64"), /原生库/);
    library(Buffer.concat([elf(62), publicKey]));

    // Gradle can replace its output while the signer is inspecting the ZIP.
    const next = join(root, "next.apk");
    writeFileSync(manifest, readFileSync(manifest, "utf8").replace("1002003", "1002004").replace("1.2.3", "1.2.4"));
    execute(aapt, ["link", "-I", platform!, "--manifest", manifest, "-o", next]);
    execute(jar, ["--update", "--file", next, "-C", root, "lib"]);
    const signing = sign("x86_64");
    copyFileSync(next, apk);
    const signed = await signing;
    assert.ok(existsSync(signed));
    assert.equal(signed, join(out, "app-x86_64-release.apk"));
    validateAndroidApk(execute(aapt, ["dump", "badging", signed]).toString(), "x86_64", "1.2.3");
  } finally {
    rmSync(base, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }
});
