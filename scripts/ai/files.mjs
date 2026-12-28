import { createHash, randomUUID } from "node:crypto";
import { open, link, realpath, rename, unlink, lstat, readFile, mkdir, readdir, rmdir } from "node:fs/promises";
import { hostname } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { MAX_PROJECT_CHARS } from "../../platform/project.ts";
import { isEncryptedProject } from "../../platform/project-format.ts";
import {isProjectArchive,readProjectInput,readProjectStructure,readValidatedProjectInput,writeProjectArchive} from "../../platform/project-archive.ts";
import { reject } from "../../features/board-commands.ts";
import { previewFile } from "../release.mjs";

export const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
export const privateTemp = path => join(dirname(resolve(path)), "."+basename(path)+"."+randomUUID()+".tmp");
async function requireFinishedSave(path) {
  const ext=extname(path);
  if(ext.toLowerCase()!==".mgcanvas")return;
  try { await lstat(path.slice(0,-ext.length)+".mgcanvas-tail"); }
  catch(error) { if(error.code==="ENOENT")return;throw error; }
  reject("CONFLICT","An interrupted save is pending. Reopen the project in the desktop workbench to recover it.");
}
async function snapshot(path) {
  await requireFinishedSave(path);
  const handle=await open(path,"r");
  try {
    const before=await handle.stat({bigint:true});
    if (!before.isFile() || before.size>BigInt(MAX_PROJECT_CHARS*4)) reject("INVALID","Expected a supported project file");
    const bytes=await handle.readFile(), after=await handle.stat({bigint:true});
    await requireFinishedSave(path);
    if (before.mtimeNs!==after.mtimeNs || before.size!==after.size) reject("STALE","File changed while reading");
    if (isEncryptedProject(bytes)) reject("FORBIDDEN","Encrypted boards require the Windows workbench.");
    return {bytes,revision:"disk."+after.ino+"."+after.mtimeNs+"."+sha256(bytes)};
  } finally { await handle.close(); }
}
export async function openProject(path) {
  const file=await realpath(path), snap=await snapshot(file);
  return {...snap,path:file,archive:isProjectArchive(snap.bytes),project:await readProjectInput(snap.bytes)};
}
export async function openOutline(path) {
  const {bytes,revision}=await snapshot(await realpath(path));
  return {revision,project:await readProjectStructure(bytes)};
}
async function stage(path, bytes) {
  const handle=await open(path,"wx",0o600);
  try { await handle.writeFile(bytes); await handle.sync(); }
  finally { await handle.close(); }
}
export async function newOutput(path, bytes) {
  const tmp=privateTemp(path);
  try {
    await stage(tmp,bytes);
    await link(tmp,path); // Atomic no-clobber publication on the destination volume.
  } finally { await unlink(tmp).catch(()=>{}); }
  return {path:resolve(path),bytes:Buffer.byteLength(bytes),sha256:sha256(bytes)};
}

const lockFormat="mgcanvas-cli-lock/1";
const ownerName=token=>"owner-"+token+".json";
const stageName=token=>"stage-"+token+".tmp";
const tokenPattern="[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const ownerPattern=new RegExp("^owner-("+tokenPattern+")\\.json$");

function ownerExited(pid){
  if(!Number.isSafeInteger(pid)||pid<=0||pid>0x7fffffff)return false;
  try{process.kill(pid,0);return false;}
  catch(error){return error.code==="ESRCH";}
}

async function releaseLock(directory,token){
  // An old owner can unlink only its unique files. rmdir never removes a new owner's files.
  const tmp=join(directory,stageName(token));
  try{await unlink(tmp);}catch(error){if(error.code!=="ENOENT")throw error;}
  await unlink(join(directory,ownerName(token)));
  await rmdir(directory);
}

async function reapLock(directory,file){
  try{
    if(!(await lstat(directory)).isDirectory())return false;
    const names=await readdir(directory);
    const owner=names.map(name=>name.match(ownerPattern)).find(Boolean);
    if(!owner||names.some(name=>name!==owner[0]&&name!==stageName(owner[1])))return false;
    const path=join(directory,owner[0]),info=await lstat(path);
    if(!info.isFile()||info.size>4096)return false;
    const data=JSON.parse(await readFile(path,"utf8"));
    if(data.format!==lockFormat||data.host!==hostname()||data.file!==file||
      data.token!==owner[1]||!ownerExited(data.pid))return false;
    if(names.length===2&&!(await lstat(join(directory,stageName(owner[1])))).isFile())return false;
    await releaseLock(directory,owner[1]);
    return true;
  }catch{return false;}
}

async function lockExists(directory){
  try{await lstat(directory);return true;}
  catch(error){if(error.code==="ENOENT")return false;throw error;}
}

