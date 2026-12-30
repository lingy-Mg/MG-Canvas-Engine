import assert from "node:assert/strict";
import {test} from "node:test";
import {createHash,randomBytes} from "node:crypto";
import {gzipSync} from "node:zlib";
import {decode,inflate,unpack} from "../obsidian-plugin/src/assets.ts";
import {Workbench} from "../obsidian-plugin/src/workbench.ts";

const hash=(bytes:Uint8Array)=>createHash("sha256").update(bytes).digest("hex");

test("WebView gzip decodes inline resources across multiple chunks without fetching or reading a Blob",async t=>{
  const original=Uint8Array.from(randomBytes(200_000)),packed=gzipSync(original);
  const inline=packed.toString("base64");
  t.mock.method(Blob.prototype,"stream",()=>{throw new Error("Blob stream unavailable");});
  t.mock.method(Response.prototype,"blob",async()=>new Blob([]));
  // Older WebViews only have atob.
  const descriptor=Object.getOwnPropertyDescriptor(Uint8Array,"fromBase64");
  if(descriptor){
    Object.defineProperty(Uint8Array,"fromBase64",{value:undefined,configurable:true});
    t.after(()=>Object.defineProperty(Uint8Array,"fromBase64",descriptor));
  }
  const compressed=decode(inline);
  assert.deepEqual(new Uint8Array(compressed),Uint8Array.from(packed));
  assert.deepEqual(await inflate(compressed),original);
  const worker=await unpack(inline,"text/javascript");
  assert.equal(worker.type,"text/javascript");
  assert.deepEqual(new Uint8Array(await worker.arrayBuffer()),original);
});

test("WebView gzip rejects a bad header, corrupt trailer, premature EOF and cancellation",async()=>{
  const packed=Uint8Array.from(gzipSync("笔记".repeat(100_000)));
  await assert.rejects(inflate(new ArrayBuffer(2)),/gzip/);
  const corrupt=packed.slice();
  corrupt[corrupt.length-8]^=1;
  await assert.rejects(inflate(corrupt.buffer));
  const truncated=packed.slice(0,18);
  truncated.fill(0,14);
  await assert.rejects(inflate(truncated.buffer));
  const controller=new AbortController();
  const loading=inflate(packed.buffer,controller.signal);
  controller.abort();
  await assert.rejects(loading,{name:"AbortError"});
  await assert.rejects(inflate(packed.buffer,controller.signal),{name:"AbortError"});
  assert.equal((await inflate(packed.buffer)).length,600_000);
});

test("WebView module verification refuses a wrong decompressed digest and clears the failed request",async()=>{
  const text=new TextEncoder().encode("export const label='画板●';"),packed=gzipSync(text);
  const module={sha256:hash(packed),moduleHash:"incorrect",inline:packed.toString("base64")};
  const loader=new Workbench({app:{vault:{}},manifest:{dir:"unused"}} as never,{"notes.js":module});
  await assert.rejects(loader.module("notes.js"),/解压后校验失败/);
  module.moduleHash=hash(text);
  assert.deepEqual(new Uint8Array(await (await loader.module("notes.js")).arrayBuffer()),text);
  loader.clear();
});

test("An old webview reports missing gzip before any code is loaded",async t=>{
  const original=Object.getOwnPropertyDescriptor(globalThis,"DecompressionStream")!;
  Object.defineProperty(globalThis,"DecompressionStream",{value:undefined,configurable:true});
  t.after(()=>Object.defineProperty(globalThis,"DecompressionStream",original));
  await assert.rejects(inflate(Uint8Array.from(gzipSync("text")).buffer),/不支持 gzip 解压/);
});

test("A timed-out adapter cannot overwrite the verified entry acquired by a later retry",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const text=new TextEncoder().encode("可重试"),packed=Uint8Array.from(gzipSync(text));
  const stale=Promise.withResolvers<ArrayBuffer>();
  let reads=0;
  const adapter={readBinary:async()=>++reads===1?stale.promise:packed.buffer};
  const plugin={app:{vault:{adapter}},manifest:{dir:"test"}};
  const loader=new Workbench(plugin as never,{"editor.html":{sha256:hash(packed),pageHash:hash(text)}});
  const failed=assert.rejects(loader.acquire(),/读取插件资源超时/);
  t.mock.timers.tick(30001);
  await failed;
  loader.release();
  const retry=await loader.acquire();
  stale.resolve(new ArrayBuffer(1));
  assert.deepEqual(retry,text);
  assert.equal(await loader.acquire(),retry);
  assert.equal(reads,2);
  loader.release();
  loader.release();
  loader.clear();
});
