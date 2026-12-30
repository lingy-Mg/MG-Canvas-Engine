import type {DataAdapter, TFile, Vault} from "obsidian";
import {isEncryptedProject,MAX_PROJECT_ARCHIVE_BYTES} from "../../platform/project-format.ts";

function requirePlainBoard(data:ArrayBuffer) {
  if(isEncryptedProject(new Uint8Array(data)))throw new Error("请使用支持加密画板的 Windows 工作台打开。");
  return data;
}

export async function readBoard(vault:Pick<Vault,"readBinary">,file:TFile) {
  if(file.stat.size>MAX_PROJECT_ARCHIVE_BYTES)
    throw new Error("画板超过 "+MAX_PROJECT_ARCHIVE_BYTES/1024/1024+" MiB");
  return requirePlainBoard(await vault.readBinary(file));
}

type BoardVault = Pick<Vault, "readBinary" | "modifyBinary" | "createBinary" | "getAbstractFileByPath">;
type RecoveryVault = BoardVault & {
  adapter: Pick<DataAdapter,"exists"|"mkdir"|"list"|"stat"|"readBinary"|"writeBinary"|"remove">;
};

// Every pane has its own baseline, but the compare + write step is shared by all
// panes for one TFile. A rename preserves that identity, a replacement does not.
const writers = new WeakMap<TFile, Promise<void>>();
async function ordered<T>(file: TFile, action: () => Promise<T>): Promise<T> {
  const run = (writers.get(file) ?? Promise.resolve()).then(action);
  const tail = run.then(() => {}, () => {});
  writers.set(file, tail);
  try {
    return await run;
  } finally {
    if (writers.get(file) === tail) writers.delete(file);
  }
}

function equal(a: ArrayBuffer, b: ArrayBuffer) {
  if (a === b) return true;
  if (a.byteLength !== b.byteLength) return false;
  // Compare full words on the UI thread without allocating a second copy.
  // The final 0–3 bytes may contain part of a ZIP trailer.
  const words = Math.floor(a.byteLength / 4);
  const left = new Uint32Array(a,0,words), right = new Uint32Array(b,0,words);
  for (let i = 0; i < words; i++) if (left[i] !== right[i]) return false;
  if (words*4 !== a.byteLength) {
    const x=new Uint8Array(a,words*4), y=new Uint8Array(b,words*4);
    for (let i=0;i<x.length;i++) if (x[i]!==y[i]) return false;
  }
  return true;
}

// Keep binary predecessors outside the vault's indexed board list. Keys come
// from the actual vault path, never from a board's title, ID or attachments.
const recoveryRoot = ".mgcanvas-recovery";
const folderPattern = /^\.mgcanvas-recovery\/[a-f0-9]{32}$/;
const versionPattern = /^(\d{13})-[a-f0-9]{8}-(?:edit-([\p{L}\p{N} _.-]{1,30})-)?[a-f0-9]{64}\.mgcanvas$/u;
export type BoardSnapshot = Readonly<{path:string; name:string; time:number; edit:boolean}>;

// Folder identity remains the vault path hash. Store only a short filename
// hint on new edit snapshots, so a deleted board can be found without a live
// TFile, a healthy index or a plugin settings file.
function hint(path:string) {
  const stem=path.split("/").at(-1)!.replace(/\.mgcanvas$/i,"");
  return Array.from(stem.replace(/[^\p{L}\p{N} _.-]/gu,"_")).slice(0,30).join("") || "画板";
}

function snapshotParts(folder:string,path:string) {
  if (!folderPattern.test(folder) || !path.startsWith(folder+"/")) return;
  return versionPattern.exec(path.slice(folder.length+1));
}

