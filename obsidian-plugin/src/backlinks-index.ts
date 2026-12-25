import {noteTarget} from "./notes-model.ts";

type FileRef = {path: string; extension: string};
type Alias = [string, string];

/** The host's link resolver always wins, including when a deleted name is reused.
 * Keep rename history only for links that still need it. */
export class BacklinkIndex<F extends FileRef> {
  private readonly links = new Map<F, Set<string>>();
  private readonly aliases = new Map<string, string>();
  private readonly native: (path: string, board: F) => F | null;
  private readonly fileAt: (path: string) => F | null;
  private readonly incoming = new Map<F, Set<F>>();

  constructor(native: (path: string, board: F) => F | null, fileAt: (path: string) => F | null, aliases: readonly Alias[]) {
    this.native = native;
    this.fileAt = fileAt;
    for (const pair of aliases) {
      if (!Array.isArray(pair) || pair.length !== 2) continue;
      const [from, to] = pair;
      if (noteTarget(from) === from && noteTarget(to) === to &&
          typeof from === "string" && typeof to === "string" && from.endsWith(".md") && to.endsWith(".md"))
        this.aliases.set(from, to);
    }
  }

  set(board: F, links: readonly string[]) {
    const paths = new Set<string>();
    for (const link of links) {
      const path = noteTarget(link)?.split("#", 1)[0];
      if (path) paths.add(path);
    }
    this.links.set(board, paths);
  }
  remove(board: F) { this.links.delete(board); }
  paths(board: F): ReadonlySet<string> | undefined { return this.links.get(board); }

  rename(from: string, to: string) {
    if (from === to || !from.endsWith(".md") || !to.endsWith(".md")) return;
    for (const [original, current] of this.aliases) {
      if (current === from) this.aliases.set(original, to);
    }
    this.aliases.set(from, to);
  }

  private priorPath(path: string, board: F) {
    const key = path.endsWith(".md") ? path : path + ".md";
    const local = board.path.slice(0, board.path.lastIndexOf("/") + 1) + key;
    if (this.aliases.has(local)) return local;
    if (this.aliases.has(key)) return key;
    // A handwritten short link can outlive a move. Don't guess between two
    // matching old paths when neither is in the original board's directory.
    let match: string | undefined;
    for (const old of this.aliases.keys()) {
      if (!old.endsWith("/" + key)) continue;
      if (match) return;
      match = old;
    }
    return match;
  }

  resolve(path: string, board: F, used?: Set<string>): F | undefined {
    const file = this.native(path, board);
    if (file) return file;
    const old = this.priorPath(path, board);
    if (!old) return;
    const target = this.fileAt(this.aliases.get(old)!);
    if (target?.extension !== "md") return;
    used?.add(old);
    return target;
  }

  /** Re-resolve without opening any board again. During a scan, keep aliases
   * that may still be needed by a board further down the queue. */
  rebuild(prune = true): Alias[] {
    this.incoming.clear();
    const used = new Set<string>();
    for (const [board, paths] of this.links) {
      if (board.extension !== "mgcanvas" || this.fileAt(board.path) !== board) {
        this.links.delete(board);
        continue;
      }
      for (const path of paths) {
        const note = this.resolve(path, board, used);
        if (note?.extension !== "md") continue;
        let from = this.incoming.get(note);
        if (!from) this.incoming.set(note, from = new Set());
        from.add(board);
      }
    }
    if (prune) for (const old of this.aliases.keys()) if (!used.has(old)) this.aliases.delete(old);
    return [...this.aliases];
  }

  boards(note: F): F[] {
    return [...(this.incoming.get(note) ?? [])].sort((a, b) => a.path.localeCompare(b.path));
  }
}
