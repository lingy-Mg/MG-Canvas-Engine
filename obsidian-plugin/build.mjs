import {build} from "esbuild";
import {createHash} from "node:crypto";
import {readFile, writeFile, mkdir} from "node:fs/promises";
import {posix} from "node:path";
import {gzipSync} from "node:zlib";
import {fileURLToPath} from "node:url";
import {ZipWriter, Uint8ArrayReader, Uint8ArrayWriter} from "@zip.js/zip.js";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const mobile = process.argv.includes("--mobile");
const manifest = JSON.parse(await readFile("obsidian-plugin/manifest.json", "utf8"));
const dir = "dist/obsidian/" + manifest.id;
const html = await readFile("dist/embedded/index.html", "utf8");
const marker = "<!-- mgcanvas-input -->", modules = "<!-- mgcanvas-modules -->";
if (html.split(marker).length !== 2 || html.split(modules).length !== 2 ||
    !html.includes("mg-connect") || !html.includes("__mgBoardPort"))
  throw new Error("Run npm run obsidian:build to rebuild the embedded editor with the current bridge.");

// A classic script runs even if the editor module fails to parse. In the
// srcdoc fallback, all replies (including module requests) use the host's
// private port and never depend on window messages from child to parent.
function bootstrap() {
  const token = document.getElementById("mgcanvas-embed").dataset.obsidian;
  if (token) {
    globalThis.__mgBoardPort = new Promise(resolve => {
      function accept(event) {
        if (event.source !== parent || event.data?.type !== "mg-offer" || event.ports.length !== 1) return;
        removeEventListener("message",accept);
        resolve(event.ports[0]);
      }
      addEventListener("message",accept);
    });
  }
  const report = packet => {
    if (token) globalThis.__mgBoardPort.then(port=>port.postMessage(packet));
    else parent.postMessage(packet,"*");
  };
  report({type:"mg-boot",token});
  const failed = error => report({type:"mg-script-error",message:String(error).slice(0,240)});
  addEventListener("error",event=>{ if (event.message) failed(event.message); });
  addEventListener("unhandledrejection",event=>failed(event.reason));
}

// Runs inside the opaque sandbox. A private reply port per import keeps module
// loading independent of the board protocol and the editor's startup order.
async function importResource(name) {
  const blob = await new Promise((resolve,reject) => {
    const {port1,port2} = new MessageChannel();
    const timer = setTimeout(() => { port1.close(); reject(new Error("模块加载超时 · " + name)); }, 35000);
    port1.onmessage = ({data}) => {
      clearTimeout(timer);
      port1.close();
      if (data instanceof Blob) resolve(data);
      else reject(new Error(String(data)));
    };
    const request = {type:"mg-resource",name};
    if (globalThis.__mgBoardPort) globalThis.__mgBoardPort.then(port=>port.postMessage(request,[port2]));
    else parent.postMessage(request,"*",[port2]);
  });
  const url = URL.createObjectURL(blob);
  try { return await import(url); }
  finally { URL.revokeObjectURL(url); }
}

// Generate tiny ESM facades from the shared split build. No list of features,
// source rewriting or feature-specific imports to maintain in the plugin.
const imports = {}, resources = new Map(), moduleHashes = new Map();
const keys = JSON.parse(await readFile("dist/embedded/modules.json", "utf8"));
for (const key of keys) {
  const file = posix.basename(key);
  if (!/^[a-zA-Z0-9_.-]+\.js$/.test(file) || resources.has(file)) throw Error("Invalid module: " + key);
  const path = "dist/embedded/" + file;
  const result = await build({entryPoints:[path],write:false,format:"esm",metafile:true});
  const [meta] = Object.values(result.metafile.outputs);
  const named = meta.exports.filter(n=>n !== "default");
  if (meta.imports.length || !meta.exports.length || named.some(n=>!/^[$A-Za-z_][$\w]*$/.test(n)))
    throw Error("Expected a self-contained ES module: " + key);
  const facade = "const api=await globalThis.__mgImport("+JSON.stringify(file)+");" +
    meta.exports.map((name,i)=>"const v"+i+"=api."+name+";export {v"+i+" as "+name+"};").join("");
  imports[key] = "data:text/javascript;base64," + Buffer.from(facade).toString("base64");
  const source = await readFile(path);
  moduleHashes.set(file,createHash("sha256").update(source).digest("hex"));
  resources.set(file, gzipSync(source, {level:9}));
}
const policy = "default-src 'none'; script-src 'unsafe-inline' data: blob:; style-src 'unsafe-inline'; " +
  "img-src data: blob:; font-src data: blob:; worker-src blob:; connect-src blob: data:; media-src blob: data:";
