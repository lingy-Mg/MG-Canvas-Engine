import { readFileSync, readdirSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { parse } from "acorn";
import { join } from "node:path";
import { transformSync } from "esbuild";
for (const directory of ["core","features","session","scene","renderers","platform","app","obsidian-plugin","scripts","tests"]) {
  for (const entry of readdirSync(directory,{recursive:true,withFileTypes:true})) {
    if (!entry.isFile() || !/\.(ts|tsx|mjs)$/.test(entry.name)) continue;
    const file=join(entry.parentPath,entry.name);
    const source=readFileSync(file,"utf8");
    // The browser UI uses esbuild for TS parameter properties as well as JSX.
    const jsx=entry.name.endsWith(".tsx");
    if(jsx||directory==="app"&&entry.name.endsWith(".ts")){
      transformSync(source,{loader:jsx?"tsx":"ts",jsx:"automatic",sourcefile:file});
      continue;
    }
    // Match the standalone build. Node --check can parse .ts as plain JavaScript.
    try{
      const js=entry.name.endsWith(".ts")?stripTypeScriptTypes(source):source;
      parse(js,{sourceType:"module",ecmaVersion:"latest"});
    }catch(error){
      console.error(file);
      throw error;
    }
  }
}