export async function boardSnapshots({adapter}:RecoveryVault):Promise<BoardSnapshot[]> {
  if (!await adapter.exists(recoveryRoot)) return [];
  const snapshots:BoardSnapshot[]=[];
  for (const folder of (await adapter.list(recoveryRoot)).folders) {
    if (!folderPattern.test(folder)) continue;
    const listed=await adapter.list(folder).catch(()=>undefined);
    if (!listed) continue;
    const rows=listed.files.map(path=>({path,parts:snapshotParts(folder,path)}));
    const name=rows.find(row=>row.parts?.[2])?.parts?.[2] ?? "画板 "+folder.slice(-8);
    for (const {path,parts} of rows) if (parts) {
      snapshots.push({path,name,time:Number(parts[1]),edit:!!parts[2]});
    }
  }
  return snapshots.sort((a,b)=>b.time-a.time||Number(b.edit)-Number(a.edit));
}

export async function recoverSnapshot(vault:RecoveryVault,snapshot:BoardSnapshot) {
  const {path}=snapshot, folder=path.slice(0,path.lastIndexOf("/"));
  const bytes=snapshotParts(folder,path)&&await verifiedBackup(vault,path);
  if (!bytes) throw new Error("无法确认备份完整，请选择其他时间的快照。");
  return recoverToRoot(vault,snapshot.name,bytes);
}

export async function recoverToRoot(vault:BoardVault,name:string,bytes:ArrayBuffer) {
  requirePlainBoard(bytes);
  const copy=await createBoard(vault,"/",hint(name)+" - 恢复副本",()=>bytes);
  if (!equal(await readBoard(vault,copy),bytes)||vault.getAbstractFileByPath(copy.path)!==copy)
    throw new Error("无法确认副本完整，请检查保存位置。");
  return copy;
}

async function digest(data: ArrayBuffer) {
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2,"0")).join("");
}

async function predecessors({adapter}: RecoveryVault, path: string, create: boolean) {
  const key = await digest(new TextEncoder().encode(path).buffer);
  const folder = recoveryRoot + "/" + key.slice(0,32);
  for (const dir of [recoveryRoot, folder]) {
    if (await adapter.exists(dir)) continue;
    if (!create) return {folder, files: [], edits: []};
    try { await adapter.mkdir(dir); }
    catch (error) { if (!await adapter.exists(dir)) throw error; }
  }
  const entries = await adapter.list(folder);
  const files:string[]=[], edits:string[]=[];
  for(const file of entries.files) {
    const parts=snapshotParts(folder,file);
    if(parts)(parts[2]?edits:files).push(file);
  }
  return {folder,files:files.sort().reverse(),edits:edits.sort().reverse()};
}

async function verifiedBackup({adapter}: RecoveryVault, backup: string) {
  const stat = await adapter.stat(backup).catch(()=>undefined);
  if (!stat || stat.type!=="file" || !stat.size || stat.size>MAX_PROJECT_ARCHIVE_BYTES) return;
  const bytes = await adapter.readBinary(backup).catch(()=>undefined);
  if (bytes && bytes.byteLength===stat.size && backup.endsWith("-"+(await digest(bytes))+".mgcanvas")) return bytes;
}

async function preserve(vault: RecoveryVault, path: string, current: ArrayBuffer,
                        previous:Awaited<ReturnType<typeof predecessors>>, edit=false) {
  const {adapter} = vault;
  const {folder}=previous, files=edit?previous.edits:previous.files;
  const hash = await digest(current);
  // A failed modify can leave a complete backup. A retry should not evict
  // another useful version to make a second copy of the very same bytes.
  if (files[0]?.endsWith("-"+hash+".mgcanvas") && await verifiedBackup(vault,files[0])) return;
  const last = files.length ? Number.parseInt(files[0].slice(folder.length+1),10) : 0;
  const stamp = Math.max(Date.now(),last+1);
  const label = edit ? "edit-"+hint(path)+"-" : "";
  const backup = folder + "/" + stamp + "-" + crypto.randomUUID().slice(0,8) + "-" + label + hash + ".mgcanvas";
  if (await adapter.exists(backup)) throw new Error("备份文件已存在，请重试。");
  try {
    await adapter.writeBinary(backup,current);
    if (!equal(await adapter.readBinary(backup),current)) throw new Error("无法确认写入前的备份完整。");
  } catch (error) {
    await adapter.remove(backup).catch(()=>{});
    throw error;
  }
  // Retain the newest different, verified generation too. Do not remove
  // user-edited files, incomplete copies or files created by a concurrent save.
  if (!edit && files.length<2) return;
  let retained = edit; // One pending/last edit, plus two pre-write generations.
  for (const old of files) {
    if (!await verifiedBackup(vault,old)) continue;
    if (!retained && !old.endsWith("-"+hash+".mgcanvas")) { retained=true; continue; }
    await adapter.remove(old).catch(()=>{});
  }
}

