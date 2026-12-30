import {Lexer,type Token} from "marked";
import {displayNoteLine} from "../../platform/obsidian/note-display.ts";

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

const quotePrefix=/^(?: {0,3}>[ \t]?)+/;
const excerptLimit=140;

// The same lexer used by note attachments handles nested parentheses,
// escapes and formatting inside Markdown link labels. Never copy a target.
function visibleInline(tokens:Token[]=[],bold=false):string {
  let result="";
  for(const token of tokens){
    if(token.type==="text"||token.type==="escape"){
      result+=token.text.replace(/\b(?:file|obsidian):\/\/\S+/gi," ").replace(/[*~\x60]/g,"");
    }else if(token.type==="strong"){
      const value=visibleInline(token.tokens,true).trim();
      if(value)result+=bold?value:"**"+value+"**";
    }else if(token.type==="em"||token.type==="del"||token.type==="link"&&!token.autolink){
      result+=visibleInline(token.tokens,bold);
    }else result+=" ";
  }
  return result;
}

function excerptBody(line:string) {
  const text=line.replace(/!?\[\[([^\[\]|]+)(?:\|([^\[\]]*))?\]\]/g,(raw,path:string,alias?:string)=>{
    if(raw.startsWith("!"))return " ";
    return alias??path.split("#",1)[0].split("/").pop()!.replace(/\.md$/i,"");
  }).replace(/(!?)\[([^\[\]]*)\]\[[^\[\]]*\]/g,(_,embed,label)=>embed?" ":label)
    .replace(/\^\S+$/,"").trim();
  if(!text||text.includes("[[")||text.includes("]]"))return "";
  const visible=visibleInline(Lexer.lexInline(text)).replace(/\s+/g," ").trim();
  // Malformed or split links are not safe to copy as ordinary prose.
  return visible.includes("](")?"":visible;
}

// Truncate only the body of a row. Reserve both sides of a bold span before
// copying its first character, so a clipped marker can never spill into a link.
function fitBody(text:string,room:number) {
  if(room<1)return "";
  let result="";
  for(const [raw,strong] of text.matchAll(/\*\*([^*]+)\*\*|[^*]+/g)){
    const chars=Array.from(raw);
    if(chars.length<=room){
      result+=raw;
      room-=chars.length;
      continue;
    }
    if(strong){
      if(room>4)result+="**"+Array.from(strong).slice(0,room-4).join("").trimEnd()+"**";
    }else result+=chars.slice(0,room).join("");
    break;
  }
  return result.trimEnd();
}

function* excerptRows(lines:string[]) {
  let yaml=lines[0].trim()==="---",fence="",hidden="",gap="",quotedFence=false;
  let destination:"inline"|"definition"|"title"|undefined;
  function prose(raw:string){
    let visible="",start=0;
    for(const match of raw.matchAll(/%%|<!--|-->|\x60+/g)){
      const token=match[0];
      if(hidden){
        if(token!==hidden)continue;
        hidden="";
        start=match.index+token.length;
      }else if(token!=="-->"){
        visible+=raw.slice(start,match.index)+" ";
        hidden=token==="<!--"?"-->":token;
      }
    }
    return hidden?visible:visible+raw.slice(start);
  }
  function parseRow(visible:string){
    const display=displayNoteLine(visible);
    const block=display.replace(quotePrefix,"");
    const quote=block===display?"":"> ";
    const content=block.trim();
    const marker=/^(?:#{1,6}|[-+*]|\d+[.)])\s+/.exec(content)?.[0]??"";
    const item=content.slice(marker.length);
    const callout=/^\[![\p{L}\p{N}_-]+\][+-]?(?:\s+|$)/u.exec(item)?.[0];
    const status=callout??/^\[[ xX]\](?:\s+|$)/.exec(item)?.[0]??"";
    let line=item.slice(status.length);
    const definition=/^\[[^\[\]]+\]:(.*)$/.exec(line);
    if(definition){
      destination=definition[1].trim()?"title":"definition";
      return;
    }
    if(/^(?:<|---|\|)/.test(line))return;
    const split=/(!?)\[([^\[\]]*)\]\([^)]*$/.exec(line);
    if(split){
      destination="inline";
      line=line.slice(0,split.index)+(split[1]?"":split[2]);
    }
    const body=excerptBody(line);
    if(!body&&!callout)return;
    const indent=marker?block.slice(0,block.length-block.trimStart().length):"";
    const prefix=(quote+indent+marker+status).trimEnd();
    return {gap,prefix:prefix+(prefix&&body?" ":""),body};
  }
  for(let i=yaml?1:0;i<lines.length;i++){
    const raw=lines[i];
    if(yaml){
      const line=raw.trim();
      if(line.startsWith("excalidraw-plugin:"))return;
      if(line==="---"||line==="...")yaml=false;
      continue;
    }
    if(fence){
      const end=(quotedFence?raw.replace(quotePrefix,""):raw).trim();
      if(end.startsWith(fence)&&/^(\x60+|~+)$/.test(end))fence="";
      continue;
    }
    const unquoted=raw.replace(quotePrefix,"");
    const opening=!hidden&&/^(?:(?:[-+*]|\d+[.)])\s+)?(?:\[[ xX]\]\s+)?(\x60{3,}|~{3,})/.exec(unquoted.trim());
    if(opening){fence=opening[1];quotedFence=unquoted!==raw;continue;}
    if(!unquoted.trim()&&!hidden){
      gap=unquoted===raw?"\n":"\n>";
      destination=undefined;
      continue;
    }
    const visible=prose(raw);
    // The target of [label](...) or [id]: may be on the next source
    // line, with an optional title following a reference definition.
    if(destination==="inline"){
      if(visible.includes(")"))destination=undefined;
      continue;
    }
    if(destination==="definition"){destination="title";continue;}
    if(destination==="title"){
      destination=undefined;
      if(/^["'(]/.test(visible.replace(quotePrefix,"").trim()))continue;
    }
    if(!visible||raw.trim().length>4096||/^(?:    |\t)/.test(unquoted))continue;
    const row=parseRow(visible);
    if(!row)continue;
    yield row;
    gap="";
  }
}

export function noteExcerpt(text:string):string|undefined {
  if(!text||text.length>excerptByteLimit||text.includes("\0"))return;
  const lines=text.replace(/^\uFEFF/,"").split(/\r\n?|\n/);
  let result="",remaining=excerptLimit;
  let clipped="…";
  for(const row of excerptRows(lines)){
    // Look one visible row ahead: exactly 140 code points are allowed if
    // nothing except filtered content follows.
    if(!remaining)return clipped;
    const start=(result?row.gap+"\n":"")+row.prefix;
    const value=start+row.body,length=Array.from(value).length;
    if(length<remaining){
      // A callout without a title must end at a line break.
      if(row.body)clipped=result+value+"…";
      else if(length+1<remaining)clipped=result+value+"\n…";
    }else{
      const body=fitBody(row.body,remaining-1-Array.from(start).length);
      if(body)clipped=result+start+body+"…";
      if(length>remaining)return clipped;
    }
    result+=value;
    remaining-=length;
  }
  return result||undefined;
}

export function exportPath(board:string,title:string,copy=0):string {
  const folder=board.slice(0,board.lastIndexOf("/")+1);
  let name=Array.from(title.replace(/\.md$/i,"").replace(/[\x00-\x1f<>:"/\\|?*#^\[\]]+/gu," ")
    .trim()).slice(0,80).join("").replace(/^[. ]+|[. ]+$/g,"")||"画板笔记";
  if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name))name="_"+name;
  return folder+name+(copy?" ("+copy+")":"")+".md";
}
