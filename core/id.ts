let counter=0;
export function isId(value:unknown):value is string{
  return typeof value==="string"&&/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(value)&&!Object.hasOwn(Object.prototype,value);
}
export function allocateId(prefix:string):string{
  return prefix+"-"+(globalThis.crypto?.randomUUID?.()??Date.now().toString(36)+"-"+(++counter));
}
