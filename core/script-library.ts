/** The document stores bounded, inert source text. Only the app compiler may
 * interpret it, after explicitly resolving imports in the current board. */
export type ScriptLibrary=Readonly<Record<string,string>>;
export function moduleName(value:unknown):value is string{
  return typeof value==="string"&&/^\p{L}[\p{L}\p{N}_.-]{0,47}$/u.test(value)&&!Object.hasOwn(Object.prototype,value);
}
/** Names of reusable selections can be ordinary titles, e.g. "01 · 公司 Logo". */
export function componentName(value:unknown):value is string{
  return typeof value==="string"&&!!value.trim()&&value===value.trim()&&value.length<=48&&
    !/[\x00-\x1f\x7f]/.test(value)&&!Object.hasOwn(Object.prototype,value);
}
export function validScriptLibrary(value:unknown):value is ScriptLibrary{
  if(!value||typeof value!=="object"||Array.isArray(value)||
     Object.getPrototypeOf(value)!==null&&Object.getPrototypeOf(value)!==Object.prototype)return false;
  const keys=Object.keys(value);
  if(!keys.length||keys.length>64)return false;
  const encoder=new TextEncoder();
  return keys.every(key=>{
    const source=Reflect.get(value,key);
    return moduleName(key)&&typeof source==="string"&&source.length<=16384&&!!source.trim()&&encoder.encode(source).length<=16384;
  });
}