export async function recoverBoard(vault: RecoveryVault, file: TFile) {
  return ordered(file,async()=>{
    const path=file.path;
    const {files}=await predecessors(vault,path,false);
    if (!files.length) throw new Error("此路径没有写入前的备份。");
    for (const backup of files) {
      const bytes = await verifiedBackup(vault,backup);
      if (!bytes) continue;
      if (file.path!==path) throw new Error("画板路径已更改，请重试。");
      // A fresh instance prevents the recovery action from redirecting a live
      // editor. Its copy path verifies the new sibling's exact bytes too.
      return new BoardStorage(vault,file,requirePlainBoard(bytes)).copy(bytes,"恢复副本");
    }
    throw new Error("无法确认备份完整，原文件未改动。");
  });
}

// Vault sends a modify notification from inside modifyBinary. Only that single
// notification can reuse the bytes just written. Never trust a timestamp alone,
// and never use this shortcut for the next write's conflict check.
type LocalWrite = {
  path: string;
  bytes: WeakRef<ArrayBuffer>;
  stamp?: string;
  confirmed: boolean;
};
const localWrites = new WeakMap<TFile, LocalWrite>();

export function boardStamp(file: Pick<TFile, "stat">) {
  const {ctime, mtime, size} = file.stat;
  return [ctime, mtime, size].every(Number.isFinite) ? [ctime, mtime, size].join("/") : "";
}

function confirmedBytes(file: TFile, write?: LocalWrite) {
  if (!write?.confirmed || !write.stamp || localWrites.get(file) !== write ||
      file.path !== write.path || boardStamp(file) !== write.stamp) return;
  const data = write.bytes.deref();
  if (data?.byteLength === file.stat.size && data.byteLength && data.byteLength <= MAX_PROJECT_ARCHIVE_BYTES) return data;
}

// Call once per vault event, before the per-pane comparison jobs run. The
// scanner takes a transferable copy only after its debounce window closes.
export function boardModified(file: TFile) {
  const write = localWrites.get(file);
  if (!write) return;
  if (write.confirmed || write.stamp !== undefined) {
    localWrites.delete(file);
    return;
  }
  write.stamp = boardStamp(file);
  return () => confirmedBytes(file, write)?.slice(0);
}

export async function createBoard(vault: BoardVault, folder: string, stem: string, bytes: (name: string) => ArrayBuffer) {
  const prefix = !folder || folder === "/" ? "" : folder + "/";
  for (let i = 1; i <= 10000; i++) {
    const name = i === 1 ? stem : stem + " " + i;
    const path = prefix + name + ".mgcanvas";
    if (vault.getAbstractFileByPath(path)) continue;
    try {
      return await vault.createBinary(path, bytes(name));
    } catch (error) {
      // Another pane may have won the name between the check and create.
      if (!vault.getAbstractFileByPath(path)) throw error;
    }
  }
  throw new Error("请清理同名文件后再试。");
}

export class BoardStorage {
  private readonly vault: RecoveryVault;
  private baseline: ArrayBuffer;
  readonly original: TFile;
  target: TFile;

