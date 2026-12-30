import {test} from "node:test";
import assert from "node:assert/strict";
import type {TFile, TFolder} from "obsidian";
import {boardModified,boardSnapshots,BoardStorage,createBoard,readBoard,recoverBoard,recoverSnapshot} from "../obsidian-plugin/src/storage.ts";
import {BoardSnapshots} from "../obsidian-plugin/src/host-snapshots.ts";
import {blankBoard,MAX_PROJECT_ARCHIVE_BYTES} from "../platform/project-format.ts";
import {readValidatedProjectInput} from "../platform/project-archive.ts";

const bytes = (text: string) => new TextEncoder().encode(text).buffer;
const decode = (data: ArrayBuffer) => new TextDecoder().decode(data);

test("the plugin seed opens with the mainline project reader and has an independent identity", async () => {
  const seed = () => readValidatedProjectInput(new Uint8Array(blankBoard("计划")));
  const [a,b] = await Promise.all([seed(),seed()]);
  assert.equal(a.title,"计划");
  assert.equal(a.encoding,"editable");
  assert.deepEqual(a.document.order,[]);
  assert.notEqual(a.document.id,b.document.id);
});

test("vault opens, previews and scans reject oversized boards before allocating their bytes",async()=>{
  let reads=0;
  const vault={readBinary:async()=>{reads++;return bytes("board");}};
  const file={stat:{size:MAX_PROJECT_ARCHIVE_BYTES+1}} as TFile;
  await assert.rejects(readBoard(vault,file),/画板超过/);
  assert.equal(reads,0);
  file.stat.size--;
  assert.equal(decode(await readBoard(vault,file)),"board");
  assert.equal(reads,1);
});

test("vault readers and pending saves leave a protected replacement alone",async()=>{
  const {vault,file,open,files}=fixture();
  const session=open(),sealed=Uint8Array.of(137,77,71,67,69,13,10,26,1).buffer;
  await vault.modifyBinary(file,sealed);
  await assert.rejects(readBoard(vault,file),/加密画板/);
  await assert.rejects(session.write(bytes("changed")),/加密画板/);
  assert.deepEqual(files.get(file),sealed);
  assert.equal(files.size,1);
});

function fixture() {
  const folder = {path: "图"} as TFolder;
  const paths = new Map<string, TFile | TFolder>([[folder.path, folder]]);
  const files = new Map<TFile, ArrayBuffer>();
  const backups = new Map<string, ArrayBuffer>();
  const dirs = new Set<string>();
  function add(path: string, data: ArrayBuffer) {
    if (paths.has(path)) throw new Error("already exists");
    const basename = path.split("/").at(-1)!.replace(/\.mgcanvas$/, "");
    const file = {path, basename, extension:"mgcanvas", parent:folder, stat:{size:data.byteLength,ctime:1,mtime:1}} as TFile;
    files.set(file, data);
    paths.set(path, file);
    return file;
  }
  const vault = {
    adapter: {
      async exists(path: string) { return dirs.has(path) || backups.has(path); },
      async mkdir(path: string) { dirs.add(path); },
      async list(path: string) {
        return {files:Array.from(backups.keys()).filter(p=>p.startsWith(path+"/")),
          folders:Array.from(dirs).filter(p=>p.startsWith(path+"/"))};
      },
      async stat(path: string) {
        const data = backups.get(path);
        return data ? {type:"file" as const,ctime:1,mtime:1,size:data.byteLength}:null;
      },
      async readBinary(path: string) { return backups.get(path)!.slice(0); },
      async writeBinary(path: string,data:ArrayBuffer) { backups.set(path,data.slice(0)); },
      async remove(path: string) { backups.delete(path); },
    },
    getAbstractFileByPath(path: string) { return paths.get(path) ?? null; },
    async readBinary(file: TFile) { return files.get(file)!.slice(0); },
    async modifyBinary(file: TFile, data: ArrayBuffer) {
      files.set(file, data);
      file.stat.size = data.byteLength;
      file.stat.mtime++;
    },
    async createBinary(path: string, data: ArrayBuffer) { return add(path, data); },
  };
  const file = add("图/计划.mgcanvas", bytes("first"));
  const open = () => new BoardStorage(vault, file, files.get(file)!);
  return {paths, files, backups, vault, file, open, read: (file: TFile) => decode(files.get(file)!)};
}

