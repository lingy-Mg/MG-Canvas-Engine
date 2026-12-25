import {isId} from "./id.ts";

export type WebFile=Readonly<{path:string;assetId:string}>;
export type WebSource=Readonly<{kind:"url"|"empty"}>|Readonly<{kind:"html";path?:string}>|
  Readonly<{kind:"project";entry:string;files:readonly WebFile[]}>;
export const maxWebFiles=4096;
export const htmlPath=(name:string)=>/\.html?$/i.test(name);
export function webPath(path:unknown):path is string{
  return typeof path==="string"&&path.length<=1024&&path.isWellFormed()&&!/[\\:\u0000-\u001f\u007f]/.test(path)&&
    path.split("/").every(part=>part&&part!=="."&&part!=="..");
}
export function validWebSource(value:unknown,primary:unknown,file:(id:string)=>boolean):value is WebSource{
  if(!value||typeof value!=="object"||Array.isArray(value))return false;
  const source=value as WebSource;
  if(source.kind==="html"&&"path" in source)return Object.keys(source).length===2&&webPath(source.path)&&!source.path.includes("/")&&htmlPath(source.path);
  if(source.kind!=="project")return Object.keys(source).length===1&&["url","html","empty"].includes(source.kind);
  if(Object.keys(source).length!==3||!Array.isArray(source.files)||source.files.length>maxWebFiles||
      typeof source.entry!=="string"||source.entry&&!htmlPath(source.entry))return false;
  const paths=new Map<string,string>();
  for(const row of source.files){
    if(!row||typeof row!=="object"||Object.keys(row).length!==2||!webPath(row.path)||paths.has(row.path)||
      !isId(row.assetId)||!file(row.assetId))return false;
    paths.set(row.path,row.assetId);
  }
  return source.entry?paths.get(source.entry)===primary:!source.files.length||primary===source.files[0].assetId;
}

export function mapWebFiles(web:WebSource,assets:ReadonlyMap<string,string>):WebSource{
  return web.kind==="project"?{...web,files:web.files.map(({path,assetId})=>({path,assetId:assets.get(assetId)!}))}:web;
}
