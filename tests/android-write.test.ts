import assert from "node:assert/strict";
import {execFileSync,spawnSync} from "node:child_process";
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test from "node:test";
import {AssetVault} from "../features/image-assets.ts";
import {encodeProjectArchive,readProjectInput} from "../platform/project-archive.ts";
import {mixed} from "./fixtures/mixed.ts";

test("Android guarded provider handles shrink, concurrent tail edit, truncation, interrupted write and unsafe reorder",async t=>{
  if(spawnSync("javac",["-version"]).error){t.skip("Requires a JDK");return;}
  const root=mkdtempSync(join(tmpdir(),"mgcanvas-android-write-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const source="src-tauri/gen/android/app/src/main/java/app/mgcanvas/desktop/GuardedBoardWrite.java";
  execFileSync("javac",["-encoding","UTF-8","--release","8","-d",root,source,"tests/android/GuardedBoardWriteTest.java"]);
  const doc={...mixed,assets:{},order:[],objects:{}},vault=new AssetVault();
  const archive=async(title:string)=>new Uint8Array(await (await encodeProjectArchive(doc,vault,{title})).arrayBuffer());
  const before=await archive("Longer original project title for shrinking the ZIP after an edit");
  const next=await archive("New");
  assert(before.length>next.length);
  writeFileSync(join(root,"before"),before);
  writeFileSync(join(root,"next"),next);
  execFileSync("java",["-ea","-cp",root,"app.mgcanvas.desktop.GuardedBoardWriteTest",root]);
  const result=readFileSync(join(root,"result"));
  assert.equal(result.length,before.length);
  assert.equal((await readProjectInput(result)).title,"New");
});
