import { randomUUID } from "node:crypto";
import {historyFolder,preserve,requireBoardTarget,requireCleanTarget,rotate,sha256,syncDirectory} from "./project-history.mjs";
import { open, link, realpath, rename, unlink, lstat, readFile, mkdir, readdir, rmdir } from "node:fs/promises";
import { hostname } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { MAX_PROJECT_CHARS } from "../../platform/project.ts";
import { isEncryptedProject } from "../../platform/project-format.ts";
import {isProjectArchive,readProjectInput,readProjectStructure,readValidatedProjectInput,writeProjectArchive} from "../../platform/project-archive.ts";
import { reject } from "../../features/board-commands.ts";
import { previewFile } from "../release.mjs";

export {sha256};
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
    if (isEncryptedProject(bytes)) reject("FORBIDDEN","Open encrypted boards in the Windows or macOS workbench.");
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

export async function newBoardOutput(path,encoded){
  requireBoardTarget(resolve(path));
  const bytes=Buffer.from(encoded);
  if((await readValidatedProjectInput(bytes)).recoveredVersion!==undefined)reject("INVALID","The primary board is damaged. Restore to a new project first.");
  if(await lockExists(path))throw Object.assign(new Error("Project already exists"),{code:"EEXIST",path});
  await requireCleanTarget(path);
  // No pruning on creation: this name may previously have belonged to another project.
  const backup=await preserve(historyFolder(path),bytes);
  await requireCleanTarget(path);
  const output=await newOutput(path,bytes);
  await syncDirectory(dirname(path));
  if(!(await readFile(path)).equals(bytes))reject("STALE","New project changed. Check project history.");
  return {...output,backup:backup.name};
}

export async function saveProject(path, expected, encoded) {
  let bytes=Buffer.from(encoded);
  const project=await readValidatedProjectInput(bytes);
  if(project.recoveredVersion!==undefined)reject("INVALID","Cannot save a damaged primary board.");
  const file=await realpath(path);
  requireBoardTarget(file);
  const {directory,token}=await acquireLock(file);
  const tmp=join(directory,stageName(token));
  try {
    const first=await snapshot(file);
    if(first.revision!==expected)reject("STALE","Disk project changed. Inspect disk before saving.");
    if(first.bytes.equals(bytes))return first.revision;
    if(isProjectArchive(first.bytes)){
      if((await readValidatedProjectInput(first.bytes)).recoveredVersion!==undefined)
        reject("CONFLICT","The original requires recovery. Open it in the workbench as a copy.");
      const captured=new Map(project.assets.map(item=>[item.meta.id,item.bytes]));
      bytes=Buffer.from(await (await writeProjectArchive(project.document,captured,project,undefined,first.bytes,Date.now())).arrayBuffer());
    }
    if(first.bytes.equals(bytes))return first.revision;
    await stage(tmp,bytes);
    if(!(await readFile(tmp)).equals(bytes))reject("INVALID","Staged project differs from the requested bytes.");
    await requireCleanTarget(file);
    const folder=historyFolder(file);
    const previous=await preserve(folder,first.bytes,true);
    const latest=await preserve(folder,bytes);
    if((await snapshot(file)).revision!==expected)reject("STALE","Disk project changed before publication");
    await requireCleanTarget(file);
    await rename(tmp,file);
    await syncDirectory(dirname(file));
    const saved=await snapshot(file);
    if(!saved.bytes.equals(bytes))reject("STALE","Disk project changed during publication. Check project history.");
    // A failed, stale or interrupted write must never retire a known-good version.
    await rotate(folder,latest,!project.document.order.length,previous).catch(()=>{});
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
