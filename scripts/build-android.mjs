import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

export function androidBuildArgs(target) {
  if (target !== "aarch64" && target !== "x86_64") throw new Error("Expected aarch64 or x86_64");
  return ["android", "build", "--ci", "--apk", "--split-per-abi", "--target", target, "--", "--locked"];
}

// Keep signing inputs out of the Tauri, Cargo and Gradle processes and caches.
export function takeAndroidSigning(env) {
  const { ANDROID_KEYSTORE_PATH: path, ANDROID_KEY_ALIAS: alias,
    ANDROID_KEYSTORE_PASSWORD: password, ANDROID_KEY_PASSWORD: keyPassword } = env;
  for (const name of ["ANDROID_KEYSTORE_PATH", "ANDROID_KEYSTORE_BASE64", "ANDROID_KEY_ALIAS",
    "ANDROID_KEYSTORE_PASSWORD", "ANDROID_KEY_PASSWORD", "MG_CANVAS_LOCAL_APK"]) delete env[name];
  if (!path && !alias && !password && !keyPassword) return null;
  if (!path || !isAbsolute(path) || !alias?.trim() || !password) {
    throw new Error("请同时设置 ANDROID_KEYSTORE_PATH（仓库外绝对路径）、ANDROID_KEY_ALIAS 和 ANDROID_KEYSTORE_PASSWORD。");
  }
  let store;
  try {
    store = realpathSync(path);
  } catch {
    throw new Error("无法访问 ANDROID_KEYSTORE_PATH 指定的 Android 签名库。");
  }
  const location = relative(realpathSync(root), store);
  if (!isAbsolute(location) && !location.startsWith(".." + sep)) throw new Error("请将 Android 签名库放在仓库外。");
  return { store, alias, password, keyPassword: keyPassword || password };
}

export function validateAndroidApk(badging, arch, version) {
  const abi = arch === "arm64" ? "arm64-v8a" : "x86_64";
  const [major, minor, patch] = version.split(".").map(Number);
  const code = major * 1_000_000 + minor * 1000 + patch;
  const line = badging.match(/^package: .+$/m)?.[0];
  if (!line?.startsWith("package: name='app.mgcanvas.desktop' ") ||
      !line.includes("versionCode='" + code + "' versionName='" + version + "'") ||
      badging.includes("application-debuggable") ||
      badging.match(/^native-code: .+$/m)?.[0] !== "native-code: '" + abi + "'") {
    throw new Error("APK 的包名、版本、架构或构建类型不符合预期，已取消签名。");
  }
}

// aapt reports the ZIP directory's ABI. Check the actual ELF64 shared object
// too: a cached library from another target can have the expected filename.
export function validateAndroidLibrary(binary, arch) {
  const machine = arch === "arm64" ? 183 : arch === "x86_64" ? 62 : undefined;
  if (!machine || binary.length < 64 || binary.readUInt32LE(0) !== 0x464c457f ||
      binary[4] !== 2 || binary[5] !== 1 || binary[6] !== 1 ||
      binary.readUInt16LE(16) !== 3 || binary.readUInt16LE(18) !== machine ||
      binary.readUInt32LE(20) !== 1 || binary.readUInt16LE(52) !== 64) {
    throw new Error("APK 原生库的 ELF 格式或架构与目标不符。");
  }
}

export async function verifyAndroidUpdateKey(apk, arch) {
  const { ZipReader, Uint8ArrayReader, Uint8ArrayWriter } = await import("@zip.js/zip.js");
  const reader = new ZipReader(new Uint8ArrayReader(readFileSync(apk)), { useWebWorkers: false });
  try {
    const abi = arch === "arm64" ? "arm64-v8a" : arch;
    const path = "lib/" + abi + "/libmg_canvas_desktop.so";
    const libs = (await reader.getEntries()).filter(entry => /^lib\/[^/]+\/libmg_canvas_desktop\.so$/.test(entry.filename));
    if (libs.length !== 1 || libs[0].directory || libs[0].filename !== path) throw new Error("未能确认 APK 中的原生库。");
    const bytes = await libs[0].getData(new Uint8ArrayWriter(), { checkSignature: true });
    const binary = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    validateAndroidLibrary(binary, arch);
    const key = readFileSync(join(root, "src-tauri/updater.pub"), "utf8").trim();
    if (!key || !binary.includes(key)) {
      throw new Error("Android 原生库缺少 GitHub 正式版更新公钥。");
    }
  } finally {
    await reader.close();
  }
}

