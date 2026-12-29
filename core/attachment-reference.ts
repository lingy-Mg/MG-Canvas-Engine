/** Portable paths are data only. Native access requires a separate user grant. */
export type AttachmentReference=Readonly<{kind:"relative"|"absolute";path:string}>;

export function validReference(value:unknown):value is AttachmentReference{
  if(!value||typeof value!=="object"||Object.keys(value).length!==2)return false;
  const {kind,path}=value as AttachmentReference;
  if(typeof path!=="string"||!path.isWellFormed()||path.length>4096||/[\u0000-\u001f\u007f\\]/.test(path))return false;
  const prefix=kind==="relative"?/^\.\//:kind==="absolute"?/^(?:[a-z]:)?\//i:undefined;
  if(!prefix||!prefix.test(path))return false;
  return path.replace(prefix,"").split("/").every(p=>p&&p!=="."&&p!==".."&&!p.includes(":"));
}

export function filePath(path:string){
  return path.replaceAll("\\","/").replace(/^\/\/\?\/([A-Za-z]:\/)/,"$1");
}

export function absoluteSource(ref:AttachmentReference,board?:string){
  if(ref.kind==="absolute")return ref.path;
  if(board){
    const path=filePath(board);
    return path.slice(0,path.lastIndexOf("/")+1)+ref.path.slice(2);
  }
}

/** The board path includes its filename. Never emit a traversal outside its directory. */
export function referenceTo(source:string,board?:string):AttachmentReference{
  const path=filePath(source),target=board&&filePath(board);
  const directory=target?.slice(0,target.lastIndexOf("/")+1);
  const relative=directory&&(path.startsWith(directory)||/^[A-Za-z]:\//.test(directory)&&
    path.slice(0,directory.length).toLowerCase()===directory.toLowerCase());
  const ref:AttachmentReference=relative?{kind:"relative",path:"./"+path.slice(directory.length)}:{kind:"absolute",path};
  if(!validReference(ref))throw new Error("附件路径无效，请重新选择本机文件。");
  return ref;
}
