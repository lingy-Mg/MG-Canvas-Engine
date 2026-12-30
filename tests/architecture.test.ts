import assert from "node:assert/strict";
import {readdirSync} from "node:fs";
import {test} from "node:test";
import {build} from "esbuild";

test("production modules are reachable, have no static import cycles and keep core independent",async()=>{
  // Workers, pin windows and export pages are bundled separately. Follow dynamic imports
  // for reachability, but only static imports participate in initialization.
  const {metafile:{inputs}}=await build({
    entryPoints:[
      "app/main.tsx","app/html-viewer.ts","app/desktop-png.ts","app/png-download.ts","app/desktop-pin-window.ts",
      "app/interaction-worker.ts","platform/project-worker.ts","platform/psd-worker.ts",
      "obsidian-plugin/src/main.ts","obsidian-plugin/convert-worker.ts",
      "scripts/mgcanvas.mjs","scripts/mgcanvas-mcp.mjs",
    ],
    packages:"external",bundle:true,format:"esm",splitting:true,jsx:"automatic",
    write:false,metafile:true,outdir:"dist/architecture",
  });
  const done=new Set<string>(),stack:string[]=[];
  function visit(file:string){
    if(done.has(file))return;
    const start=stack.indexOf(file);
    if(start>=0)assert.fail("Circular import: "+[...stack.slice(start),file].join(" → "));
    stack.push(file);
    for(const dep of inputs[file].imports){
      if(file.startsWith("core/"))assert.ok(dep.path.startsWith("core/"),file+" → "+dep.path);
      if(!dep.external&&dep.kind==="import-statement")visit(dep.path);
    }
    stack.pop();
    done.add(file);
  }
  for(const file of Object.keys(inputs))visit(file);
  const directories=["core","features","session","scene","renderers","platform","app","obsidian-plugin/src"];
  const modules=directories.flatMap(dir=>readdirSync(dir,{recursive:true,encoding:"utf8"})
    .filter(name=>/\.tsx?$/.test(name)&&!name.endsWith(".d.ts"))
    .map(name=>dir+"/"+name.replaceAll("\\","/")));
  assert.deepEqual(modules.filter(file=>!done.has(file)),[],"Modules unreachable from production entries");
});
