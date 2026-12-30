import {refinesBoardSearch} from "../../platform/obsidian/board-links.ts";
import {boardStamp} from "./storage.ts";

type FileRef={path:string;stat:{mtime:number;ctime:number;size:number}};

/** One dialog, one sequential reader. Remember only unchanged files proven
 * not to match. No file bytes, positive hits or excerpts are retained. */
export class BoardSearchScope<F extends FileRef> {
  private misses=new Map<F,string>();
  private query="";
  private reading?:F;

  begin(query:string) {
    if (!refinesBoardSearch(this.query,query)) this.misses.clear();
    this.reading=undefined;
    this.query=query;
  }

  invalidate(file:F) {
    this.misses.delete(file);
    if (this.reading===file) this.reading=undefined;
  }

  /** Undefined means the host can skip reading this file entirely. The
   * returned callback validates both the stamp and intervening vault events. */
  check(file:F) {
    const stamp=boardStamp(file),path=file.path;
    if (stamp && this.misses.get(file)===stamp) return;
    this.misses.delete(file);
    this.reading=file;
    return (miss:boolean)=>{
      if (this.reading!==file || file.path!==path || boardStamp(file)!==stamp) return false;
      this.reading=undefined;
      if (miss && stamp) this.misses.set(file,stamp);
      return true;
    };
  }
}
