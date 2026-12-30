function projectPath(path:string){
  const display=path.startsWith("\\\\?\\UNC\\")?"\\\\"+path.slice(8):path.startsWith("\\\\?\\")?path.slice(4):path;
  const slash=display.startsWith("/")||display.lastIndexOf("/")>display.lastIndexOf("\\")?"/":"\\";
  const split=display.lastIndexOf(slash);
  const name=display.slice(split+1),title=name.replace(/\.mgcanvas$/i,"")||name;
  const folder=split===0?slash:display.slice(0,Math.max(0,split));
  return {path,display,name,title,folder,slash,parts:folder.split(slash)};
}

/** Keep the shortest folder suffix that separates each namesake from all the others. */
export function recentProjectRows(paths:readonly string[]){
  const rows=paths.map(projectPath);
  return rows.map(row=>{
    const {path,display,name,title,folder,slash,parts}=row;
    let depth=0;
    for(const other of rows){
      if(other===row||other.title.toLowerCase()!==title.toLowerCase())continue;
      let shared=0;
      while(shared<parts.length&&parts.at(-1-shared)===other.parts.at(-1-shared))shared++;
      depth=Math.max(depth,shared+1);
    }
    const distinct=depth?parts.slice(-depth).join(slash)||folder:undefined;
    return {path,display,name,title,folder,distinct};
  });
}
