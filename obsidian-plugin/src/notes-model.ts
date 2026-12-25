// Only vault references may cross the frame boundary. In particular, a board
// cannot use a URI, an HTML fragment or a second Markdown link as a target.
export function noteTarget(value:string):string|undefined {
  if(typeof value!=="string"||value.length>2048)return;
  let target=value.trim();
  const wrapped=target.match(/^!?\[\[([^\[\]\r\n]+)\]\]$/u);
  if(wrapped)target=wrapped[1];
  target=target.split("|",1)[0].trim();
  const path=target.split("#",1)[0];
  if(!path||/[\x00-\x1f\x7f<>:\[\]\\]/u.test(target)||path.startsWith("/")||
      path.split("/").some(part=>!part||part==="."||part===".."))return;
  return target;
}

function dragTarget(value:string,vaultName:string):string|undefined {
  if(/^obsidian:\/\/open\?/i.test(value)){
    const {searchParams:params,hash}=new URL(value);
    const vault=params.get("vault"),file=params.get("file");
    if(vault&&vault!==vaultName)return;
    return file?noteTarget(file+hash):undefined;
  }
  if(/^!?\[\[/.test(value))return noteTarget(value);
  const markdown=value.match(/^!?\[[^\]]*\]\((.+)\)$/);
  if(markdown){
    try{return noteTarget(decodeURIComponent(markdown[1].replace(/^<(.+)>$/,"$1")));}
    catch{return;}
  }
  if(/\.[^./#\s]+(?:#.*)?$/.test(value))return noteTarget(value);
}

// A text selection can itself be a filename or a wiki link. Only an actual
// vault drag source or Obsidian's open URI warrants a vault lookup.
export function isVaultDrag(plain:string,uri:string):boolean {
  const rows=(uri.trim()||plain).split(/\r?\n/).map(row=>row.trim()).filter(row=>row&&!(uri&&row.startsWith("#")));
  return rows.length>0&&rows.every(row=>/^obsidian:\/\/open\?\S+$/i.test(row));
}

// Obsidian sends one open URI per selected file. The two representations
// usually contain identical paths with different line endings.
export function droppedTargets(plain:string,uri:string,vaultName:string):string[] {
  const values=(uri.trim()||plain).split(/\r?\n/);
  const targets=new Set<string>();
  for(const row of values){
    const value=row.trim();
    if(!value||value.startsWith("#"))continue;
    const link=dragTarget(value,vaultName);
    if(link)targets.add(link);
  }
  return [...targets];
}

// Only formats rendered in Obsidian may be opened by a card. Other files may
// still be copied into a board, but should never be launched via the OS.
const internalFormats=new Set("md base canvas mgcanvas avif bmp gif jpeg jpg png svg webp flac m4a mp3 ogg wav webm 3gp mkv mov mp4 ogv pdf".split(" "));
export const canOpenInVault=(extension:string)=>internalFormats.has(extension.toLowerCase());

export const excerptByteLimit=512*1024;

export function visibleCenter(rect:Pick<DOMRect,"left"|"top"|"right"|"bottom">,
    viewport:Pick<Window,"innerWidth"|"innerHeight">) {
  const left=Math.max(0,rect.left), right=Math.min(viewport.innerWidth,rect.right);
  const top=Math.max(0,rect.top), bottom=Math.min(viewport.innerHeight,rect.bottom);
  if(left>=right||top>=bottom)return;
  return {x:(left+right)/2-rect.left,y:(top+bottom)/2-rect.top};
}

export function noteExcerpt(text:string):string|undefined {
  if(!text||text.length>excerptByteLimit||text.includes("\0"))return;
  const lines=text.replace(/^\uFEFF/,"").split(/\r?\n/);
  let yaml=lines[0].trim()==="---", fence="", comment="", result="";
  for(let i=yaml?1:0;i<lines.length;i++){
    const line=lines[i].trim();
    if(yaml){
      if(line.startsWith("excalidraw-plugin:"))return;
      if(line==="---"||line==="...")yaml=false;
      continue;
    }
    if(comment){if(line.includes(comment))comment="";continue;}
    const marker=line.match(/^(`{3,}|~{3,})/);
    if(fence){
      if(marker?.[1]===line&&line.startsWith(fence))fence="";
      continue;
    }
    if(marker){fence=marker[1];continue;}
    if(line.startsWith("<!--")&&!line.includes("-->"))comment="-->";
    if(line.startsWith("%%")&&!line.slice(2).includes("%%"))comment="%%";
    if(!line||line.length>4096||/^(?:%%|<|\[.+?\]:|#{1,6} |---|\|)/.test(line)||/^(?:    |\t)/.test(lines[i]))continue;
    const cleaned=line.replace(/!\[\[[^\[\]]*\]\]|!\[[^\[\]]*\]\([^)]*\)/g," ")
      .replace(/\[\[([^\[\]|]+)(?:\|([^\[\]]+))?\]\]/g,(_,path,alias)=>alias||path)
      .replace(/\[([^\[\]]+)\]\([^)]*\)/g,"$1")
      .replace(/<[^>]+>|%%.*?%%|`[^`]*`/g," ")
      .replace(/^(?:>\s*|[-+*]\s+|\d+\.\s+|\[[ xX]\]\s*)+/,"")
      .replace(/[*~`]|\^\S+$/g,"").replace(/\s+/g," ").trim();
    if(cleaned)result+=(result?" ":"")+cleaned;
    if(result.length>=280)break;
  }
  return Array.from(result).slice(0,140).join("")||undefined;
}

export function exportPath(board:string,title:string,copy=0):string {
  const folder=board.slice(0,board.lastIndexOf("/")+1);
  let name=Array.from(title.replace(/\.md$/i,"").replace(/[\x00-\x1f<>:"/\\|?*#^\[\]]+/gu," ")
    .trim()).slice(0,80).join("").replace(/^[. ]+|[. ]+$/g,"")||"画板笔记";
  if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name))name="_"+name;
  return folder+name+(copy?" ("+copy+")":"")+".md";
}
