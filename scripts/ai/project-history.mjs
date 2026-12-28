import {createHash} from "node:crypto";
import {open,mkdir,readdir,lstat,unlink} from "node:fs/promises";
import {basename,dirname,join,extname} from "node:path";
import {MAX_PROJECT_ARCHIVE_BYTES,ENCRYPTED_OVERHEAD} from "../../platform/project-format.ts";

export const sha256=bytes=>createHash("sha256").update(bytes).digest("hex");
const limit=MAX_PROJECT_ARCHIVE_BYTES+ENCRYPTED_OVERHEAD;
const pattern=/^backup-v1-(\d{20})-([0-9a-f]{64})\.mgcanvas$/;
const stem=file=>extname(file).toLowerCase()===".mgcanvas"?file.slice(0,-9):file;
export const historyFolder=file=>stem(file)+".mgcanvas-history";
export function requireBoardTarget(file){
  if(extname(dirname(file)).toLowerCase()===".mgcanvas-history"&&pattern.test(basename(file)))
    throw new Error("历史副本不能直接覆盖，请另存到新位置。");
}

async function exists(path){
  try{await lstat(path);return true;}
  catch(error){if(error.code==="ENOENT")return false;throw error;}
}
export async function requireCleanTarget(file){
  if(await exists(stem(file)+".mgcanvas-tail")||await exists(stem(file)+".mgcanvas-recovery"))
    throw new Error("工程有待处理的恢复记录，请先在工作台恢复或另存新文件。");
}
export async function syncDirectory(path){
  if(process.platform==="win32")return;
  const dir=await open(path,"r");
  try{await dir.sync();}finally{await dir.close();}
}
export async function versions(folder){
  if(!(await lstat(folder)).isDirectory())throw new Error("备份目录无效，请另选位置。");
  const list=[];
  for(const name of await readdir(folder)){
    const match=name.match(pattern);
    if(match)list.push({name,path:join(folder,name),time:BigInt(match[1]),hash:match[2]});
  }
  return list.sort((a,b)=>a.name<b.name?1:a.name===b.name?0:-1);
}

// Never follow links or trust a name alone. Use the same checked handle for
// size, contents and identity, and recheck the directory entry before pruning.
export async function verifiedVersion(entry){
  const info=await lstat(entry.path,{bigint:true});
  if(!info.isFile()||info.size>limit)throw new Error("备份类型或大小无效。");
  const handle=await open(entry.path,"r");
  try{
    const stat=await handle.stat({bigint:true});
    if(stat.ino!==info.ino||stat.dev!==info.dev||stat.size!==info.size)throw new Error("备份已改变。");
    const bytes=await handle.readFile();
    if(sha256(bytes)!==entry.hash)throw new Error("备份校验失败。");
    return {bytes,stat};
  }finally{await handle.close();}
}

/** Create an independent, exclusive copy. Even filesystems without hard links
 * support this. An interrupted write will never pass the digest check. */
export async function preserve(folder,bytes,previous=false){
  if(!bytes.length||bytes.length>limit)throw new Error("备份内容大小无效。");
  try{await mkdir(folder,{mode:0o700});}
  catch(error){if(error.code!=="EEXIST")throw error;}
  const list=await versions(folder),last=list[0],hash=sha256(bytes);
  // A failed publish may have prepared both versions. Do not add the
  // same pair again on each retry, even if there is still no free space.
  for(const item of list.slice(0,previous?2:1)){
    if(item.hash!==hash)continue;
    const checked=await verifiedVersion(item).catch(()=>undefined);
    if(checked?.bytes.equals(bytes))return item;
  }
  const now=BigInt(Date.now()),time=last&&last.time>=now?last.time+1n:now;
  if(String(time).length>20)throw new Error("备份时间无效。");
  const name=`backup-v1-${String(time).padStart(20,"0")}-${hash}.mgcanvas`;
  const entry={name,time,hash,path:join(folder,name)};
  const copy=await open(entry.path,"wx",0o600);
  try{await copy.writeFile(bytes);await copy.sync();}finally{await copy.close();}
  if(!(await verifiedVersion(entry)).bytes.equals(bytes))throw new Error("备份回读失败。");
  await syncDirectory(folder);
  return entry;
}

// Newest first. Retain three distinct recent revisions plus the first
// snapshot in each of the two latest UTC hours and the latest UTC day.
export function retained(entries){
  const keep=new Set(),seen=new Set(),hours=new Map(),days=new Map();
  for(const entry of entries){
    if(seen.size<3&&!seen.has(entry.hash)){seen.add(entry.hash);keep.add(entry);}
    const hour=entry.time/3600000n,day=hour/24n;
    if(hours.size<2||hours.has(hour))hours.set(hour,entry);
    if(!days.size||days.has(day))days.set(day,entry);
  }
  for(const entry of [...hours.values(),...days.values()])keep.add(entry);
  return keep;
}

// Match the native writer. A valid empty board can be saved repeatedly,
// including after a restart. Leave the last populated version accessible.
export async function rotate(folder,latest,emptyBoard,previous){
  const list=await versions(folder);
  if(list[0]?.name!==latest.name)return;
  const pins=new Set();
  for(const name of await readdir(folder)){
    const match=/^keep-v1-([0-9a-f]{64})\.ref$/.exec(name);
    if(!match)continue;
    const info=await lstat(join(folder,name));
    if(info.isFile()&&info.size===0)pins.add(match[1]);
  }
  if(emptyBoard&&previous&&!list.some(item=>pins.has(item.hash))){
    const pin=await open(join(folder,"keep-v1-"+previous.hash+".ref"),"wx",0o600);
    try{await pin.sync();}finally{await pin.close();}
    await syncDirectory(folder);
    pins.add(previous.hash);
  }
  if(emptyBoard===false){
    for(const hash of pins)await unlink(join(folder,"keep-v1-"+hash+".ref"));
    pins.clear();
  }
  if(list.length<=3)return;
  const verified=[];
  for(const item of list){
    try{item.stat=(await verifiedVersion(item)).stat;verified.push(item);}
    catch{/* Incomplete or user-modified files are not ours to remove. */}
  }
  if(verified[0]?.name!==latest.name)return;
  const keep=retained(verified);
  for(const item of verified){
    if(keep.has(item)||pins.delete(item.hash))continue;
    try{
      await requireCleanTarget(item.path);
      const live=await lstat(item.path,{bigint:true});
      if(live.isFile()&&["dev","ino","mtimeNs","size"].every(k=>live[k]===item.stat[k]))await unlink(item.path);
    }catch{/* A busy or changed history file is left in place. */}
  }
}
