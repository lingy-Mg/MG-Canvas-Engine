import {createHash} from "node:crypto";
import {mkdirSync, readFileSync, readdirSync, writeFileSync} from "node:fs";
import {join, posix} from "node:path";
import {fileURLToPath} from "node:url";
import {isDeepStrictEqual} from "node:util";
import {gunzipSync} from "node:zlib";

const repo = fileURLToPath(new URL("../", import.meta.url));
const id = "map-it-out";
const shared = ["manifest.json", "styles.css", "LICENSE", "THIRD-PARTY-NOTICES.md"];
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

function validVersion(version) {
  return typeof version === "string" && version !== "0.0.0" &&
    /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(version) &&
    version.split(".").every(n => Number.isSafeInteger(Number(n)));
}

// The tag preflight runs before npm ci. Its version source is independent of Cargo.
export function readObsidianManifest(root = repo) {
  const manifest = JSON.parse(readFileSync(join(root, "obsidian-plugin/manifest.json"), "utf8"));
  if (manifest?.id !== id || manifest.isDesktopOnly !== true ||
      !validVersion(manifest.version) || !validVersion(manifest.minAppVersion))
    throw new Error("Obsidian 桌面插件标识、版本或最低宿主版本不正确，请检查 obsidian-plugin/manifest.json。");
  return Object.freeze(manifest);
}

async function inspect(bytes, runtime) {
  const {ZipReader, Uint8ArrayReader, Uint8ArrayWriter} = await import("@zip.js/zip.js");
  const reader = new ZipReader(new Uint8ArrayReader(bytes), {useWebWorkers:false});
  const expected = new Set([...shared, "main.js", ...runtime]);
  const files = new Map();
  try {
    for (const entry of await reader.getEntries()) {
      const name = entry.filename.slice(id.length + 1);
      if (entry.directory || entry.symlink || entry.encrypted || !entry.uncompressedSize ||
          !entry.filename.startsWith(id + "/") || !Buffer.from(entry.rawFilename).equals(Buffer.from(entry.filename)) ||
          !expected.delete(name))
        throw new Error("Obsidian ZIP 包含非预期、重复或空的文件。");
      const data = await entry.getData(new Uint8ArrayWriter(), {checkSignature:true, checkOverlappingEntry:true});
      files.set(name, Buffer.from(data.buffer, data.byteOffset, data.byteLength));
    }
    if (expected.size) throw new Error("Obsidian ZIP 缺少文件：" + [...expected].join(", "));
    return files;
  } finally {
    await reader.close();
  }
}

export async function stageObsidian(target, root = repo) {
  const manifest = readObsidianManifest(root);
  const modules = JSON.parse(readFileSync(join(root, "dist/embedded/modules.json"), "utf8"));
  const names = modules.map(key => posix.basename(key));
  if (!names.length || names.length !== new Set(names).size || names.some(name => !/^[\w.-]+\.js$/.test(name)))
    throw new Error("Obsidian 编辑器模块清单无效。");
  const runtime = [...names, "editor.html"].map(name => "runtime/" + name + ".gz");
  const base = id + "-" + manifest.version;
  const archives = [base + ".zip", base + "-community.zip"].map(name => ({
    name, bytes:readFileSync(join(root, "dist/obsidian", name)),
  }));
  const standard = await inspect(archives[0].bytes, runtime);
  const community = await inspect(archives[1].bytes, []);
  if (!isDeepStrictEqual(JSON.parse(standard.get("manifest.json").toString("utf8")), manifest) ||
      shared.some(name => !standard.get(name).equals(community.get(name))))
    throw new Error("Obsidian ZIP 的插件清单或共用文件不一致。");
  // The community build must be self-contained, with the exact same compressed
  // editor and modules that the standard build loads from its runtime directory.
  for (const name of runtime) {
    const bytes = standard.get(name);
    if (!standard.get("main.js").includes(sha256(bytes)) ||
        !community.get("main.js").includes(bytes.toString("base64")) || !gunzipSync(bytes).length)
      throw new Error("Obsidian ZIP 的编辑器资源缺失或不一致：" + name);
  }
  mkdirSync(target, {recursive:true});
  if (readdirSync(target).length) throw new Error("请使用空目录暂存 Obsidian 发布包。");
  for (const {name, bytes} of archives) {
    // Write the already verified bytes, even if a parallel build replaces the source.
    writeFileSync(join(target, name), bytes, {flag:"wx"});
    writeFileSync(join(target, name + ".sha256"), sha256(bytes) + "  " + name + "\n", {flag:"wx"});
  }
}

if (import.meta.main) {
  const [command, target, ...rest] = process.argv.slice(2);
  if (command === "--version" && target === undefined) console.log(readObsidianManifest().version);
  else if (command === "--info" && target === undefined) {
    const {version, minAppVersion} = readObsidianManifest();
    console.log(JSON.stringify({version, minAppVersion}));
  } else if (command === "--stage" && target?.trim() && !rest.length) await stageObsidian(target);
  else throw new Error("Use --version, --info or --stage <directory>.");
}
