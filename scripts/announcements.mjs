import {readFileSync,writeFileSync} from "node:fs";

const file=new URL("../app/announcements.json",import.meta.url);
const nonempty=value=>typeof value==="string"&&value.trim().length>0;
const validChanges=items=>Array.isArray(items)&&items.every(nonempty)&&new Set(items).size===items.length;

function versionNumber(version){
  if(typeof version!=="string"||!/^((0|[1-9]\d*)\.){2}(0|[1-9]\d*)$/.test(version)){
    throw new Error("公告版本号应为 X.Y.Z");
  }
  return version.split(".").reduce((value,part)=>{
    if(Number(part)>65535)throw new Error("公告版本号超出 Windows 版本范围");
    return value*65536+Number(part);
  },0);
}

export function validateAnnouncements({pending,history},releaseVersion){
  if(!validChanges(pending)||!Array.isArray(history)||!history.length)throw new Error("公告列表无效或存在重复条目");
  let previous=Infinity;
  for(const {version,title,changes} of history){
    const number=versionNumber(version);
    if(number>=previous)throw new Error("历史公告必须按版本从新到旧排列，且不重复");
    if(!nonempty(title)||!validChanges(changes)||!changes.length)throw new Error(version+" 公告缺少标题、正文或有重复内容");
    previous=number;
  }
  if(releaseVersion!==undefined&&(pending.length||history[0].version!==releaseVersion)){
    throw new Error("请先将待发布公告归档到 "+releaseVersion+"，步骤见 docs/Releasing.md");
  }
}

export function editAnnouncements(data,action,text,version){
  validateAnnouncements(data);
  if(!nonempty(text))throw new Error("请提供公告内容或版本标题");
  const {pending,history}=data;
  if(action==="add")return {...data,pending:[...new Set([...pending,text.trim()])]};
  if(action!=="archive")throw new Error("公告命令应为 add 或 archive");
  if(!pending.length)throw new Error("没有待发布公告");
  const next={...data,pending:[],history:[{version,title:text.trim(),changes:pending},...history]};
  validateAnnouncements(next,version);
  return next;
}

if(import.meta.main){
  const [action,text,...extra]=process.argv.slice(2);
  if(extra.length||!["add","archive"].includes(action))throw new Error('用法：node scripts/announcements.mjs add "改动说明" 或 archive "版本标题"');
  const cargo=readFileSync(new URL("../src-tauri/Cargo.toml",import.meta.url),"utf8");
  const version=cargo.match(/^\[package\]\s*([^\[]*)/m)?.[1].match(/^version\s*=\s*"([^"]+)"/m)?.[1];
  const next=editAnnouncements(JSON.parse(readFileSync(file,"utf8")),action,text,version);
  // Keep each archived version on one line so a new release leaves older entries untouched.
  const pending=JSON.stringify(next.pending,null,2).replaceAll("\n","\n  ");
  const history=next.history.map(entry=>JSON.stringify(entry)).join(",\n    ");
  writeFileSync(file,`{\n  "pending": ${pending},\n  "history": [\n    ${history}\n  ]\n}\n`);
}
