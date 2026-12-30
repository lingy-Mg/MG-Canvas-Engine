import type {ReleaseNotes} from "./desktop-bridge.ts";
import type {UpdatePlatform} from "./desktop-software-update.ts";

export const noteKinds=["new","improved","fixed","security"] as const;
export type NoteKind=typeof noteKinds[number];

// New announcements can use an explicit label. Older ones are plain Chinese
// sentences. Look at the leading change only, never infer a security claim
// from a mention of a password, installer or verification in the body.
function kindOf(text:string):NoteKind{
  const lead=text.split(/[。！？；]/u,1)[0];
  if(/^(?:【安全】|安全(?:更新|修复|加固)|修复安全漏洞)/.test(lead))return "security";
  if(/^(?:【修复】|修复|解决|纠正)/.test(lead))return "fixed";
  if(/^(?:【优化】|优化|改进|提升|调整)/.test(lead))return "improved";
  if(/^(?:【新增】|新增|新功能)/.test(lead))return "new";
  if(/修复|解决了|不再出现/.test(lead))return "fixed";
  if(/新增|增加了|现可|现在可以|支持|可在|可点/.test(lead))return "new";
  return "improved";
}

function brief(text:string){
  const first=text.match(/^.+?[。！？](?=.)/u)?.[0]??text;
  const chars=Array.from(first);
  if(chars.length<=48)return first;
  const excerpt=chars.slice(0,46).join("");
  const boundary=Math.max(excerpt.lastIndexOf("，"),excerpt.lastIndexOf("；"),excerpt.lastIndexOf(" "));
  return (boundary>24?excerpt.slice(0,boundary):excerpt)+"…";
}

export function installedNotes(history:readonly ReleaseNotes[],current:string){
  return history.find(entry=>entry.version===current);
}

// Show one example from each category first. Keep all the original changes
// available, including other platforms and the rest of a longer sentence.
export function groupNotes(changes:readonly string[],platform:UpdatePlatform="windows"){
  const local={windows:/Windows/i,mac:/macOS|Mac\b/i,android:/Android|安卓/i}[platform];
  const items=changes.map(raw=>{
    const text=raw.replace(/^【(?:新增|优化|修复|安全)】\s*/u,"")||raw;
    const specific=/^(?:Windows|macOS|Mac\b|Android|安卓|Obsidian|源码仓库)/i.test(text);
    return {kind:kindOf(raw),text,other:specific&&!local.test(text)};
  });
  const groups=noteKinds.map(kind=>({kind,items:items.filter(item=>item.kind===kind)}))
    .filter(group=>group.items.length);
  const relevant=items.filter(item=>!item.other);
  const pool=relevant.length>=3?relevant:[...relevant,...items.filter(item=>item.other)];
  const picks=new Set(noteKinds.map(kind=>pool.find(item=>item.kind===kind)).filter(Boolean));
  for(const item of pool){
    if(picks.size>=3)break;
    picks.add(item);
  }
  const shorten=items.length>4||items.reduce((size,item)=>size+item.text.length,0)>200;
  let more=false;
  const sections=groups.map(({kind,items})=>{
    const all=items.map(item=>item.text);
    const highlights=shorten?items.filter(item=>picks.has(item)).map(item=>brief(item.text)):all;
    if(highlights.length!==all.length||highlights.some((text,i)=>text!==all[i]))more=true;
    return {kind,all,highlights};
  });
  return {sections,more};
}
