import {mkdirSync,readFileSync,writeFileSync} from "node:fs";

const file=new URL("../app/announcements.json",import.meta.url);
const nonempty=value=>typeof value==="string"&&value.trim().length>0;
const validChanges=items=>Array.isArray(items)&&items.every(nonempty)&&new Set(items).size===items.length;

// The updater verifies these exact UTF-8 bytes before parsing or displaying them.
function signedBody({version,title,changes}){
  const line=(s,limit)=>s===s.trim()&&Array.from(s).length<=limit&&
    !/[\p{Cc}\p{Cs}\p{Bidi_Control}\u2028\u2029]/u.test(s);
  if(!line(title,160)||changes.length>100||!changes.every(s=>line(s,1024))){
    throw new Error("更新日志需要单行纯文本，标题最多 160 字，正文最多 100 条，每条最多 1024 字");
  }
  const body=JSON.stringify({version,title,changes});
  if(Buffer.byteLength(body)>48*1024)throw new Error("更新日志超过 48 KiB");
  return body;
}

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
  if(releaseVersion!==undefined)return signedBody(history[0]);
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
  if(extra.length||!["add","archive","release-notes"].includes(action))throw new Error('用法：node scripts/announcements.mjs add "改动说明"、archive "版本标题" 或 release-notes X.Y.Z');
  const cargo=readFileSync(new URL("../src-tauri/Cargo.toml",import.meta.url),"utf8");
  const version=cargo.match(/^\[package\]\s*([^\[]*)/m)?.[1].match(/^version\s*=\s*"([^"]+)"/m)?.[1];
  const contents=readFileSync(file,"utf8");
  let data;
  try { data=JSON.parse(contents); }
  catch { throw new Error("app/announcements.json 不是有效 JSON"); }
  if(action==="release-notes"){
    if(!version||version!==text)throw new Error("更新日志版本与 Cargo 不一致");
    const body=validateAnnouncements(data,version);
    const dir=new URL("../dist/github-release/",import.meta.url);
    mkdirSync(dir,{recursive:true});
    writeFileSync(new URL("Map-It-Out-"+version+"-notes.json",dir),body,"utf8");
    process.exit(0);
  }
  const next=editAnnouncements(data,action,text,version);
  // Keep each archived version on one line so a new release leaves older entries untouched.
  const pending=JSON.stringify(next.pending,null,2).replaceAll("\n","\n  ");
  const history=next.history.map(entry=>JSON.stringify(entry)).join(",\n    ");
  writeFileSync(file,`{\n  "pending": ${pending},\n  "history": [\n    ${history}\n  ]\n}\n`);
}
