import assert from "node:assert/strict";
import {test} from "node:test";
import {createHash} from "node:crypto";
import {gzipSync} from "node:zlib";
import {Workbench} from "../obsidian-plugin/src/workbench.ts";

const compressed = gzipSync("offline");
const asset = {sha256:createHash("sha256").update(compressed).digest("hex"),
  pageHash:createHash("sha256").update("offline").digest("hex")};
function setup(inline = false) {
  const reads:string[] = [];
  const state = {bytes:Uint8Array.from(compressed).buffer};
  const adapter = {async readBinary(path:string) {
    reads.push(path);
    return state.bytes;
  }};
  const source = inline ? {...asset,inline:compressed.toString("base64")} : asset;
  const plugin = {app:{vault:{adapter}},manifest:{dir:".config/plugins/map-it-out"}};
  const loader = new Workbench(plugin as never,{"editor.html":source,"extra.js":source});
  return {loader,reads,state};
}

test("Obsidian shares a single verified entry, defers modules and releases idle bytes", async t => {
  t.mock.timers.enable({apis:["setTimeout"]});
  const {loader,reads} = setup();
  assert.deepEqual(reads,[]);
  const [first,second] = await Promise.all([loader.acquire(),loader.acquire()]);
  assert.equal(first,second);
  assert.equal(loader.page(first),loader.page(second));
  assert.equal(new TextDecoder().decode(first),"offline");
  assert.deepEqual(reads,[".config/plugins/map-it-out/runtime/editor.html.gz"]);
  const [a,b] = await Promise.all([loader.module("extra.js"),loader.module("extra.js")]);
  assert.equal(a,b);
  assert.equal(a.type,"text/javascript");
  assert.equal(await loader.module("extra.js"),a);
  assert.equal(reads.length,2);
  loader.release();
  t.mock.timers.tick(16000);
  assert.equal(await loader.acquire(), first);
  loader.release();
  loader.release();
  t.mock.timers.tick(16000);
  assert.notEqual(await loader.acquire(),first);
  assert.notEqual(await loader.module("extra.js"),a);
  loader.release();
  loader.clear();
});

test("visible leaf preparation overlaps a vault read and releases the page after cancellation",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const {loader,reads}=setup();
  loader.prepare();
  loader.prepare();
  assert.equal(reads.length,1);
  const page=await loader.acquire();
  loader.release();
  await Promise.resolve();
  t.mock.timers.tick(16000);
  assert.notEqual(await loader.acquire(),page);
  assert.equal(reads.length,2);
  loader.release();
  loader.clear();
});

test("Obsidian evicts the least recently used module when the byte budget fills",async()=>{
  const raw=new Uint8Array(3*1024*1024);
  const compressed=Uint8Array.from(gzipSync(raw));
  const asset={sha256:createHash("sha256").update(compressed).digest("hex")};
  const reads:string[]=[];
  const adapter={async readBinary(path:string){reads.push(path);return compressed.buffer;}};
  const plugin={app:{vault:{adapter}},manifest:{dir:"plugin"}};
  const loader=new Workbench(plugin as never,{"a.js":asset,"b.js":asset,"c.js":asset});
  const a=await loader.module("a.js"),b=await loader.module("b.js");
  assert.equal(await loader.module("a.js"),a);
  await loader.module("c.js");
  assert.equal(await loader.module("a.js"),a);
  assert.notEqual(await loader.module("b.js"),b);
  assert.equal(reads.length,4);
  loader.clear();
});

test("Obsidian resource requests cannot escape the module manifest or execute a mismatched file", async () => {
  const {loader,reads,state} = setup();
  for (const name of ["../other.js","editor.html","toString","missing.js",{},null])
    await assert.rejects(loader.module(name),/未知/);
  assert.equal(reads.length,0);
  const saved = state.bytes;
  state.bytes = new ArrayBuffer(2);
  await assert.rejects(loader.acquire(),/版本不匹配/);
  loader.release();
  state.bytes = saved;
  assert.equal(new TextDecoder().decode(await loader.acquire()),"offline");
  loader.release();
  loader.clear();
});

test("Obsidian community bundle can load the entry and deferred modules without a runtime directory", async () => {
  const {loader,reads} = setup(true);
  assert.equal(new TextDecoder().decode(await loader.acquire()),"offline");
  assert.equal(await (await loader.module("extra.js")).text(),"offline");
  assert.equal(reads.length,0);
  loader.release();
  loader.clear();
});

test("Obsidian compatibility page uses verified bytes even when Blob APIs lose the HTML",async t=>{
  const prefix = '<title>画板🖊</title><script data-obsidian="';
  const suffix = '" id="mgcanvas-embed"></script>';
  const page = prefix+suffix+" ".repeat(2*1024*1024);
  const gzip = gzipSync(page);
  const descriptor = {sha256:createHash("sha256").update(gzip).digest("hex"),
    pageHash:createHash("sha256").update(page).digest("hex"),tokenOffset:prefix.length};
  const adapter = {async readBinary(){return Uint8Array.from(gzip).buffer;}};
  const plugin = {app:{vault:{adapter}},manifest:{dir:".obsidian/plugins/map-it-out"}};
  const loader = new Workbench(plugin as never,{"editor.html":descriptor});
  t.mock.method(Response.prototype,"blob",async()=>new Blob([]));
  t.mock.method(Blob.prototype,"text",async()=>"");
  const bytes = await loader.acquire();
  const token = crypto.randomUUID();
  assert.equal(loader.compatibilitySource(bytes,token),prefix+token+page.slice(prefix.length));
  assert.throws(()=>loader.compatibilitySource(bytes,'"><script>'),/参数校验/);
  loader.release();
  loader.clear();
  descriptor.pageHash = asset.pageHash;
  await assert.rejects(loader.acquire(),/解压后校验失败/);
  loader.release();
  descriptor.pageHash = createHash("sha256").update(page).digest("hex");
  assert.equal((await loader.acquire()).byteLength,bytes.byteLength);
  loader.release();
  loader.clear();
});
