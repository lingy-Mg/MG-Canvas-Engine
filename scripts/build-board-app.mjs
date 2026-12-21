// Pack the actual web build, never a second hand-maintained editor.
import {readFile,writeFile} from "node:fs/promises";
import {gzipSync,gunzipSync} from "node:zlib";
import {fileURLToPath} from "node:url";
import {previewFile} from "./release.mjs";
import {execFileSync} from "node:child_process";
process.chdir(fileURLToPath(new URL("../",import.meta.url)));
const assets="skills/mg-canvas-diagrams/assets/";
const output=assets+"workspace.html.gz",notices="THIRD-PARTY-NOTICES.md";
const check=process.argv.includes("--check");
if(!check)execFileSync(process.execPath,["scripts/build.mjs"],{stdio:"inherit"});
const html=await readFile("dist/"+previewFile,"utf8");
if(!html.includes("mgcanvas-embed")||!html.includes("<!-- mgcanvas-input -->"))throw new Error("Missing portable workbench entry");
const license=await readFile(notices);
if(check){
  if(gunzipSync(await readFile(output)).toString()!==html||!(await readFile(assets+notices)).equals(license))
    throw new Error("Rebuild the skill from the current web app with node scripts/build-board-app.mjs");
}else{
  await writeFile(output,gzipSync(html,{level:9}));
  await writeFile(assets+notices,license);
}
console.log("Standalone skill uses the full web workbench:",Buffer.byteLength(html),"bytes");
