import type {BacklinkIndex} from "./backlinks-index.ts";
import {noteTarget} from "./notes-model.ts";

type Board = {path: string; extension: string; stat: {ctime: number; mtime: number; size: number}};
type Storage = {
  loadLocalStorage?(key: string): unknown;
  saveLocalStorage?(key: string, value: unknown): void;
};

// App local storage is vault-specific. Bump the version if link extraction
// changes. Cache only raw target paths, never titles, excerpts or file bytes.
const CACHE_KEY = "map-it-out:board-links";
const VERSION = 1;
const LIMIT = 512 * 1024; // UTF-16 code units
type Row = [path: string, stamp: string, links: string[]];

function stamp(file: Board) {
  const {ctime, mtime, size} = file.stat;
  return [ctime, mtime, size].every(Number.isFinite) ? [ctime, mtime, size].join("/") : "";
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
          links.every(link => typeof link === "string" && !link.includes("#") && noteTarget(link) === link))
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
  private readonly read: (file: F) => Promise<readonly string[]>;
  private readonly live: (file: F) => boolean;
  private readonly changed: () => void;
  private readonly stamps = new Map<F, string>();
  private readonly pending = new Set<F>();
  private readonly delayed = new Map<F, {deadline: number; timer: ReturnType<typeof setTimeout>}>();
  readonly failed = new Set<F>();
  private running = false;
  private disposed = false;
  private dirty = false;

  constructor(index: BacklinkIndex<F>, storage: Storage, read: (file: F) => Promise<readonly string[]>,
      live: (file: F) => boolean, changed: () => void) {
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
      if (row && row[1] === stamp(file)) {
        this.stamps.set(file, row[1]);
        this.index.set(file, row[2]);
        cached.delete(file.path);
      } else {
        this.cancel(file);
        this.pending.add(file);
      }
    }
    if (force || cached.size) this.dirty = true;
    return this.scan();
  }

  private cancel(file: F) {
    clearTimeout(this.delayed.get(file)?.timer);
    this.delayed.delete(file);
    this.pending.delete(file);
    if (this.stamps.delete(file)) this.dirty = true;
  }

  remove(file: F) {
    this.cancel(file);
    this.index.remove(file);
    this.failed.delete(file);
    this.changed();
  }

  update(file: F) {
    if (file.extension !== "mgcanvas" || this.disposed) return;
    // Coalesce bursts of 0.5 s / 1 s autosaves without starving a busy board.
    const deadline = this.delayed.get(file)?.deadline ?? Date.now() + 4000;
    this.cancel(file);
    const timer = setTimeout(() => {
      this.delayed.delete(file);
      this.pending.add(file);
      void this.scan();
    }, Math.min(1250, Math.max(0, deadline - Date.now())));
    this.delayed.set(file, {deadline, timer});
  }

  private async scan() {
    if (this.running || this.disposed) return;
    this.running = true;
    this.changed();
    for (const file of this.pending) {
      this.pending.delete(file);
      if (!this.live(file)) continue;
      const before = stamp(file);
      let links: readonly string[] | undefined;
      try { links = await this.read(file); }
      catch { /* Keep scanning other boards and report this one in the dialog. */ }
      if (this.disposed) return;
      if (!this.live(file) || this.pending.has(file) || this.delayed.has(file)) continue;
      if (before !== stamp(file)) {
        this.update(file);
        continue;
      }
      if (links) {
        this.index.set(file, links);
        this.stamps.set(file, before);
        this.dirty = true;
        this.failed.delete(file);
      } else {
        this.index.remove(file);
        this.failed.add(file);
      }
      this.changed();
    }
    this.running = false;
    this.changed();
  }

  flush() {
    if (!this.dirty || !this.storage.saveLocalStorage) return;
    this.dirty = false;
    const rows: Row[] = [];
    let room = LIMIT - 64;
    // If the vault outgrows the budget, prefer the most expensive files.
    for (const [file, signature] of [...this.stamps].sort(([a], [b]) => b.stat.size - a.stat.size)) {
      const paths = this.index.paths(file);
      if (!paths || paths.size * 4 > room || !signature || signature !== stamp(file) || !this.live(file)) continue;
      const row: Row = [file.path, signature, [...paths]];
      const cost = JSON.stringify(row).length + 1;
      if (cost > room) continue;
      rows.push(row);
      room -= cost;
    }
    try {
      this.storage.saveLocalStorage(CACHE_KEY, rows.length ? {version: VERSION, rows} : null);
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
