// Standalone design experiment. Never included in the workbench build.
import {readFile,mkdir,writeFile} from "node:fs/promises";
import {build} from "esbuild";
import {resolve} from "node:path";

const root="scripts/print-preview/";
const fixtures=["Book-Swap","MG-Canvas-架构与流程/MG-Canvas-架构与流程"];
const boards=await Promise.all(fixtures.map(name=>readFile("docs/fixtures/"+name+".mgcanvas","utf8")));
const bundle=await build({
  entryPoints:[root+"preview.ts"],write:false,platform:"browser",bundle:true,format:"iife",
  minify:true,charset:"utf8",target:"es2022",define:{__SAMPLES__:JSON.stringify(boards)},
});
const html=(await readFile(root+"template.html","utf8"))
  .replace("<!--preview-->",()=>"<script>"+bundle.outputFiles[0].text.replace(/<\/script/gi,"<\\/script")+"</script>")
  .replace("ICON_BASE64",await readFile("app/brand-icon.png","base64"));
const dir=resolve("dist/qa/print-preview");
await mkdir(dir,{recursive:true});
await writeFile(resolve(dir,"preview.html"),html);
console.log(resolve(dir,"preview.html"));
