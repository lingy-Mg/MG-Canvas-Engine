import {noteTarget} from "./notes-model.ts";
import {isId} from "../../core/id.ts";
import {vaultRelativeTarget, type BoardReference} from "../../platform/obsidian/board-links.ts";

type FileRef = {path: string; extension: string};
type Alias = [string, string];
export type IndexedLink = string | BoardReference;
type Targets = Map<string, Set<string>>;

/** Cache the original relative path. Moving the board or its parent must
 * re-evaluate that path against its new folder even with no content change. */
export function indexPath(raw:string, source:string) {
  const resolved=vaultRelativeTarget(raw,source);
  const target=resolved && noteTarget(resolved);
  if (!target) return;
  return (resolved===raw ? target : raw.split("|",1)[0].trim()).split("#",1)[0];
}

function unchanged(a:Targets,b:Targets) {
  if (a.size!==b.size) return false;
  for (const [path,ids] of b) {
    const previous=a.get(path);
    if (!previous || previous.size!==ids.size) return false;
    for (const id of ids) if (!previous.has(id)) return false;
  }
  return true;
}

/** Build only when a short link cannot be resolved normally. An alias shared
 * by several notes is ambiguous and must not select a note arbitrarily. */
export class NoteAliases<F extends FileRef> {
  private byName=new Map<string,Set<F>>();
  private byFile=new Map<F,Set<string>>();
  private built=false;
  private readonly all:()=>F[];
  private readonly aliases:(file:F)=>readonly string[]|null;
  constructor(all:()=>F[],aliases:(file:F)=>readonly string[]|null) {
    this.all=all;
    this.aliases=aliases;
  }
  remove(file:F) {
    for (const key of this.byFile.get(file)??[]) {
      const notes=this.byName.get(key);
      notes?.delete(file);
      if (!notes?.size) this.byName.delete(key);
    }
    this.byFile.delete(file);
  }
  update(file:F) {
    if (!this.built) return;
    this.remove(file);
    if (file.extension!=="md") return;
    const names=new Set<string>();
    for (const alias of this.aliases(file)??[]) {
      if (typeof alias!=="string" || !alias.trim()) continue;
      const key=alias.trim().normalize().toLowerCase();
      let notes=this.byName.get(key);
      if (!notes) this.byName.set(key,notes=new Set());
      names.add(key);
      notes.add(file);
    }
    if (names.size) this.byFile.set(file,names);
  }
  lookup(name:string) {
    if (name.includes("/") || name.endsWith(".md")) return;
    if (!this.built) {
      this.built=true;
      for (const file of this.all()) this.update(file);
    }
    const files=this.byName.get(name.normalize().toLowerCase());
    if (files?.size===1) return files.values().next().value;
  }
}

/** The host's link resolver always wins, including when a deleted name is reused.
 * Keep rename history only for links that still need it. */
export class BacklinkIndex<F extends FileRef> {
  private readonly links = new Map<F, Targets>();
  private readonly aliases = new Map<string, string>();
  private readonly native: (path: string, board: F) => F | null;
  private readonly fileAt: (path: string) => F | null;
  private readonly incoming = new Map<F, Map<F, Set<string>>>();
  private readonly frontmatter?:NoteAliases<F>;

  constructor(native: (path: string, board: F) => F | null, fileAt: (path: string) => F | null, aliases: readonly Alias[],
      frontmatter?:NoteAliases<F>) {
    this.native = native;
    this.fileAt = fileAt;
    this.frontmatter = frontmatter;
    for (const pair of aliases) {
      if (!Array.isArray(pair) || pair.length !== 2) continue;
      const [from, to] = pair;
      if (noteTarget(from) === from && noteTarget(to) === to &&
          typeof from === "string" && typeof to === "string" && from.endsWith(".md") && to.endsWith(".md"))
        this.aliases.set(from, to);
    }
  }

  set(board: F, links: readonly IndexedLink[]) {
    const paths:Targets = new Map();
    for (const link of links) {
      const path = indexPath(typeof link==="string" ? link : link.target, board.path);
      if (!path) continue;
      let ids=paths.get(path);
      if (!ids) paths.set(path, ids=new Set());
      if (typeof link!=="string" && isId(link.id)) ids.add(link.id);
    }
    const previous=this.links.get(board);
    if (previous && unchanged(previous,paths)) return false;
    this.links.set(board, paths);
    return true;
  }
  remove(board: F) { this.links.delete(board); }
  paths(board: F): ReadonlySet<string> | undefined {
    const paths=this.links.get(board);
    if (paths) return new Set(paths.keys());
  }
  references(board: F,room:number) {
    const targets=this.links.get(board);
    if (!targets) return;
    const refs: IndexedLink[]=[];
    for (const [target,ids] of targets) {
      room-=(target.length+3)*Math.max(1,ids.size);
      if (room<0) return;
      if (!ids.size) refs.push(target);
      for (const id of ids) {
        room-=id.length+18;
        if (room<0) return;
        refs.push({target,id});
      }
    }
    return refs;
  }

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
    const local=vaultRelativeTarget(path,board.path);
    if (!local) return;
    path=local;
    const file = this.native(path, board);
    if (file) return file;
    const old = this.priorPath(path, board);
    if (old) {
      const target = this.fileAt(this.aliases.get(old)!);
      if (target?.extension === "md") {
        used?.add(old);
        return target;
      }
    }
    const alias=this.frontmatter?.lookup(path);
    if (alias && this.fileAt(alias.path)===alias) return alias;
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
      for (const [path,ids] of paths) {
        const note = this.resolve(path, board, used);
        if (note?.extension !== "md") continue;
        let from = this.incoming.get(note);
        if (!from) this.incoming.set(note, from = new Map());
        let sources=from.get(board);
        if (!sources) from.set(board,sources=new Set());
        for (const id of ids) sources.add(id);
      }
    }
    if (prune) for (const old of this.aliases.keys()) if (!used.has(old)) this.aliases.delete(old);
    return [...this.aliases];
  }

  boards(note: F): F[] {
    return [...(this.incoming.get(note)?.keys() ?? [])].sort((a, b) => a.path.localeCompare(b.path));
  }
  sources(note:F) {
    return this.boards(note).map(board=>({board,ids:[...this.incoming.get(note)!.get(board)!]}));
  }
}
