import type {TFile, Vault} from "obsidian";
import {MAX_BOARD_ASSET_BYTES} from "../../features/image-assets.ts";
import type {BoardFrame} from "./frame.ts";
import type {NoteMedia} from "../../platform/obsidian/protocol.ts";
import {excerptByteLimit, noteExcerpt} from "./notes-model.ts";

export type DropItem = {file:TFile; subpath:string};
type ReadSection = (file:TFile,subpath:string,source:string)=>string|undefined;
type Point = {x:number; y:number};
type Source = Pick<Vault,"getFileByPath"|"cachedRead"|"readBinary">;

/** Both drag and command insertion resolve the destination again after I/O.
 * A detached frame cannot receive a late result, even if its file has reopened. */
export async function insertVaultFiles(vault:Source, frame:Pick<BoardFrame,"file"|"note">,
    items:DropItem[], destination:()=>Point|undefined, readMedia?:(path:string)=>Promise<NoteMedia|undefined>,
    section?:ReadSection) {
  let remaining=MAX_BOARD_ASSET_BYTES, placed=0;
  const failures:string[]=[];
  for(const {file,subpath} of items){
    try{
      if(!destination())return;
      const path=file.path;
      if(vault.getFileByPath(path)!==file)throw new Error("文件已移除或被替换");
      let data:ArrayBuffer|undefined, excerpt:string|undefined, media:NoteMedia|undefined;
      if(file.extension.toLowerCase()==="md"){
        if(readMedia&&!subpath)media=await readMedia(path);
        if(media){
          const size=media.files.reduce((sum,file)=>sum+file.data.byteLength,0);
          if(size>remaining)throw new Error("本次附件合计超过 192 MiB");
          remaining-=size;
        }else if(file.stat.size<=excerptByteLimit){
          // An unavailable excerpt should not prevent inserting a valid link.
          const source=await vault.cachedRead(file).catch(()=>"");
          excerpt=subpath&&section?section(file,subpath,source):noteExcerpt(source);
        }
      }else{
        if(file.stat.size>remaining)throw new Error("本次附件合计超过 192 MiB");
        data=await vault.readBinary(file);
        if(data.byteLength>remaining)throw new Error("本次附件合计超过 192 MiB");
        remaining-=data.byteLength;
      }
      const at=destination();
      if(!at)return;
      if(vault.getFileByPath(path)!==file)throw new Error("文件已移动或被替换");
      const left=at.x+placed%4*46, top=at.y+placed%4*34+Math.floor(placed/4)*148;
      if(data)frame.file(path,data,left,top);
      else if(media)frame.note(path,left,top,undefined,media);
      else frame.note(path+subpath,left,top,excerpt);
      placed++;
    }catch(error){
      failures.push(file.name+" · "+(error instanceof Error?error.message:String(error)));
    }
  }
  if(failures.length)return failures.length+" 个文件未能插入\n"+failures.slice(0,3).join("\n");
}