test("Obsidian checks every byte including the final partial word before writing",async()=>{
  for(let length=1;length<=9;length++)for(let i=0;i<length;i++){
    const {vault,file,files,read}=fixture();
    const original=bytes("a".repeat(length));
    const other=original.slice(0);
    new Uint8Array(other)[i]++;
    files.set(file,other);
    const storage=new BoardStorage(vault,file,original);
    assert.equal(await storage.changed(),true);
    assert.notEqual(await storage.write(bytes("save")),file);
    assert.equal(read(file),decode(other));
  }
});

test("Obsidian lists recovery files once for both generations, including on a synced drive",async()=>{
  const {vault,open,backups}=fixture(),store=open();
  const list=vault.adapter.list;
  let lists=0;
  vault.adapter.list=async path=>{lists++;return list(path);};
  for(const value of ["two","three","four"])await store.write(bytes(value));
  assert.equal(lists,3);
  assert.deepEqual(Array.from(backups.values(),decode).sort(),["four","three","two"]);
});

test("Obsidian new boards keep both files if two panes pick the same name", async () => {
  const {vault, read} = fixture();
  const create = () => createBoard(vault, "/", "未命名画板", bytes);
  const [first, second] = await Promise.all([create(), create()]);
  assert.equal(first.path, "未命名画板.mgcanvas");
  assert.equal(second.path, "未命名画板 2.mgcanvas");
  assert.equal(read(second), "未命名画板 2");
});

test("Obsidian concurrent panes serialize comparison and follow their own conflict copy", async () => {
  const {file, open, read, files} = fixture();
  const a = open(), b = open();
  const [first, copy] = await Promise.all([a.write(bytes("left")), b.write(bytes("right"))]);
  assert.equal(first, file);
  assert.equal(copy.path, "图/计划 - 冲突副本.mgcanvas");
  assert.equal(read(first), "left");
  assert.equal(read(copy), "right");
  assert.equal(await b.write(bytes("next")), copy);
  assert.equal(read(copy), "next");
  assert.equal(read(first), "left");
  assert.equal(files.size, 2);
  assert.equal(await b.changed(), false);
});

test("Obsidian 2 MiB save shares the preflight and readback across panes and a transferable index copy", async () => {
  const {vault, file, files, open} = fixture();
  const size = 2 * 1024 * 1024;
  await vault.modifyBinary(file, new ArrayBuffer(size));
  const writer = open(), peer = open();
  const originalRead = vault.readBinary, originalWrite = vault.modifyBinary;
  const events: Promise<boolean>[] = [];
  let reads = 0, transfer: ReturnType<typeof boardModified>;
  vault.readBinary = async file => { reads++; return originalRead(file); };
  vault.modifyBinary = async (file, data) => {
    await originalWrite(file, data);
    // Listener order is not fixed across tabs.
    events.push(writer.changed());
    transfer = boardModified(file);
    assert.equal(transfer?.(), undefined);
    events.push(peer.changed());
  };
  const data = new Uint8Array(size);
  data[size - 1] = 7;
  await writer.write(data.buffer);
  assert.deepEqual(await Promise.all(events), [false, true]);
  const source = transfer?.();
  assert(source && source !== data.buffer);
  assert.equal(new Uint8Array(structuredClone(source, {transfer:[source]}))[size - 1], 7);
  assert.equal(data.byteLength, size);
  assert.equal(reads, 3);
  // A later external edit can reuse both timestamp and size. Its notification
  // must retire the saved bytes and force a fresh content comparison.
  const other = data.slice();
  other[0] = 11;
  files.set(file, other.buffer);
  assert.equal(boardModified(file), undefined);
  assert.equal(transfer?.(), undefined);
  assert.equal(await writer.changed(), true);
  assert.equal(reads, 4);
  const copy = await writer.write(data.buffer);
  assert.notEqual(copy, file);
  assert.equal(files.get(file), other.buffer);
  assert.equal(reads, 6);
});

