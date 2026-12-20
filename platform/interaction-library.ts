import {isTemplate} from "../features/interaction-templates.ts";
import type {Template} from "../features/interaction-templates.ts";
const key="mgcanvas.interaction.templates.v1";
export function library(store:Pick<Storage,"getItem"|"setItem">=localStorage){
  const snapshot=store.getItem(key);
  const versions:unknown=JSON.parse(snapshot??"[]");
  if(!Array.isArray(versions)||!versions.every(isTemplate))throw new Error("本机模板库无效，已停止写入");
  return {versions:versions as Template[],save(next:Template[]){
    if(store.getItem(key)!==snapshot)throw new Error("其他窗口已修改模板库，请重新打开");
    if(!next.every(isTemplate)||next.length>512)throw new Error("模板无效或超过 512 个版本");
    const data=JSON.stringify(next);
    if(data.length>2000000)throw new Error("本机模板库容量不足");
    store.setItem(key,data);
  }};
}
