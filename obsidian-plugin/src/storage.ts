import type {TFile, Vault} from "obsidian";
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
  const left = new Uint8Array(a), right = new Uint8Array(b);
  for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return false;
  return true;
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
  private readonly vault: BoardVault;
  private baseline: ArrayBuffer;
  readonly original: TFile;
  target: TFile;

  constructor(vault: BoardVault, file: TFile, baseline: ArrayBuffer) {
    this.vault = vault;
    this.original = this.target = file;
    this.baseline = baseline;
  }

  private exists(file: TFile) {
    return file.extension === "mgcanvas" && this.vault.getAbstractFileByPath(file.path) === file;
  }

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
    const file = this.target;
    return ordered(file, async () => {
      if (!this.exists(file)) return this.copy(data, "冲突副本");
      const current = await readBoard(this.vault, file);
      if (!this.exists(file)) return this.copy(data, "冲突副本");
      if (!equal(current, data)) {
        if (!equal(current, this.baseline)) return this.copy(data, "冲突副本");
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
