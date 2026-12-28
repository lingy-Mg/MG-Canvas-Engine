import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {fileURLToPath} from "node:url";
import {demo} from "../app/demo.ts";
import {commitCanvasFiles} from "../features/attachments.ts";
import {deleteBoardSelection} from "../features/flow.ts";
import {AssetVault} from "../features/image-assets.ts";
import {listProjectVersions,readProjectVersion,writeProjectArchive} from "../platform/project-archive.ts";
import {EditorSession} from "../session/editor.ts";

const examples=fileURLToPath(new URL("../skills/mg-canvas-diagrams/examples/",import.meta.url));
function python(...args:string[]){
  const result=spawnSync(process.platform==="win32"?"python":"python3",["-B","-X","utf8",...args],
    {cwd:examples,encoding:"utf8",windowsHide:true});
  if(result.error)throw result.error;
  return result;
}

test("the portable Python reader stays lazy and copies roll history with the retained attachment",async t=>{
  const folder=mkdtempSync(join(tmpdir(),"mg-skill-versions-"));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const source=join(folder,"source.mgcanvas"),copy=join(folder,"copy.mgcanvas"),same=join(folder,"same.mgcanvas");
  const editor=new EditorSession(demo,{offset:{x:0,y:0},zoom:1}),vault=new AssetVault();
  const before=Uint8Array.of(1,2,3),after=Uint8Array.of(4,5,6);
  assert(commitCanvasFiles(editor,vault,[{name:"test.bin",bytes:before}],{x:0,y:0},editor.generation));
  const assets=new Map(vault.capture(editor.doc));
  const a=await writeProjectArchive(editor.doc,assets,{title:"A"},undefined,undefined,1);
  assets.set(Object.keys(editor.doc.assets)[0],after);
  const b=await writeProjectArchive(editor.doc,assets,{title:"B"},undefined,a,2);
  assert(deleteBoardSelection(editor));
  const c=await writeProjectArchive(editor.doc,new Map(),{title:"C"},undefined,b,3);
  writeFileSync(source,await c.bytes());

  const copied=python("append-map-copy.py","--source",source,"--out",copy,"--id","new-map","--x","0","--y","0");
  assert.equal(copied.status,0,copied.stderr);
  const unchanged=python("-c",`
from pathlib import Path
import sys
from project_file import open_package, write_new_copy
with open_package(Path(sys.argv[1])) as (board, archive):
    write_new_copy(Path(sys.argv[2]), board, archive)
`,copy,same);
  assert.equal(unchanged.status,0,unchanged.stderr);
  for(const file of [copy,same]){
    const bytes=readFileSync(file),versions=await listProjectVersions(bytes);
    assert.deepEqual(versions.map(item=>item.title),["C","C","B"]);
    assert.ok(versions[0].savedAt!>3);
    assert.equal(versions[1].savedAt,3);
    assert.equal((await readProjectVersion(bytes,0)).document.order.at(-1),"new-map");
    assert.deepEqual((await readProjectVersion(bytes,1)).document.order,editor.doc.order);
    assert.deepEqual((await readProjectVersion(bytes,2)).assets[0].bytes,after);
  }
  const checks=python("-c",`
from pathlib import Path
from zipfile import BadZipFile, ZipFile
import sys
from project_file import open_package, write_new_copy
source = Path(sys.argv[1])
with ZipFile(source) as z:
    data = {name: z.read(name) for name in z.namelist()}
    assert data["history/0.json"] == data["board.json"]
    assert [key for key in data if key.endswith(".bin")] == ["history/assets/0.bin"]
other = source.with_name("other.mgcanvas")
for key in ("history/3.json", "history/assets/00.bin", "history/assets/1.bin", "../history/1.json"):
    with ZipFile(other, "w") as z:
        for name, content in data.items():
            z.writestr(name, content)
        z.writestr(key, b"unexpected")
    try:
        with open_package(other):
            raise AssertionError("Extra entry was accepted: " + key)
    except BadZipFile:
        pass
with ZipFile(source) as z:
    raw = bytearray(source.read_bytes())
    entry = z.getinfo("history/assets/0.bin")
    raw[entry.header_offset + 30 + len(entry.filename)] ^= 1
    other.write_bytes(raw)
target = source.with_name("rejected.mgcanvas")
with open_package(other) as (board, archive):
    assert board["title"] == "C"
    try:
        write_new_copy(target, board, archive)
        raise AssertionError("Retained damaged media was published")
    except BadZipFile:
        assert not target.exists()
`,copy);
  assert.equal(checks.status,0,checks.stderr);
});
