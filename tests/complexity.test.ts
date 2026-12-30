import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {fileURLToPath} from "node:url";

test("the TypeScript parser scores nested TSX functions independently at the complexity limit",t=>{
  const cwd=mkdtempSync(join(tmpdir(),"mg-complexity-"));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  for(const root of ["core","features","session","scene","renderers","platform","app","obsidian-plugin/src"]){
    mkdirSync(join(cwd,root),{recursive:true});
  }
  const script=fileURLToPath(new URL("../scripts/check-complexity.mjs",import.meta.url));
  const run=(branches:number)=>{
    writeFileSync(join(cwd,"app","Panel.tsx"),`function Panel(ready: boolean) {
  function choose() {
    ${"if (ready) return 1;".repeat(branches)}
    return 0;
  }
  return <span>{ready && choose()}</span>;
}`);
    return spawnSync(process.execPath,[script],{cwd,encoding:"utf8",windowsHide:true});
  };
  const below=run(28);
  assert.equal(below.status,0,below.stderr || below.stdout);
  assert.match(below.stdout,/functions: 2\b/);
  assert.match(below.stdout,/maximum: 29\b/);
  const atLimit=run(29);
  assert.equal(atLimit.status,1,atLimit.stderr || atLimit.stdout);
  assert.match(atLimit.stdout,/app\/Panel\.tsx:2:3 choose 30\b/);
  assert.match(atLimit.stdout,/hotspots: 1\b/);
});
