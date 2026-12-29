import type {App} from "obsidian";
import type {NoteMedia} from "../../platform/obsidian/protocol.ts";
import {MAX_CARD_MEDIA,MAX_CARD_TEXT} from "../../core/card.ts";
import {MAX_BOARD_ASSET_BYTES} from "../../features/image-assets.ts";
import {noteTargets} from "../../features/markdown-media.ts";

/** Only the host resolves vault paths. Preserve the normal link/excerpt
 * workflow for plain notes, heading links and block references. */
export async function readNoteMedia({vault,metadataCache}:Pick<App,"vault"|"metadataCache">,link:string):Promise<NoteMedia|undefined>{
  const note=vault.getFileByPath(link);
  if(!note||note.extension.toLowerCase()!=="md"||note.stat.size>4*MAX_CARD_TEXT)return;
  const source=await vault.cachedRead(note).catch(()=>"");
  if(source.length+link.length+10>MAX_CARD_TEXT)return;
  const paths=noteTargets(source);
  if(!paths.length)return;
  if(paths.length>MAX_CARD_MEDIA)throw new Error("笔记附件过多");
  const files:NoteMedia["files"]=[];
  let remaining=MAX_BOARD_ASSET_BYTES;
  for(const path of paths){
    const file=metadataCache.getFirstLinkpathDest(path,link);
    if(!file||file===note||file.extension.toLowerCase()==="md")continue;
    if(file.stat.size>remaining)throw new Error("本次附件合计超过 192 MiB");
    const data=await vault.readBinary(file);
    if(data.byteLength>remaining)throw new Error("本次附件合计超过 192 MiB");
    if(vault.getFileByPath(file.path)!==file)throw new Error("附件已移动或被替换");
    remaining-=data.byteLength;
    files.push({path,name:file.name,data});
  }
  if(vault.getFileByPath(link)!==note)throw new Error("笔记已移动或被替换");
  if(files.length)return {source,files};
}