async function acquireLock(file){
  const directory=file+".mgcanvas.lock",token=randomUUID();
  const claim=directory+"-claim-"+token;
  await mkdir(claim,{mode:0o700});
  let published=false;
  try{
    await stage(join(claim,ownerName(token)),JSON.stringify({format:lockFormat,host:hostname(),file,token,pid:process.pid}));
    for(let attempt=0;attempt<2;attempt++){
      if(await lockExists(directory)){
        if(attempt===0&&await reapLock(directory,file))continue;
        break;
      }
      try{await rename(claim,directory);published=true;return {directory,token};}
      catch(error){
        if(attempt===0&&await lockExists(directory)&&await reapLock(directory,file))continue;
        if(!await lockExists(directory))throw error;
        break;
      }
    }
    reject("BUSY","Project lock exists: "+directory);
  }finally{
    if(!published){
      await unlink(join(claim,ownerName(token))).catch(()=>{});
      await rmdir(claim).catch(()=>{});
    }
  }
}

// Share the native workbench's history location and version names. A backup
// must own its bytes: the workbench may later update a ZIP in place.
async function preserveOriginal(file,bytes) {
  const ext=extname(file);
  const folder=(ext.toLowerCase()===".mgcanvas"?file.slice(0,-ext.length):file)+".mgcanvas-history";
  try{await mkdir(folder,{mode:0o700});}
  catch(error){if(error.code!=="EEXIST")throw error;}
  if(!(await lstat(folder)).isDirectory())reject("CONFLICT","Project history path is occupied. Save a new copy.");
  const prior=(await readdir(folder)).filter(name=>/^backup-v1-\d{20}-[0-9a-f]{64}\.mgcanvas$/.test(name)).sort().reverse();
  const hash=sha256(bytes),last=prior.length?BigInt(prior[0].slice(10,30)):0n;
  const stamp=String(BigInt(Date.now())>last?BigInt(Date.now()):last+1n).padStart(20,"0");
  const target=join(folder,`backup-v1-${stamp}-${hash}.mgcanvas`);
  await newOutput(target,bytes);
  if(!(await readFile(target)).equals(bytes))reject("INVALID","Backup verification failed. Original unchanged.");
  if(process.platform!=="win32"){
    const dir=await open(folder,"r");
    try{await dir.sync();}finally{await dir.close();}
  }
  let kept=false;
  for(const name of prior){
    const old=join(folder,name),digest=name.slice(31,95);
    try{
      const info=await lstat(old);
      if(!info.isFile()||info.size>MAX_PROJECT_CHARS+1024*1024||sha256(await readFile(old))!==digest)continue;
      if(!kept&&digest!==hash){kept=true;continue;}
      const current=await lstat(old);
      if(current.ino===info.ino&&current.mtimeMs===info.mtimeMs)await unlink(old);
    }catch{/* A busy or changed history file is left in place. */}
  }
}

export async function saveProject(path, expected, encoded) {
  const project=await readValidatedProjectInput(encoded);
  const file=await realpath(path);
  const {directory,token}=await acquireLock(file);
  const tmp=join(directory,stageName(token));
  try {
    const first=await snapshot(file);
    if(first.revision!==expected)reject("STALE","Disk project changed. Inspect disk before saving.");
    let bytes=typeof encoded==="string"?Buffer.from(encoded):encoded;
    if(isProjectArchive(first.bytes)&&!isProjectArchive(bytes)){
      const captured=new Map(project.assets.map(item=>[item.meta.id,item.bytes]));
      bytes=Buffer.from(await (await writeProjectArchive(project.document,captured,project)).arrayBuffer());
    }
    if(first.bytes.equals(bytes))return first.revision;
    await stage(tmp,bytes);
    if(!(await readFile(tmp)).equals(bytes))reject("INVALID","Staged project differs from the requested bytes.");
    await preserveOriginal(file,first.bytes);
    if((await snapshot(file)).revision!==expected)reject("STALE","Disk project changed before publication");
    await rename(tmp,file);
    const saved=await snapshot(file);
    if(!saved.bytes.equals(bytes))reject("STALE","Disk project changed during publication. Check project history.");
    return saved.revision;
  } finally { await releaseLock(directory,token); }
}
export async function template() {
  const html=await readFile(new URL("../../dist/"+previewFile,import.meta.url),"utf8");
  if(!html.includes(inputMarker)||!html.includes('<script type="module" data-mgcanvas-editor>'))reject("INVALID","Build the current editor with npm run build");
  return html;
}
export const inputMarker="<!-- mgcanvas-input -->";
export async function preview(project) {
  const safe=project.replaceAll("<","\\u003c");
  return (await template()).replace(inputMarker,()=>'<script id="mgcanvas-project" type="application/json">'+safe+'</script>');
}
export async function writeDescriptor(path, data) { return newOutput(path,JSON.stringify(data)); }
export async function removeDescriptor(path, expected) {
  try { if((await lstat(path)).isFile() && (await readFile(path,"utf8"))===JSON.stringify(expected))await unlink(path); } catch{}
}