// Generate the insertion point alongside the page. The host never needs to
// find or parse an HTML tag at runtime. Offsets use JS string indices.
const [head,body] = html.replace(modules, () => '<script>globalThis.__mgImport='+importResource.toString()+'</script>\n' +
  '<script type="importmap">'+JSON.stringify({imports})+'</script>').split(marker);
const prefix = head + '<base href="https://mgcanvas.invalid/"><meta http-equiv="Content-Security-Policy" content="' + policy +
  '"><script type="application/json" id="mgcanvas-embed" data-obsidian="';
const editor = prefix + '"></script><script>('+bootstrap.toString()+')()</script>' + body;
resources.set("editor.html",gzipSync(editor, {level:9}));
const converter = await build({
  entryPoints:["obsidian-plugin/convert-worker.ts"], bundle:true, platform:"browser",
  format:"iife", target:"es2022", minify:true, write:false,
});
const worker = gzipSync(converter.outputFiles[0].contents).toString("base64");

async function bundle(inline) {
  const folder = inline ? "dist/obsidian/" + (mobile ? "mobile/" : "community/") + manifest.id : dir;
  const assets = {};
  for (const [name, bytes] of resources) {
    assets[name] = {sha256:createHash("sha256").update(bytes).digest("hex")};
    if (name === "editor.html") {
      assets[name].tokenOffset = prefix.length;
      assets[name].pageHash = createHash("sha256").update(editor).digest("hex");
    } else assets[name].moduleHash = moduleHashes.get(name);
    if (inline) assets[name].inline = bytes.toString("base64");
  }
  const result = await build({
    entryPoints:["obsidian-plugin/src/main.ts"], bundle:true, platform:"browser",
    format:"cjs", target:"es2022", charset:"utf8", write:false, minify:true,
    external:["obsidian","@codemirror/view"],
    define:{__WORKBENCH_ASSETS__:JSON.stringify(assets), __CONVERTER_GZIP__:JSON.stringify(worker)},
  });
  const files = new Map([
    ["manifest.json", await readFile("obsidian-plugin/manifest.json")],
    ["main.js", result.outputFiles[0].contents],
    ["styles.css", Buffer.concat(await Promise.all(["styles","live-reader","bases"].map(name=>readFile("obsidian-plugin/"+name+".css"))))],
    ["LICENSE", await readFile("LICENSE")],
    ["THIRD-PARTY-NOTICES.md", await readFile("THIRD-PARTY-NOTICES.md")],
  ]);
  if (mobile) {
    // The experimental three-file install must not change either desktop
    // manifest. Keep the notices in the script when no sidecars are installed.
    const preview = {...manifest,isDesktopOnly:false,description:"移动端试验版。"+manifest.description};
    files.set("manifest.json",Buffer.from(JSON.stringify(preview,null,2)+"\n"));
    const notices = ["LICENSE","THIRD-PARTY-NOTICES.md"].map(name=>{
      const text = files.get(name).toString("utf8");
      files.delete(name);
      return name+"\n"+text;
    }).join("\n");
    files.set("main.js",Buffer.concat([files.get("main.js"),Buffer.from("\n"+notices.replace(/^/gm,"// ")+"\n")]));
  }
  await mkdir(inline ? folder : folder + "/runtime", {recursive:true});
  if (!inline) for (const [name,bytes] of resources) files.set("runtime/"+name+".gz", bytes);
  const archive = new ZipWriter(new Uint8ArrayWriter(), {useWebWorkers:false});
  for (const [name,bytes] of files) {
    await writeFile(folder + "/" + name, bytes);
    await archive.add(manifest.id + "/" + name, new Uint8ArrayReader(bytes), name.endsWith(".gz") ? {level:0} : {});
  }
  const suffix = mobile ? "-mobile-preview" : inline ? "-community" : "";
  const target = dir + "-" + manifest.version + suffix + ".zip";
  await writeFile(target, await archive.close());
  console.log("Built", target, "main.js:",files.get("main.js").length,"editor:",resources.get("editor.html").length);
}
if (!mobile) await bundle(false);
await bundle(true);