test("Obsidian keeps two pre-save generations and recovers a checked sibling without changing the live session", async()=>{
  const {vault,open,read,file,backups}=fixture(), storage=open();
  await assert.rejects(recoverBoard(vault,file),/没有写入前的备份/);
  for(const text of ["second","third","fourth"])await storage.write(bytes(text));
  assert.equal(backups.size,3);
  const last=(await boardSnapshots(vault)).find(item=>!item.edit)!.path;
  const other=last.slice(0,last.lastIndexOf("/"))+"/user.mgcanvas";
  backups.set(other,bytes("unrelated"));
  const first=await recoverBoard(vault,file);
  assert.equal(read(first),"third");
  assert.equal(read(file),"fourth");
  assert.equal(storage.target,file);
  backups.set(last,bytes("THIRD"));
  const second=await recoverBoard(vault,file);
  assert.notEqual(first,second);
  assert.equal(read(second),"second");
  await storage.write(bytes("fifth"));
  assert.equal(decode(backups.get(other)!),"unrelated");
  assert.equal(decode(backups.get(last)!),"THIRD");
  assert.equal(read(file),"fifth");
});

test("Obsidian repeated retries retain the preceding different version and never prune a modified backup",async()=>{
  const {vault,file,open,backups,read}=fixture(),storage=open();
  await storage.write(bytes("second"));
  const write = vault.modifyBinary;
  vault.modifyBinary=async()=>{throw new Error("full");};
  for (let n=0;n<3;n++)await assert.rejects(storage.write(bytes("third")),/full/);
  assert.deepEqual(Array.from(backups.values(),decode),["first","second","third"]);
  const oldest=Array.from(backups.keys()).sort()[0];
  backups.set(oldest,bytes("edited"));
  vault.modifyBinary=write;
  await storage.write(bytes("third"));
  await storage.write(bytes("fourth"));
  assert.equal(decode(backups.get(oldest)!),"edited");
  assert.equal(read(await recoverBoard(vault,file)),"third");
});

test("Obsidian aborts before modify on backup failures or changed bytes during the backup", async()=>{
  for(const mode of ["full","partial","peer"]){
    const {vault,file,open,read,backups,files}=fixture(),store=open();
    await store.write(bytes("saved"));
    const write=vault.adapter.writeBinary;
    vault.adapter.writeBinary=async (path,data)=>{
      if(mode==="full")throw new Error("full");
      await write(path,mode==="partial"?bytes("half"):data);
      if(mode==="peer")files.set(file,bytes("other"));
    };
    let writes=0;
    vault.modifyBinary=async()=>{writes++;};
    if(mode==="peer"){
      const fork=await store.write(bytes("local"));
      assert.equal(read(fork),"local");
      assert.equal(read(file),"other");
    }else{
      await assert.rejects(store.write(bytes("local")),/full|备份完整/);
      assert.equal(read(file),"saved");
      assert.equal(backups.size,2);
      assert.equal(read(await recoverBoard(vault,file)),"first");
    }
    assert.equal(writes,0);
  }
});

test("Obsidian can recover the pre-write file even if modify truncated it and then threw",async()=>{
  const {vault,file,open,read,files}=fixture(),storage=open();
  vault.modifyBinary=async()=>{
    files.set(file,bytes(""));
    throw new Error("interrupted");
  };
  await assert.rejects(storage.write(bytes("local")),/interrupted/);
  const recovered=await recoverBoard(vault,file);
  assert.equal(read(recovered),"first");
  assert.equal(read(file),"");
  assert.equal(storage.target,file);
  const pending=(await boardSnapshots(vault)).find(item=>item.edit)!;
  assert.equal(read(await recoverSnapshot(vault,pending)),"local");
});

test("Obsidian recovers the last edit after deletion, even when the previous backup is damaged",async()=>{
  const {vault,file,open,read,files,paths,backups}=fixture(),store=open();
  for(const value of ["one","two","three","four"])await store.write(bytes(value));
  paths.delete(file.path);
  files.delete(file);
  const snapshots=await boardSnapshots(vault);
  assert.equal(snapshots.length,3);
  assert.equal(snapshots.filter(item=>item.edit).length,1);
  const latest=snapshots.find(item=>item.edit)!;
  const previous=snapshots.find(item=>!item.edit)!;
  backups.set(previous.path,bytes("tampered"));
  await assert.rejects(recoverSnapshot(vault,previous),/无法确认备份/);
  await assert.rejects(recoverSnapshot(vault,{...latest,path:"../file"}),/无法确认备份/);
  const copy=await recoverSnapshot(vault,latest);
  assert.equal(copy.path,"计划 - 恢复副本.mgcanvas");
  assert.equal(read(copy),"four");
  assert.equal(paths.has(file.path),false);
});