  constructor(vault: RecoveryVault, file: TFile, baseline: ArrayBuffer) {
    this.vault = vault;
    this.original = this.target = file;
    this.baseline = baseline;
  }

  private exists(file: TFile) {
    return file.extension === "mgcanvas" && this.vault.getAbstractFileByPath(file.path) === file;
  }

  // Borrowed by the save queue for an unchanged flush. Never transfer this buffer.
  get savedBytes() { return this.baseline; }

  async changed() {
    const file = this.target;
    const current = localWrites.get(file);
    const echo = current?.confirmed ? undefined : current;
    return ordered(file, async () => {
      if (file !== this.target) return false;
      if (!this.exists(file)) return true;
      const data = confirmedBytes(file, echo) ?? await this.vault.readBinary(file);
      return !this.exists(file) || !equal(data, this.baseline);
    });
  }

  async copy(data: ArrayBuffer, reason: "冲突副本" | "恢复副本") {
    if (!data.byteLength) throw new Error("画板内容为空。");
    const dir = this.original.parent?.path;
    const folder = dir && this.vault.getAbstractFileByPath(dir) === this.original.parent ? dir : "/";
    const name = Array.from(this.original.basename).slice(0, 60).join("") + " - " + reason;
    const copy = await createBoard(this.vault, folder, name, () => data);
    if (!equal(await readBoard(this.vault, copy), data) || !this.exists(copy))
      throw new Error("无法确认副本完整，请检查保存位置。");
    this.target = copy;
    this.baseline = data;
    return this.target;
  }

  // The caller serializes snapshots in edit order. Vault has no binary CAS, so
  // compare the actual bytes (timestamps can collide) immediately before writing.
  async write(data: ArrayBuffer) {
    if (!data.byteLength) throw new Error("画板内容为空。");
    if (data.byteLength>MAX_PROJECT_ARCHIVE_BYTES) throw new Error("画板文件过大。");
    requirePlainBoard(data);
    const file = this.target;
    return ordered(file, async () => {
      if (!this.exists(file)) return this.copy(data, "冲突副本");
      const current = await readBoard(this.vault, file);
      if (!this.exists(file)) return this.copy(data, "冲突副本");
      if (!equal(current, data)) {
        if (!equal(current, this.baseline)) return this.copy(data, "冲突副本");
        const path = file.path;
        // The two generations live in disjoint sets in the same directory.
        // List it once. Never prune a new file that appeared during this save.
        const previous=await predecessors(this.vault,path,true);
        await preserve(this.vault, path, current, previous);
        // The provider can truncate before rejecting modify. Keep the proposed
        // bytes durably readable even if neither the pane nor the TFile survives.
        await preserve(this.vault, path, data, previous, true);
        // Taking the backup can be slow on a synced drive. Recheck the live
        // bytes and identity after all other I/O and immediately before modify.
        if (!this.exists(file) || file.path!==path) return this.copy(data, "冲突副本");
        const checked = await readBoard(this.vault,file);
        if (!this.exists(file) || file.path!==path || !equal(checked,current)) return this.copy(data, "冲突副本");
        const write: LocalWrite = {path: file.path, bytes: new WeakRef(data), confirmed: false};
        localWrites.set(file, write);
        try {
          await this.vault.modifyBinary(file, data);
          if (!this.exists(file)) return this.copy(data, "冲突副本");
          // A provider can acknowledge a partial write or deliver another
          // device's version before the promise settles. Do not publish the
          // proposed bytes to the index or advance the baseline in either case.
          const written = await readBoard(this.vault, file);
          if (!this.exists(file) || !equal(written, data)) return this.copy(data, "冲突副本");
          write.confirmed = true;
        } finally {
          if (!write.confirmed || !write.stamp) localWrites.delete(file);
        }
      }
      this.baseline = data;
      return file;
    });
  }
}
