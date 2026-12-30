import {isId} from "../../core/id.ts";

// Both ![[Board.mgcanvas#^id|640x360]] and ![640x360](Board.mgcanvas#^id)
// arrive as decoded internal-embed attributes. Preserve literal % in filenames.
export function boardEmbedTarget(src:string) {
  const link=src.split("|",1)[0].trim();
  const marker=link.indexOf("#");
  const path=marker<0?link:link.slice(0,marker);
  if(!/\.mgcanvas$/i.test(path)||/[\x00-\x1f\\:]/.test(path)||path.startsWith("/"))return;
  if(marker<0)return {path};
  const objectId=link.slice(marker+2);
  if(link[marker+1]==="^"&&isId(objectId))return {path,objectId};
}

// Do not pass arbitrary Markdown attributes to CSS or allocate unbounded
// backing canvases for a single preview. An invalid size keeps the default.
export function boardEmbedSize(width:string|null,height:string|null) {
  if(!width||!/^\d{1,4}$/.test(width)||+width<1||+width>4096)return;
  if(height===null)return {width:+width};
  if(!/^\d{1,4}$/.test(height)||+height<1||+height>4096)return;
  return {width:+width,height:+height};
}