test("Obsidian refuses to replace the original when the latest edit snapshot is truncated",async()=>{
  const {vault,file,open,read}=fixture(),store=open();
  await store.write(bytes("second"));
  const write=vault.adapter.writeBinary;
  vault.adapter.writeBinary=(path,data)=>write(path,path.includes("-edit-")?bytes("half"):data);
  await assert.rejects(store.write(bytes("third")),/备份完整/);
  assert.equal(read(file),"second");
  const latest=(await boardSnapshots(vault)).find(item=>item.edit)!;
  assert.equal(read(await recoverSnapshot(vault,latest)),"second");
});

test("Obsidian verifies a same-size peer replacement, partial success and the recovery copy itself", async () => {
  for(const actual of ["other","lo"]){
    const {vault,file,open,files,read}=fixture(),store=open();
    vault.modifyBinary=async()=>{files.set(file,bytes(actual));};
    const copy=await store.write(bytes("local"));
    assert.notEqual(copy,file);
    assert.equal(read(copy),"local");assert.equal(read(file),actual);
    const create=vault.createBinary;
    vault.createBinary=path=>create(path,bytes("partial"));
    await assert.rejects(store.copy(bytes("next"),"恢复副本"),/无法确认副本/);
    assert.equal(store.target,copy);
    assert.equal(await store.changed(),false);
  }
});

test("Obsidian failed writes and ambiguous events do not publish proposed bytes", async () => {
  for (const scenario of ["failure", "two changes", "rename", "replace"] as const) {
    const {vault, file, paths, open, files} = fixture();
    const store = open(), write = vault.modifyBinary;
    let transfer: ReturnType<typeof boardModified>, changed: Promise<boolean> | undefined;
    vault.modifyBinary = async (target, data) => {
      await write(target, data);
      transfer = boardModified(target);
      changed = store.changed();
      if (scenario === "failure") throw new Error("write failed");
      if (scenario === "two changes") {
        files.set(file, bytes("other"));
        assert.equal(boardModified(file), undefined);
      } else {
        paths.delete(file.path);
        if (scenario === "rename") {
          file.path = "图/新名.mgcanvas";
          paths.set(file.path, file);
        } else await vault.createBinary(file.path, bytes("other"));
      }
    };
    const result = store.write(bytes("local"));
    if (scenario === "failure") await assert.rejects(result, /write failed/);
    else assert.equal((await result) === file, scenario === "rename");
    assert.equal(transfer?.(), undefined, scenario);
    assert.equal(await changed, scenario === "failure", scenario);
  }
});

test("Obsidian detects same-length external changes and never overwrites a replaced file", async () => {
  const {paths, vault, file, open, read} = fixture();
  const first = open();
  await vault.modifyBinary(file, bytes("other"));
  assert.equal(await first.changed(), true);
  const fork = await first.write(bytes("local"));
  assert.equal(read(file), "other");
  assert.equal(read(fork), "local");
  const second = open();
  paths.delete(file.path);
  const replacement = await vault.createBinary(file.path, bytes("other"));
  const copy = await second.write(bytes("kept"));
  assert.equal(copy.path, "图/计划 - 冲突副本 2.mgcanvas");
  assert.equal(read(replacement), "other");
  assert.equal(read(copy), "kept");
});

test("Obsidian rechecks file identity after an asynchronous read", async () => {
  const {paths, vault, file, open, read} = fixture();
  const store = open();
  const initialRead = vault.readBinary;
  vault.readBinary = async source => {
    const snapshot = await initialRead(source);
    paths.delete(file.path);
    await vault.createBinary(file.path, bytes("replacement"));
    return snapshot;
  };
  const copy = await store.write(bytes("local"));
  assert.equal(copy.path, "图/计划 - 冲突副本.mgcanvas");
  assert.equal(read(file), "first");
  assert.equal(read(paths.get(file.path) as TFile), "replacement");
  assert.equal(read(copy), "local");
});

