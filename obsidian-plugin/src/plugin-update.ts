const releases = "https://github.com/lingy-Mg/MG-Canvas-Engine/releases";
const manifestUrl = releases + "/latest/download/obsidian-latest.json";
const invalid = {message:"插件更新信息不完整或格式有误，请稍后重试。"};
const offline = {message:"无法连接 GitHub，请检查网络后重试。"};
type Result = {message:string; release?:string};
type Request = (options:{url:string; throw:false}) => Promise<{status:number; text:string}>;

function version(value:unknown): value is string {
  return typeof value==="string" && value!=="0.0.0" && /^(?:(?:0|[1-9]\d*)\.){2}(?:0|[1-9]\d*)$/.test(value)
    && value.split(".").every(part=>Number.isSafeInteger(Number(part)));
}

function record(value:unknown): value is Record<string,unknown> {
  return !!value && typeof value==="object" && !Array.isArray(value);
}

function archive(value:unknown, url:string) {
  return record(value) && value.url===url && typeof value.sha256==="string" && /^[0-9a-f]{64}$/.test(value.sha256)
    && typeof value.size==="number" && Number.isSafeInteger(value.size) && value.size>0;
}

// The app tag locates the Release only. Never compare it to a plugin version
// or open a link supplied by the manifest.
export function pluginUpdateInfo(data:unknown, current:string, compatible:(minimum:string)=>boolean):Result {
  if (!record(data) || data.id!=="map-it-out" || !version(current) || !version(data.version)
    || !version(data.minAppVersion) || typeof data.tag!=="string" || !data.tag.startsWith("v")
    || !version(data.tag.slice(1)) || !record(data.packages)) return invalid;
  const base = releases + "/download/" + data.tag + "/map-it-out-" + data.version;
  if (!archive(data.packages.standard, base+".zip") || !archive(data.packages.community, base+"-community.zip")) return invalid;
  const installed = current.split(".").map(Number);
  const difference = data.version.split(".").map((part,i)=>Number(part)-installed[i]).find(n=>n!==0);
  if (!difference) return {message:"插件已是最新版本。"};
  if (difference<0) return {message:"当前插件版本高于 GitHub 正式版，无需更新。"};
  if (!compatible(data.minAppVersion)) return {message:"插件 "+data.version+" 需要 Obsidian "+data.minAppVersion+" 或更高版本，请先升级 Obsidian。"};
  return {
    message:"发现插件 "+data.version+"。下载对应的 ZIP，关闭 Obsidian 后覆盖插件文件，保留 data.json。",
    release:releases+"/tag/"+data.tag,
  };
}

export function createPluginUpdateCheck(request:Request, compatible:(minimum:string)=>boolean) {
  async function check(current:string):Promise<Result> {
    const response = await request({url:manifestUrl, throw:false});
    if (response.status===404) return {message:"GitHub 暂未提供插件更新清单，请稍后重试。"};
    if (response.status!==200) return offline;
    const text = response.text;
    if (text.length>16*1024) return invalid;
    try { return pluginUpdateInfo(JSON.parse(text),current,compatible); }
    catch { return invalid; }
  }
  let pending:Promise<Result>|undefined;
  return (current:string):Promise<Result> => pending ??= check(current).catch(()=>offline).finally(()=>{ pending=undefined; });
}