// Do not pass passwords on the command line, through a shell or to unrelated tools.
function tool(binary, args, message, secrets = {}) {
  const { SystemRoot, TEMP, TMP, TMPDIR, HOME, USERPROFILE, PATH } = process.env;
  const result = spawnSync(binary + (process.platform === "win32" ? ".exe" : ""), args, {
    env: { SystemRoot, TEMP, TMP, TMPDIR, HOME, USERPROFILE, PATH, ...secrets },
    windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.error || result.status !== 0) throw new Error(message);
  return result.stdout;
}

export function prepareAndroidSigner({ store, alias, password, keyPassword }) {
  const { JAVA_HOME, ANDROID_HOME } = process.env;
  if (!JAVA_HOME || !ANDROID_HOME) throw new Error("请配置 JAVA_HOME 和 ANDROID_HOME。");
  const tools = join(ANDROID_HOME, "build-tools/37.0.0");
  const java = join(JAVA_HOME, "bin/java");
  const signer = ["-jar", join(tools, "lib/apksigner.jar")];
  const fingerprint = readFileSync(join(root, "src-tauri/android-release.sha256"), "utf8").trim();
  const cert = tool(join(JAVA_HOME, "bin/keytool"), ["-exportcert", "-keystore", store, "-alias", alias,
    "-storepass:env", "ANDROID_KEYSTORE_PASSWORD"], "无法读取 Android 证书，请核对签名库、别名和密码。",
    { ANDROID_KEYSTORE_PASSWORD: password });
  if (createHash("sha256").update(cert).digest("hex") !== fingerprint) {
    throw new Error("此证书与 GitHub 正式 APK 的签名证书不匹配，已停止构建。");
  }
  return async (arch) => {
    if (arch !== "arm64" && arch !== "x86_64") throw new Error("不支持的 Android 架构。");
    const dir = join(root, "src-tauri/gen/android/app/build/outputs/apk", arch, "release");
    const unsigned = join(dir, "app-" + arch + "-release-unsigned.apk");
    const output = join(dir, "app-" + arch + "-release.apk");
    const version = readFileSync(join(root, "src-tauri/Cargo.toml"), "utf8").match(/^version = "([^"]+)"/m)[1];
    const staging = mkdtempSync(join(dir, ".sign-"));
    try {
      // A concurrent Gradle build can replace its APK at any time. Inspect
      // and sign the same snapshot throughout the asynchronous ZIP check.
      const input = join(staging, "unsigned.apk");
      copyFileSync(unsigned, input);
      const badging = tool(join(tools, "aapt2"), ["dump", "badging", input],
        "无法读取未签名 APK，请检查 Android SDK Build-Tools 37.0.0。");
      validateAndroidApk(badging.toString(), arch, version);
      await verifyAndroidUpdateKey(input, arch);
      const signed = join(staging, "signed.apk");
      tool(java, [...signer, "sign", "--ks", store, "--ks-key-alias", alias, "--ks-pass",
        "env:ANDROID_KEYSTORE_PASSWORD", "--key-pass", "env:ANDROID_KEY_PASSWORD",
        "--v4-signing-enabled", "false", "--out", signed, input], "Android 签名失败，请核对签名配置。",
        { ANDROID_KEYSTORE_PASSWORD: password, ANDROID_KEY_PASSWORD: keyPassword });
      const report = tool(java, [...signer, "verify", "--print-certs", signed], "Android 安装包签名校验失败。");
      const digests = [...report.toString().matchAll(/certificate SHA-256 digest: ([0-9a-f]{64})$/gm)];
      if (digests.length !== 1 || digests[0][1] !== fingerprint) throw new Error("APK 签名证书校验失败。");
      renameSync(signed, output);
      return output;
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
  };
}

if (import.meta.main) {
  if (process.argv.length !== 3) throw new Error("Use npm run android:build or npm run android:build:emulator");
  const target = process.argv[2];
  const args = androidBuildArgs(target);
  const credentials = takeAndroidSigning(process.env);
  const sign = credentials && prepareAndroidSigner(credentials);
  if (!sign) {
    process.env.MG_CANVAS_LOCAL_APK = "1";
    console.warn("未配置 Android 正式签名，本次使用调试证书。测试包与 GitHub 正式 APK 无法互相覆盖安装，应用内更新已禁用。");
  }
  const { run } = await import("@tauri-apps/cli");
  await run(args, "npm run tauri");
  if (sign) console.log("已验证与 GitHub 正式 APK 同签名的本地安装包", await sign(target === "aarch64" ? "arm64" : "x86_64"));
}