test("Obsidian rename follows TFile, failed writes retain baseline, delete creates a sibling copy", async () => {
  const {paths, vault, file, open, read} = fixture();
  const store = open();
  paths.delete(file.path);
  file.path = "图/新名.mgcanvas";
  file.basename = "新名";
  paths.set(file.path, file);
  const write = vault.modifyBinary;
  vault.modifyBinary = async () => { throw new Error("disk full"); };
  await assert.rejects(store.write(bytes("unsaved")), /disk full/);
  assert.equal(await store.changed(), false);
  vault.modifyBinary = write;
  await assert.rejects(store.write(bytes("")), /为空/);
  assert.equal(await store.write(bytes("renamed")), file);
  assert.equal(read(file), "renamed");
  paths.delete(file.path);
  const recovered = await store.write(bytes("kept"));
  assert.equal(recovered.path, "图/新名 - 冲突副本.mgcanvas");
  assert.equal(read(recovered), "kept");
});

test("Obsidian autosave reuses its cache and a late acknowledgement cannot clear newer edits", async () => {
  const requests: boolean[] = [];
  let revision = 1;
  const snapshots = new BoardSnapshots(async flush => {
    requests.push(flush);
    return {revision, data: bytes("v" + revision)};
  });
  snapshots.change(1);
  const first = await snapshots.read(false);
  assert.equal(await snapshots.read(false), first);
  snapshots.change(++revision);
  snapshots.saved(first.revision);
  assert.equal(snapshots.dirty, true);
  snapshots.stop();
  const last = await snapshots.read(true);
  assert.deepEqual(requests, [false, true]);
  assert.equal(decode(last.data), "v2");
  snapshots.saved(last.revision);
  assert.equal(snapshots.dirty, false);
  assert.equal(snapshots.cached, undefined);
});

test("Obsidian offers the durable revision only for clean saves, never for exports or dirty closes",async t=>{
  const {open}=fixture(),store=open();
  const offers:(number|undefined)[]=[];
  const snapshots=new BoardSnapshots(async(_flush,saved)=>{
    offers.push(saved?.revision);
    return saved??{revision:1,data:bytes("second")};
  });
  t.after(()=>snapshots.stop());
  const original=await snapshots.read(true,store.savedBytes);
  assert.equal(original.data,store.savedBytes);
  snapshots.saved(original.revision);
  snapshots.change(1);
  const next=await snapshots.read(true,store.savedBytes);
  await store.write(next.data);
  snapshots.saved(next.revision);
  await snapshots.read(true);
  const clean=await snapshots.read(true,store.savedBytes);
  assert.equal(clean.data,next.data);
  assert.deepEqual(offers,[0,undefined,undefined,1]);
});

test("Obsidian close keeps the last complete archive if the pane detaches during a flush", async () => {
  const snapshots = new BoardSnapshots(async flush => {
    if (flush) throw new Error("closed");
    return {revision:1, data:bytes("latest")};
  });
  snapshots.change(1);
  snapshots.stop();
  await assert.rejects(snapshots.read(true), /closed/);
  assert.equal(snapshots.currentBackup,snapshots.cached);
  assert.equal(decode(snapshots.cached!.data), "latest");
  assert.equal(snapshots.dirty, true);
  snapshots.change(2);
  assert.equal(snapshots.currentBackup,undefined);
  assert.equal(decode(snapshots.cached!.data),"latest");
});

for(const pending of [false,true])test("Obsidian re-encodes "+(pending?"in-flight":"completed")+" prefetch after a slow write",async()=>{
  let revision=1,baseline=0,finish!:()=>void;
  const snapshots=new BoardSnapshots(async()=>{
    const result={revision,data:bytes(revision+" after "+baseline)};
    if(revision===2&&!baseline&&pending)await new Promise<void>(resolve=>{finish=resolve;});
    return result;
  });
  snapshots.change(1);
  const first=await snapshots.read(false);
  snapshots.change(++revision);
  const speculative=snapshots.read(false);
  if(!pending)await speculative;
  snapshots.saved(first.revision);
  baseline=first.revision;
  if(!pending)assert.equal(decode(snapshots.cached!.data),"2 after 0");
  assert.equal(snapshots.currentBackup,undefined);
  const committed=snapshots.read(false);
  if(pending)finish();
  assert.equal(decode((await speculative).data),"2 after 0");
  assert.equal(decode((await committed).data),"2 after 1");
  assert.equal(snapshots.currentBackup,await committed);
  snapshots.stop();
});
