// Local-only. No board programs, external references or host credentials are opened.
import {realpath,stat} from "node:fs/promises";
import {basename,dirname,join,resolve} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {parseArgs} from "node:util";
import {readValidatedProjectInput} from "../platform/project-archive.ts";
import {isEncryptedProject} from "../platform/project-format.ts";
import {newBoardOutput,openProject} from "./ai/files.mjs";
import {preserve,sha256,verifiedVersion,versions} from "./ai/project-history.mjs";

async function check(bytes){
  const {document,assets,recoveredVersion}=await readValidatedProjectInput(bytes);
  if(recoveredVersion!==undefined)throw new Error("主清单已损坏，可在工作台中恢复内部副本。");
  return {id:document.id,objects:document.order.length,assets:assets.length};
}

export async function backUpBoard(file,to){
  const source=await realpath(file),root=await realpath(to);
  if(dirname(source)===root||!(await stat(root)).isDirectory())throw new Error("请选择另一处已有备份目录。");
  const {bytes}=await openProject(source);
  const info=await check(bytes);
  // Separate same-name boards, even when they are copies with identical internal IDs.
  const key=sha256(Buffer.from(source)).slice(0,16);
  const folder=join(root,basename(source).replace(/\.mgcanvas$/i,"")+"-"+key+".mgcanvas-history");
  // Independent backups are append-only. They never participate in local rotation.
  const entry=await preserve(folder,bytes);
  return {...info,folder,version:entry.name,sha256:entry.hash};
}

async function* candidates(folder,version){
  const list=await versions(folder);
  if(!list.length)throw new Error("没有可识别的备份。");
  if(version&&!list.some(item=>item.name===version))throw new Error("指定版本不存在。");
  for(const entry of list){
    if(version&&version!==entry.name)continue;
    let bytes;
    try{
      ({bytes}=await verifiedVersion(entry));
      if(isEncryptedProject(bytes))throw new Error("请在 Windows 工作台中打开加密备份。");
      const info=await check(bytes);
      yield {name:entry.name,ok:true,...info,bytes};
    }catch(error){
      yield {name:entry.name,ok:false,error:error.message,encrypted:!!bytes&&isEncryptedProject(bytes)};
    }
  }
}

export async function checkBackups(folder){
  const details=[];
  for await(const {bytes,...info} of candidates(folder))details.push(info);
  return details;
}

export async function restoreBackup(folder,out,version){
  if(!out.toLowerCase().endsWith(".mgcanvas"))throw new Error("恢复目标须使用 .mgcanvas 扩展名。");
  if(await realpath(dirname(resolve(out)))===await realpath(folder))throw new Error("请把副本放在备份目录之外。");
  const skipped=[];
  for await(const entry of candidates(folder,version)){
    if(entry.encrypted)throw new Error(entry.error);
    if(!entry.ok){skipped.push(entry);continue;}
    // A destination error must not silently switch to a different source version.
    const receipt=await newBoardOutput(out,entry.bytes);
    return {...receipt,version:entry.name,skipped};
  }
  throw new Error("没有能完整校验和重开的备份，原件未改动。"+skipped.map(v=>v.error).join(" "));
}

const usage="node scripts/board-backup.mjs save --file BOARD --to DIR [--watch] | check --from HISTORY | restore --from HISTORY --out NEW.mgcanvas [--version NAME]";
const report=data=>console.log(JSON.stringify(data));
async function main(){
  const [action,...args]=process.argv.slice(2);
  const fields={save:["file","to","watch"],check:["from"],restore:["from","out","version"]};
  if(!Object.hasOwn(fields,action))throw new Error(usage);
  const {values}=parseArgs({args,options:Object.fromEntries(fields[action].map(key=>[key,{type:key==="watch"?"boolean":"string"}]))});
  if(fields[action].some(key=>!["watch","version"].includes(key)&&!values[key]))throw new Error(usage);
  if(action==="check"){
    const details=await checkBackups(values.from);
    report(details);
    if(details.some(item=>!item.ok))process.exitCode=1;
  }else if(action==="restore"){
    report(await restoreBackup(values.from,values.out,values.version));
  }else{
    const root=await realpath(values.to),device=await stat(root,{bigint:true});
    let last;
    do{
      try{
        const current=await stat(root,{bigint:true});
        if(device.dev!==current.dev||device.ino!==current.ino)throw new Error("备份位置已更换，请重新确认目录。");
        const receipt=await backUpBoard(values.file,root);
        if(last?.version!==receipt.version)report({...receipt,verifiedAt:new Date().toISOString()});
        last=receipt;
      }catch(error){
        if(!values.watch)throw error;
        console.error(JSON.stringify({error:error.message,lastVerified:last?.version??null}));
      }
      if(values.watch)await delay(60_000);
    }while(values.watch);
  }
}
if(import.meta.main)main().catch(error=>{console.error(error.message);process.exitCode=1;});
