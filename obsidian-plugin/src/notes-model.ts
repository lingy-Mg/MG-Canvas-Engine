// Only vault references may cross the frame boundary. In particular, a board
// cannot use a URI, an HTML fragment or a second Markdown link as a target.
export function noteTarget(value:string):string|undefined {
  if(typeof value!=="string"||value.length>2048)return;
  let target=value.trim();
  const wrapped=target.match(/^!?\[\[([^\[\]\r\n]+)\]\]$/u);
  if(wrapped)target=wrapped[1];
  target=target.split("|",1)[0].trim();
  const path=target.split("#",1)[0];
  if(!path||/[\x00-\x1f\x7f<>:\[\]\\]/u.test(target)||path.startsWith("/")||
      path.split("/").some(part=>!part||part==="."||part===".."))return;
  return target;
}

export function droppedTarget(plain:string,uri:string,vaultName:string):string|undefined {
  if(/^!?\[\[[^\r\n]+\]\]$/.test(plain.trim()))return noteTarget(plain);
  const value=uri.split(/\r?\n/).find(line=>line&&!line.startsWith("#"))??plain;
  if(/^obsidian:\/\/open\?/i.test(value)){
    const params=new URL(value).searchParams;
    const vault=params.get("vault");
    if(vault&&vault!==vaultName)return;
    return noteTarget(params.get("file")??"");
  }
  if(/\.md$/i.test(plain.trim()))return noteTarget(plain);
}

export function exportPath(board:string,title:string,copy=0):string {
  const folder=board.slice(0,board.lastIndexOf("/")+1);
  let name=Array.from(title.replace(/\.md$/i,"").replace(/[\x00-\x1f<>:"/\\|?*#^\[\]]+/gu," ")
    .trim()).slice(0,80).join("").replace(/^[. ]+|[. ]+$/g,"")||"画板笔记";
  if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name))name="_"+name;
  return folder+name+(copy?" ("+copy+")":"")+".md";
}
