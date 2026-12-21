import {build} from "esbuild";
import {fileURLToPath} from "node:url";
import {mkdir,readFile,writeFile} from "node:fs/promises";
const source=name=>new URL(name,import.meta.url);
const output=source("../../dist/qa/aurora/");
await mkdir(output,{recursive:true});
for(const [entry,file] of [["player","凌霄一号.html"],["frames","frames.html"]]){
  const script=await build({entryPoints:[fileURLToPath(source(entry+".mjs"))],bundle:true,write:false,format:"iife",charset:"utf8"});
  const template=entry==="player"?await readFile(source("index.html"),"utf8"):
    '<!doctype html><meta charset="utf-8"><canvas width="720" height="480"></canvas><script>/* program */</script>';
  const css=await readFile(source("style.css"),"utf8");
  const page=template.replace("/* theme */",()=>css).replace("/* program */",()=>script.outputFiles[0].text);
  await writeFile(new URL(file,output),page);
}
