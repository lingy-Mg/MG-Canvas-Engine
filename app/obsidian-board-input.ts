import {isProjectArchive,readRecoverableProjectInput} from "../platform/project-archive.ts";
import {isEncryptedProject} from "../platform/project-format.ts";
import {readProjectForOpen,type OpenProjectPackage} from "./project-transfer.ts";

// Each Obsidian view has its own worker realm. Keep small plain JSON boards
// independent of worker startup, while bounding synchronous validation work.
const inlineJsonBytes=64*1024;

export async function readObsidianBoard(bytes:Uint8Array,signal:AbortSignal):Promise<OpenProjectPackage>{
  signal.throwIfAborted();
  if(bytes.byteLength<=inlineJsonBytes&&!isProjectArchive(bytes)&&!isEncryptedProject(bytes)){
    const text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
    // Require an object, never a ZIP wire string. Also defer embedded ZIP
    // payloads (base64 PK\x03\x04). Compressed size cannot bound decoded work.
    if(/^[\uFEFF \t\r\n]*\{/.test(text)&&!text.includes("UEsDB")&&!text.includes("MG-CANVAS-ZIP/"))
      return readRecoverableProjectInput(text,signal);
  }
  return readProjectForOpen(bytes,signal,undefined,true);
}
