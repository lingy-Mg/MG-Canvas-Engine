import {type BacklinkIndex, indexPath, type IndexedLink} from "./backlinks-index.ts";
import {isId} from "../../core/id.ts";
import {boardStamp} from "./storage.ts";

type Board = {path: string; extension: string; stat: {ctime: number; mtime: number; size: number}};
type Storage = {
  loadLocalStorage?(key: string): unknown;
  saveLocalStorage?(key: string, value: unknown): void;
};

// App local storage is vault-specific. Bump the version if link extraction
// changes. Cache only raw target paths and owning object IDs. A v1 cache must
// be rescanned to discover Markdown links and object-level locations.
const CACHE_KEY = "map-it-out:board-links";
const VERSION = 2;
const LIMIT = 512 * 1024; // UTF-16 code units
type Row = [path: string, stamp: string, links: IndexedLink[]];
type CachedRow = {row:Row; cost:number};
export type LinkReader<F> = (file: F, source?: ArrayBuffer) => Promise<readonly IndexedLink[]>;
type SavedCopy = () => ArrayBuffer | undefined;

function validLink(link:unknown, source:string) {
  if (typeof link==="string") return !!link && indexPath(link,source)===link;
  if (!link || typeof link!=="object" || !("id" in link) || !isId(link.id) || !("target" in link)) return false;
  return typeof link.target==="string" && !!link.target && indexPath(link.target,source)===link.target;
}

function load(storage: Storage) {
  const rows = new Map<string, Row>();
  try {
    const data = storage.loadLocalStorage?.(CACHE_KEY) as {version?: number; rows?: unknown};
    if (data?.version !== VERSION || !Array.isArray(data.rows) || JSON.stringify(data).length > LIMIT) return rows;
    for (const row of data.rows) {
      if (!Array.isArray(row) || row.length !== 3) continue;
      const [path, signature, links] = row;
      if (typeof path === "string" && typeof signature === "string" && signature && Array.isArray(links) &&
          links.every(link => validLink(link,path)))
        rows.set(path, [path, signature, links]);
    }
  } catch {
    // A missing API, quota error or invalid serialized value only costs a rescan.
    rows.clear();
  }
  return rows;
}

/** One reader per vault. Events always invalidate a file, even if the system
 * reports a timestamp and size identical to the previous save. */
export class BacklinkScanner<F extends Board> {
  private readonly index: BacklinkIndex<F>;
  private readonly storage: Storage;
  private readonly read: LinkReader<F>;
  private readonly live: (file: F) => boolean;
  private readonly changed: (resolve: boolean) => void;
  private readonly stamps = new Map<F, string>();
  private retained = new Map<F,CachedRow>();
  private written?:Row[];
  private readonly pending = new Map<F, SavedCopy | undefined>();
  private readonly delayed = new Map<F, {deadline: number; timer: ReturnType<typeof setTimeout>}>();
  readonly failed = new Set<F>();
  private running = false;
  private disposed = false;
  private dirty = false;

  constructor(index: BacklinkIndex<F>, storage: Storage, read: LinkReader<F>,
      live: (file: F) => boolean, changed: (resolve: boolean) => void) {
    this.index = index;
    this.storage = storage;
    this.read = read;
    this.live = live;
    this.changed = changed;
  }

  get busy() { return this.running || this.delayed.size > 0; }

  start(files: F[], force = false) {
    const cached = force ? new Map<string, Row>() : load(this.storage);
    for (const file of files) {
      if (file.extension !== "mgcanvas") continue;
      const row = cached.get(file.path);
      if (row && row[1] === boardStamp(file)) {
        this.retained.delete(file);
        this.stamps.set(file, row[1]);
        this.index.set(file, row[2]);
        cached.delete(file.path);
      } else {
        this.cancel(file);
        this.pending.set(file, undefined);
      }
    }
    if (force || cached.size) this.dirty = true;
    this.changed(true);
    return this.scan();
  }

  private cancel(file: F) {
    clearTimeout(this.delayed.get(file)?.timer);
    this.delayed.delete(file);
    this.pending.delete(file);
    this.retained.delete(file);
    if (this.stamps.delete(file)) this.dirty = true;
  }

  remove(file: F) {
    this.cancel(file);
    this.index.remove(file);
    this.failed.delete(file);
    this.changed(true);
  }

  update(file: F, savedCopy?: SavedCopy) {
    if (file.extension !== "mgcanvas" || this.disposed) return;
    // Coalesce bursts of 0.5 s / 1 s autosaves without starving a busy board.
    const deadline = this.delayed.get(file)?.deadline ?? Date.now() + 4000;
    this.cancel(file);
    const timer = setTimeout(() => {
      this.delayed.delete(file);
      this.pending.set(file, savedCopy);
      void this.scan();
    }, Math.min(1250, Math.max(0, deadline - Date.now())));
    this.delayed.set(file, {deadline, timer});
  }

  private async scan() {
    if (this.running || this.disposed) return;
    this.running = true;
    this.changed(false);
    for (const [file, savedCopy] of this.pending) {
      this.pending.delete(file);
      if (!this.live(file)) continue;
      const before = boardStamp(file);
      let links: readonly IndexedLink[] | undefined;
      try { links = await this.read(file, savedCopy?.()); }
      catch { /* Keep scanning other boards and report this one in the dialog. */ }
      if (this.disposed) return;
      if (!this.live(file) || this.pending.has(file) || this.delayed.has(file)) continue;
      if (before !== boardStamp(file)) {
        this.update(file);
        continue;
      }
      if (links) {
        const changed = this.index.set(file, links);
        this.stamps.set(file, before);
        this.dirty = true;
        this.failed.delete(file);
        // Moving a shape changes the file stamp, but needn't re-resolve all
        // wiki links in every other board in the vault.
        if (!changed) continue;
      } else {
        this.index.remove(file);
        this.failed.add(file);
      }
      this.changed(true);
    }
    this.running = false;
    this.changed(false);
  }

  flush() {
    if (!this.dirty || !this.storage.saveLocalStorage) return;
    this.dirty = false;
    const rows: Row[] = [];
    const retained=new Map<F,CachedRow>();
    let room = LIMIT - 64;
    // If the vault outgrows the budget, prefer the most expensive files.
    for (const [file, signature] of [...this.stamps].sort(([a], [b]) => b.stat.size - a.stat.size)) {
      if (room<file.path.length+signature.length+10) continue;
      if (!signature || signature !== boardStamp(file) || !this.live(file)) continue;
      let saved=this.retained.get(file);
      if (!saved || saved.row[0]!==file.path || saved.row[1]!==signature) {
        const links = this.index.references(file,room);
        if (!links) continue;
        const row: Row = [file.path, signature, links];
        saved={row,cost:JSON.stringify(row).length+1};
      }
      if (saved.cost>room) continue;
      retained.set(file,saved);
      rows.push(saved.row);
      room-=saved.cost;
    }
    // Reuse only rows within the storage budget. A save below the priority
    // cut-off can leave every persisted row untouched, avoiding a vault write.
    this.retained=retained;
    const previous=this.written;
    if (previous && previous.length===rows.length && rows.every((row,i)=>row===previous[i])) return;
    try {
      this.storage.saveLocalStorage(CACHE_KEY, rows.length ? {version: VERSION, rows} : null);
      this.written=rows;
    } catch {
      // Storage may be disabled or full. The live index is independent.
    }
  }

  dispose() {
    this.disposed = true;
    this.pending.clear();
    for (const {timer} of this.delayed.values()) clearTimeout(timer);
    this.delayed.clear();
    this.flush();
  }
}
