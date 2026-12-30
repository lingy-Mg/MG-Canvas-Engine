import { mkdir, readFile, writeFile, copyFile, readdir, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { brotliCompressSync, constants as zlib } from "node:zlib";
import { stripTypeScriptTypes } from "node:module";
import { dirname, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import {compileLanguage} from "./build-language.mjs";
import {paperSounds} from "./paper-sounds.mjs";
import { buildDesktopEntry } from "./build-desktop-entry.mjs";
import {buildLatex,checkEditorInputs,deferLatex,latexEntry} from "./build-latex.mjs";
import { previewFile,previewVersion } from "./release.mjs";
import { textFallback } from "../platform/text-metrics.ts";
const root=fileURLToPath(new URL("../",import.meta.url));
process.chdir(root);
// Direct entry points for the ink, viewport, clipboard and rendering diagnostics.
// compile() follows their imports. The editor and CLI use separate bundles.
const sources=[
  "features/clipboard.ts","features/ink-input.ts","platform/project.ts",
  "renderers/canvas2d/canvas.ts","scene/projector.ts",
];
const built=new Set(),visiting=new Set();
async function compile(path){
  if(built.has(path))return;
  if(visiting.has(path))throw new Error("cyclic standalone module dependency: "+path);
  visiting.add(path);
  const js=path.replace(/\.ts$/,".js");
  let code=stripTypeScriptTypes(await readFile(path,"utf8")).replace(/(from\s+["'][^"'\n]+)\.ts(["'])/g,"$1.js$2");
  if(path==="features/markdown-media.ts"){
    await build({entryPoints:["marked"],bundle:true,platform:"browser",format:"esm",outfile:"dist/features/marked.js"});
    code=code.replace('from "marked"','from "./marked.js"');built.add("features/marked.ts");
  }
  for(const [,target] of code.matchAll(/from\s+["']([^"'\n]+)["']/g)){
    const resolve=posix.normalize(posix.join(posix.dirname(js),target));
    if(!target.startsWith(".")||resolve.startsWith("../")||!resolve.endsWith(".js"))throw new Error("unsupported standalone import: "+path+" → "+target);
    await compile(resolve.slice(0,-3)+".ts");
  }
  await mkdir(dirname("dist/"+js),{recursive:true});
  await writeFile("dist/"+js,code);
  visiting.delete(path);built.add(path);
}
for(const path of sources)await compile(path);
// The static symbols do not depend on locale, React state or board content.
// Let the HTML parser build them once, outside the root that refreshes labels.
const symbols=await readFile("app/glyphs.svg","utf8");
const template=(await readFile("app/index.html","utf8")).replace("<!-- mgcanvas-glyphs -->",()=>symbols);
const brandMark=await readFile("app/brand-icon.png");
const iconHref='href="./brand-icon.png"';
const entryScript='<script type="module" src="./main.js"></script>';
const cssLink='<link rel="stylesheet" href="./style.css">';
if(!template.includes(symbols)||template.split(entryScript).length!==2||!template.includes(cssLink)||!template.includes("<!-- mgcanvas-input -->")||
  !template.includes('id="root"')||template.split("__PREVIEW_VERSION__").length!==2){
  throw new Error("Expected the React mount, version, editor module, stylesheet and project input marker in app/index.html");
}
const index=template.replace("__PREVIEW_VERSION__",previewVersion);
const projectWorker=await build({
  entryPoints:["platform/project-worker.ts"],bundle:true,write:false,platform:"browser",format:"iife",
  target:"es2022",minify:true,metafile:true,charset:"utf8",
});
if(projectWorker.outputFiles.length!==1||Object.keys(projectWorker.metafile.inputs).some(path=>path.startsWith("tests/"))||
  Object.values(projectWorker.metafile.outputs).some(file=>file.imports.length)){
  throw new Error("The project codec must be a self-contained production worker");
}
const browserModuleOptions={
  bundle:true,write:false,platform:"browser",format:"esm",target:"es2022",minify:true,metafile:true,
  legalComments:"eof",charset:"utf8",
};
const boardViewer=await build({
  ...browserModuleOptions,entryPoints:["app/html-viewer.ts"],format:"iife",supported:{"inline-script":true},
  // The viewer consumes already-projected image boxes. Do not evaluate the
  // source parser's module initializers when no parsing export is reachable.
  plugins:[{name:"viewer-layout",setup({onResolve}){
    onResolve({filter:/markdown-media\.ts$/},()=>({path:root+"features/markdown-media.ts",sideEffects:false}));
  }}],
  define:{__PAINT_ONLY__:"true",__BRAND_PNG__:JSON.stringify(brandMark.toString("base64"))},
});
const boardViewerScript=boardViewer.outputFiles[0].text;
if(Object.keys(Object.values(boardViewer.metafile.outputs)[0].inputs).some(path=>path.includes("node_modules/marked/")))
  throw new Error("The read-only HTML viewer must not embed another Markdown parser");
if(boardViewer.outputFiles.length!==1||Object.keys(boardViewer.metafile.inputs).some(path=>path.startsWith("tests/"))||
  Object.values(boardViewer.metafile.outputs).some(file=>file.imports.length)||/<\/script/i.test(boardViewerScript)){
  throw new Error("The HTML board viewer must be a self-contained inline script");
}
const workspaceCss=await readFile("app/style.css","utf8");
// Ship each Chinese hand separately. The offline editor keeps lazy JSON data
// blocks. Only Windows uses the shared native cache for both entry points.
const packs={
  handwriting:{chinese:"Notes",journal:"Journal"},
  fineline:{chinese:"Fineline"},
  manuscript:{chinese:"Brush",script:"Script"},
};
const writingEntries=Object.keys(packs).map(name=>"./"+name+".js");
const fontBytes=name=>readFile("assets/handwriting/"+name+".woff2","base64");
const common={draft:await fontBytes("Draft"),license:await readFile("assets/handwriting/OFL.txt","utf8")};
const writing=await Promise.all(Object.entries(packs).map(async([name,fonts])=>{
  const glyphs=await Promise.all(Object.entries(fonts).map(async([key,f])=>[key,await fontBytes(f)]));
  const json=JSON.stringify({...common,...Object.fromEntries(glyphs)}).replace(/</g,"\\u003c");
  return {name,json};
}));
const writingDefines={__WINDOWS_WRITING__:"undefined",...Object.fromEntries(writing.map(({name,json})=>["__"+name.toUpperCase()+"__",json]))};
const writeWriting=dir=>Promise.all(writing.map(({name,json})=>writeFile(dir+"/"+name+".js","export default "+json+";")));
const deferHandwriting={name:"defer-handwriting",setup({onResolve}){
  for(const {name} of writing){
    onResolve({filter:new RegExp("/"+name+"-data\\.ts$")},({kind})=>kind==="dynamic-import"?{path:"./"+name+".js",external:true}:undefined);
  }
}};
await mkdir("dist/app",{recursive:true});
await writeWriting("dist/app");
const workspaceFont=":root{--workspace-font:"+textFallback+"}\n";
const viewerCss=workspaceFont+[...workspaceCss.matchAll(/\/\* html-viewer:start \*\/([\s\S]*?)\/\* html-viewer:end \*\//g)]
  .map(([,css])=>css).join("\n");
const boardViewerTemplate=(await readFile("app/html-viewer.html","utf8")).replace(
  "__BOARD_VIEWER_HASH__",createHash("sha256").update(boardViewerScript).digest("base64"),
).replace("/* mgcanvas-viewer-css */",()=>viewerCss)
  .replace("<!-- mgcanvas-viewer-script -->",()=>boardViewerScript);
// Classic blob workers also run when a single-file preview is opened under file://.
const [psdWorker,pdfWorker]=await Promise.all(["platform/psd-worker.ts","pdfjs-dist/build/pdf.worker.mjs"]
  .map(entry=>build({...browserModuleOptions,format:"iife",entryPoints:[entry],define:{"import.meta.url":"self.location.href"}})));
const cmapFolder="node_modules/pdfjs-dist/cmaps/";
const maps=await Promise.all((await readdir(cmapFolder)).filter(name=>name.endsWith(".bcmap")).sort()
  .map(async name=>[name,(await readFile(cmapFolder+name)).toString("base64")]));
const designData={
  __PDF_CMAPS__:JSON.stringify(Object.fromEntries(maps)),
  __PDF_WORKER_SOURCE__:JSON.stringify(pdfWorker.outputFiles[0].text),
  __PSD_WORKER_SOURCE__:JSON.stringify(psdWorker.outputFiles[0].text),
};
// Scalar defines keep the paper loops out of the deferred sharing module.
const paper=await paperSounds();
const editorOptions={
  ...browserModuleOptions,entryPoints:["app/main.tsx"],jsx:"automatic",supported:{"inline-script":true},
  define:{"process.env.NODE_ENV":'"production"',__WINDOWS_WRITING__:"undefined",__DESKTOP_SHARING__:"false",__DESKTOP_LAYOUT__:"true",__PROJECT_WORKER_SOURCE__:JSON.stringify(projectWorker.outputFiles[0].text),
    __BOARD_HTML_TEMPLATE__:JSON.stringify(boardViewerTemplate),
    ...Object.fromEntries(Object.entries(paper).map(([key,pcm])=>[key,JSON.stringify(pcm)]))},
};
async function buildEditor(outfile,plugins=[],deferredImports=[]){
  const editor=await build({...editorOptions,outfile,plugins:[compileLanguage(),...plugins],define:{...editorOptions.define,...designData}});
  const inputs=Object.keys(editor.metafile.inputs);
  checkEditorInputs(inputs);
  if(inputs.includes("app/english.ts"))throw new Error("English must stay outside the initial bundle");
  if(inputs.includes("app/desktop-sharing.ts"))throw new Error("The web preview must not include Windows sharing");
  const testInput=[...built,...inputs].find(path=>path.startsWith("tests/"));
  if(testInput)throw new Error("Production entry imports a test file: "+testInput);
  const imports=Object.values(editor.metafile.outputs).flatMap(file=>file.imports);
  if(editor.outputFiles.length!==1||new Set(imports.map(m=>m.path)).size!==deferredImports.length||
    imports.some(({path,kind,external})=>kind!=="dynamic-import"||!external||!deferredImports.includes(path))||
    !["react","react-dom"].every(name=>inputs.some(path=>path.startsWith(`node_modules/${name}/`)))){
    throw new Error("The editor must bundle React and React DOM with only the specified deferred imports: "+outfile);
  }
  return editor.outputFiles[0];
}
const latex=await buildLatex(browserModuleOptions);
await latex.write("dist/app/latex");
// Share one deferred editor bundle for Markdown cards and plain HTML source.
const atomicEntry="./atomic-markdown.js";
const atomicStyles=await build({entryPoints:["app/atomic-markdown.css"],bundle:true,minify:true,write:false});
const atomic=await build({...browserModuleOptions,entryPoints:["app/atomic-markdown.ts"],supported:{"inline-script":true},
  define:{__ATOMIC_CSS__:JSON.stringify(atomicStyles.outputFiles[0].text),"process.env.NODE_ENV":'"production"'}});
const atomicSource=atomic.outputFiles[0].text;
if(atomic.outputFiles.length!==1||Object.values(atomic.metafile.outputs).some(output=>output.imports.length)||
   Object.keys(Object.values(atomic.metafile.outputs)[0].inputs).some(p=>/node_modules\/(react|react-dom)\//.test(p))||/<\/script/i.test(atomicSource))
  throw Error("The Markdown editor must be standalone, inline-safe and reuse the workspace React root");
await writeFile("dist/app/atomic-markdown.js",atomicSource);
const interactionEntry="./interactions.js";
const layoutEntry="./layout-editor.js";
const layoutEditor=await build({...browserModuleOptions,entryPoints:["app/layout-editor.ts"]});
const layoutBytes=layoutEditor.outputFiles[0].contents;
await writeFile("dist/app/layout-editor.js",layoutBytes);
const layoutCss=await readFile("app/layout-editor.css","utf8");
await writeFile("dist/app/layout-editor.css",layoutCss);
const avoidanceEntry="./avoidance.js";
const avoidanceBuild=await build({...browserModuleOptions,entryPoints:["session/object-avoidance.ts"]});
if(avoidanceBuild.outputFiles.length!==1||Object.values(avoidanceBuild.metafile.outputs).some(entry=>entry.imports.length)||
  Object.keys(avoidanceBuild.metafile.inputs).some(file=>file.startsWith("core/")||file==="scene/board.ts"||file==="session/editor.ts"))
  throw new Error("Avoidance must reuse the mounted document, scene and history");
const avoidance=avoidanceBuild.outputFiles[0].contents;
await writeFile("dist/app/avoidance.js",avoidance);
const lazyModules={
  "./atomic-markdown.ts":atomicEntry,
  "./layout-editor.ts":layoutEntry,
  "../session/object-avoidance.ts":avoidanceEntry,
  "./interaction-workbench.ts":interactionEntry,
  "./interaction-commands.ts":interactionEntry,
  "../features/interaction-snapshot.ts":interactionEntry,
};
const lazyFilter=new RegExp("^(?:"+Object.keys(lazyModules).map(path=>path.replaceAll(".","\\.")).join("|")+")$");
const deferInteractions={name:"defer-interactions",setup({onResolve}){
  onResolve({filter:lazyFilter},({kind,path})=>{
    if(kind==="dynamic-import")return {path:lazyModules[path],external:true};
  });
}};
const interpreter=await build({...browserModuleOptions,entryPoints:["app/interaction-worker.ts"],format:"iife"});
const workbench=await build({...browserModuleOptions,entryPoints:["app/interaction-workbench.ts"],supported:{"inline-script":true},
  plugins:[compileLanguage(true)],define:{__INHERIT_LANGUAGE__:"true",__INTERACTION_WORKER__:JSON.stringify(interpreter.outputFiles[0].text),
    __INTERACTION_HELP__:JSON.stringify(await readFile("docs/Scripting.md","utf8")),
    __INTERACTION_STYLES__:JSON.stringify((await Promise.all(
      ["interactions","component-library","component-inputs","component-choices","component-indicators","runtime-authoring"].map(name=>readFile("app/"+name+".css","utf8"))
    )).join("\n"))}});
for(const part of [interpreter,workbench]){
  if(part.outputFiles.length!==1||Object.values(part.metafile.outputs).some(output=>output.imports.length)||
     Object.keys(part.metafile.inputs).some(file=>file.startsWith("tests/")||file==="session/editor.ts"))
    throw new Error("Interaction modules must be self-contained and use the mounted editor");
}
const interactions=workbench.outputFiles[0].contents;
await writeFile("dist/app/interactions.js",interactions);
// Keep the large, self-contained workbench out of the import map. An offline
// preview only creates its module URL when the editor first requests it.
const workbenchSource=workbench.outputFiles[0].text;
const exports=Object.values(workbench.metafile.outputs)[0].exports;
if(/<\/script/i.test(workbenchSource)||!exports.length||exports.some(name=>!/^[$A-Z_a-z][$\w]*$/.test(name)||name==="default"))
  throw new Error("Expected an inline-safe workbench with named exports");
const inlineAtomic='<script type="application/octet-stream" id="mgcanvas-atomic">\n'+atomicSource+'\n</script>';
const inlineWorkbench='<script type="application/octet-stream" id="mgcanvas-interactions">\n'+workbenchSource+'\n</script>';
const lazyLoader=(id,names)=>`const source=document.getElementById("${id}");
const url=URL.createObjectURL(new Blob([source.textContent],{type:"text/javascript"}));
let api;
try { api=await import(url); } finally { URL.revokeObjectURL(url); }
export const {${names.join(",")}}=api;`;
const inlineWriting=writing.map(({name,json})=>
  `<script type="application/json" id="mgcanvas-${name}">${json}</script>`).join("");
const writingLoaders=writing.map(({name})=>["./"+name+".js",`export default JSON.parse(document.getElementById("mgcanvas-${name}").textContent)`]);
const loadWorkbench=lazyLoader("mgcanvas-interactions",exports);
const atomicLoader=lazyLoader("mgcanvas-atomic",["mountMarkdown","mountPlainText"]);
const embedded=[[atomicEntry,atomicLoader],[interactionEntry,loadWorkbench],[avoidanceEntry,avoidance],[layoutEntry,layoutBytes],...writingLoaders].map(([key,bytes])=>
  JSON.stringify(key)+':"data:text/javascript;base64,'+Buffer.from(bytes).toString("base64")+'",').join("");
const inlineModules=latex.importMap.replace('{"imports":{','{"imports":{'+embedded);
const output=await buildEditor("dist/app/main.js",[deferLatex,deferInteractions,deferHandwriting],[atomicEntry,latexEntry,interactionEntry,avoidanceEntry,layoutEntry,...writingEntries]);
if(/<\/script/i.test(output.text))throw new Error("The inline editor bundle contains an HTML script end tag");
await writeFile(output.path,output.text);
await writeFile("dist/app/index.html",index);
await writeFile("dist/app/brand-icon.png",brandMark);
const selectCss=await readFile("app/select.css","utf8");
const inlineCss=workspaceFont+workspaceCss+"\n"+selectCss+"\n"+(await Promise.all(
  ["desktop-layout","desktop-panels","tool-dock","onboarding","workspace-timer","settings","print","png-export","web-component","stickers","mind-inspector","board-search"].map(name=>readFile("app/"+name+".css","utf8"))
)).join("\n");
await writeFile("dist/app/style.css",inlineCss);
const inlinePage=(scripts)=>index
  .replace(iconHref,()=>`href="data:image/png;base64,${brandMark.toString("base64")}"`)
  .replace(cssLink,()=>"<style>\n"+inlineCss+'\n</style>\n<style id="mgcanvas-layout-editor">'+layoutCss+'</style>')
  .replace(entryScript,()=>scripts);
const html=inlinePage(inlineModules+'\n<script type="module" data-mgcanvas-editor>\n'+output.text+'</script>\n'+inlineWorkbench+inlineAtomic+inlineWriting);
await writeFile("dist/"+previewFile,html);
const pngDownload=await build({entryPoints:["app/png-download.ts"],bundle:true,write:false,platform:"browser",format:"esm",
  define:writingDefines,
  target:"es2022",minify:true,metafile:true,supported:{"inline-script":true},legalComments:"eof",charset:"utf8"});
const pngBoot=pngDownload.outputFiles[0].text;
if(pngDownload.outputFiles.length!==1||Object.keys(pngDownload.metafile.inputs).some(path=>path.startsWith("tests/"))||
  Object.values(pngDownload.metafile.outputs).some(file=>file.imports.length)||/<\/script/i.test(pngBoot)){
  throw new Error("The offline PNG renderer must be a self-contained inline script");
}
const pngPage=`<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'wasm-unsafe-eval' 'unsafe-inline' blob:; img-src blob: data:; connect-src 'none'; base-uri 'none'">
</head><body><!-- mgcanvas-input --><canvas id="png-canvas"></canvas><a id="png-download" download="canvas.png">PNG</a><output id="status"></output>
<script type="module" data-mgcanvas-png-renderer>${pngBoot}</script></body></html>`;
await writeFile("dist/ai-render.html",pngPage);
console.log("Built dist/app/index.html, dist/"+previewFile+" and dist/ai-render.html");


// Share the desktop split points with offline hosts. Each host chooses how
// to deliver the modules. The editor continues to use standard import().
async function buildSplitEditor(target,native,windows){
  const exportModules={
    "./layout-editor.ts":{file:layoutEntry.slice(2),exportName:"openLayoutEditor"},
    "../announcements.json":{file:"announcements.js",exportName:"default"},
    "../platform/design-preview.ts":{file:"design-preview.js",exportName:"openDesignPreview"},
    "pdf-lib":{file:"mindmap-pdf.js",exportName:"PDFDocument"},
    "pptxgenjs":{file:"mindmap-pptx.js",exportName:"default"},
    "./html-export.ts":{file:"board-html.js",exportName:"renderBoardHtml"},
  };
  const exportPlugin={
    name:"desktop-export-modules",
    setup({onResolve}){
      deferInteractions.setup({onResolve});
      if(!windows)deferHandwriting.setup({onResolve});
      onResolve({filter:/.*/},({kind,path})=>{
        if(kind==="dynamic-import"&&Object.hasOwn(exportModules,path))return {path:`./${exportModules[path].file}`,external:true};
      });
    },
  };
  const nativeOptions=windows?{...editorOptions,define:{...editorOptions.define,...cacheSource("editor")}}:editorOptions;
  const deferred=[atomicEntry,interactionEntry,avoidanceEntry,...(windows?[]:writingEntries),...Object.values(exportModules).map(({file})=>`./${file}`)];
  const editor=native ? await buildDesktopEntry(target+"/app",nativeOptions,exportPlugin,deferred)
    : [await buildEditor(target+"/main.js",[deferLatex,exportPlugin],[latexEntry,...deferred])];
  const exportAssets=await Promise.all(Object.entries(exportModules).map(async ([library,{file,exportName}])=>{
    const module=await build({
      ...browserModuleOptions,outfile:`${target}/${native?"app/":""}${file}`,define:library==="../platform/design-preview.ts"?designData:editorOptions.define,
      stdin:{contents:`export {${exportName}} from ${JSON.stringify(library==="../announcements.json"?"./announcements.json":library)};`,resolveDir:root+"app"},
    });
    if(module.outputFiles.length!==1||Object.keys(module.metafile.inputs).some(path=>path.startsWith("tests/"))||
      Object.values(module.metafile.outputs).some(output=>output.imports.length)){
      throw new Error("The deferred export module must be self-contained: "+file);
    }
    return module.outputFiles[0];
  }));
  return {editor,exportAssets,deferred};
}
const cacheSource=mode=>({__WINDOWS_WRITING__:JSON.stringify(mode),__WRITING_LICENSE__:JSON.stringify(common.license)});
if(!process.argv.includes("--desktop")){
  const target="dist/embedded";
  const {editor:[entry],exportAssets,deferred}=await buildSplitEditor(target,false,false);
  if(/<\/script/i.test(entry.text))throw Error("Embedded entry must be inline-safe");
  await mkdir(target,{recursive:true});
  await writeFile(target+"/index.html",inlinePage('<!-- mgcanvas-modules -->\n<script type="module" data-mgcanvas-editor>\n'+entry.text+'</script>'));
  const assets=new Map(exportAssets.map(asset=>[posix.basename(asset.path.replaceAll("\\","/")),asset.contents]));
  for(const name of deferred){
    const file=name.slice(2);
    await writeFile(target+"/"+file,assets.get(file)??await readFile("dist/app/"+file));
  }
  await writeFile(target+"/latex.js",latex.inline);
  await writeFile(target+"/modules.json",JSON.stringify([...deferred,latexEntry]));
}else{
  // Keep the native package surface smaller than dist/ (no old previews or unrelated files).
  const target="dist/desktop";
  const windows=process.argv.includes("--windows");
  const {editor:nativeEditor,exportAssets}=await buildSplitEditor(target,true,windows);
  await rm(target,{recursive:true,force:true});
  await mkdir(target,{recursive:true});
  const entry=index
    // Tauri assigns this node a per-page style nonce. Reuse it for the
    // asynchronously mounted editor and CodeMirror's generated styles.
    .replace('</head>','<style id="mg-atomic-styles"></style></head>')
    .replace('href="./style.css"','href="./app/style.css"')
    .replace('src="./main.js"','src="./app/main.js"');
  await writeFile(target+"/index.html",entry);
  await mkdir(target+"/app",{recursive:true});
  // A pinned region needs no React tree, editor assets or native capabilities.
  await Promise.all([
    copyFile("app/desktop-pin.html",target+"/pin.html"),
    writeFile(target+"/app/pin.css",await readFile("app/desktop-pin.css","utf8")+"\n"+selectCss),
    build({entryPoints:["app/desktop-pin-window.ts"],outfile:target+"/app/pin.js",
      bundle:true,platform:"browser",format:"esm",target:"es2022",minify:true,charset:"utf8"}),
  ]);
  await writeFile(target+"/brand-icon.png",brandMark);
  for(const style of ["face","branch","tag"]){
    await copyFile("src-tauri/icons/board-"+style+".ico",target+"/board-"+style+".ico");
  }
  await latex.write(target+"/app/latex");
  await writeFile(target+"/app/atomic-markdown.js",atomicSource);
  await writeFile(target+"/app/interactions.js",interactions);
  if(!windows)await writeWriting(target+"/app");
  await writeFile(target+"/app/avoidance.js",avoidance);
  await writeFile(target+"/app/style.css",inlineCss);
  await copyFile("app/layout-editor.css",target+"/app/layout-editor.css");
  await copyFile("app/share.css",target+"/app/share.css");
  for(const asset of [...nativeEditor,...exportAssets])await writeFile(asset.path,asset.contents);
  // Only the Windows CLI hosts the private PNG page. Keep it outside frontendDist.
  if(process.platform==="darwin"){
    await import("./build-macos.mjs");
    // Ship the same disk command engine without a source checkout or node_modules.
    // Keep it out of the webview assets and the Windows CLI renderer.
    await build({entryPoints:["scripts/mgcanvas.mjs"],outfile:"dist/macos-cli.mjs",
      bundle:true,platform:"node",format:"esm",target:"node24",minify:true,
      banner:{js:'import {createRequire as localRequire} from "node:module";const require=localRequire(import.meta.url);'}});
  }
  const cli="dist/desktop-cli";
  const png=await build({
    entryPoints:["app/desktop-png.ts"],outfile:cli+"/desktop-png.js",write:false,
    define:cacheSource("png"),
    bundle:true,platform:"browser",format:"esm",target:"es2022",minify:true,metafile:true,
    legalComments:"eof",charset:"utf8",
  });
  if(png.outputFiles.length!==1||Object.keys(png.metafile.inputs).some(path=>path.startsWith("tests/"))||
    Object.values(png.metafile.outputs).some(file=>file.imports.length)){
    throw new Error("The desktop PNG renderer must be one self-contained production module");
  }
  // Tauri's EmbeddedAssets reads Brotli-compressed bytes from the executable.
  const compress=bytes=>brotliCompressSync(bytes,{params:{[zlib.BROTLI_PARAM_QUALITY]:10}});
  await rm(cli,{recursive:true,force:true});
  await mkdir(cli,{recursive:true});
  await writeFile(cli+"/png-render.html.br",compress(await readFile("app/png-render.html")));
  await writeFile(cli+"/desktop-png.js.br",compress(png.outputFiles[0].contents));
  if(windows){
    const modules=[nativeEditor[0].text,png.outputFiles[0].text];
    if(!modules[0].includes("desktop_writing")||!modules[1].includes("/writing/")||modules[1].includes("desktop_writing")||
      modules.some(code=>code.includes("d09GMgAB")))
      throw new Error("Windows must use the shared font cache without embedding WOFF2 data");
  }
  console.log("Staged workbench in dist/desktop and offline renderer in dist/desktop-cli");
}
