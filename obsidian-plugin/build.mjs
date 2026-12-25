import {build} from "esbuild";
import {readFile, writeFile, mkdir} from "node:fs/promises";
import {gzipSync} from "node:zlib";
import {fileURLToPath} from "node:url";
import {ZipWriter, Uint8ArrayReader, Uint8ArrayWriter} from "@zip.js/zip.js";
import {previewFile} from "../scripts/release.mjs";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const manifest = JSON.parse(await readFile("obsidian-plugin/manifest.json", "utf8"));
const dir = "dist/obsidian/" + manifest.id;
const html = await readFile("dist/" + previewFile, "utf8");
const marker = "<!-- mgcanvas-input -->";
if (html.split(marker).length !== 2 || !html.includes("mg-connect"))
  throw new Error("Run npm run obsidian:build to rebuild the embedded editor with the current bridge.");

// Reuse the exact self-contained browser build and its existing input slot.
// No remote scripts, same-origin access, eval or WebAssembly script execution.
const policy = "default-src 'none'; script-src 'unsafe-inline' data: blob:; style-src 'unsafe-inline'; " +
  "img-src data: blob:; font-src data: blob:; worker-src blob:; connect-src blob: data:; media-src blob: data:";
// A stable base lets the workbench's relative import-map keys resolve on a blob: URL.
const editor = html.replace(marker, '<base href="https://mgcanvas.invalid/"><meta http-equiv="Content-Security-Policy" content="' + policy +
  '"><script type="application/json" id="mgcanvas-embed" data-obsidian></script>');
const compressed = gzipSync(editor, {level:9});
const converter = await build({
  entryPoints:["obsidian-plugin/convert-worker.ts"], bundle:true, platform:"browser",
  format:"iife", target:"es2022", minify:true, write:false,
});
const result = await build({
  entryPoints:["obsidian-plugin/src/main.ts"], bundle:true, platform:"browser",
  format:"cjs", target:"es2022", charset:"utf8", write:false,
  external:["obsidian","@codemirror/view"],
  define:{
    __WORKBENCH_GZIP__:JSON.stringify(compressed.toString("base64")),
    __CONVERTER_GZIP__:JSON.stringify(gzipSync(converter.outputFiles[0].contents).toString("base64")),
  },
});

await mkdir(dir, {recursive:true});
const archive = new ZipWriter(new Uint8ArrayWriter(), {useWebWorkers:false});
for (const [name, bytes] of [
  ["manifest.json", await readFile("obsidian-plugin/manifest.json")],
  ["main.js", result.outputFiles[0].contents],
  ["styles.css", await readFile("obsidian-plugin/styles.css")],
  ["LICENSE", await readFile("LICENSE")],
  ["THIRD-PARTY-NOTICES.md", await readFile("THIRD-PARTY-NOTICES.md")],
]) {
  await writeFile(dir + "/" + name, bytes);
  await archive.add(manifest.id + "/" + name, new Uint8ArrayReader(bytes));
}
const target = dir + "-" + manifest.version + ".zip";
await writeFile(target, await archive.close());
console.log("Built", target, "with", compressed.length, "compressed editor bytes");
