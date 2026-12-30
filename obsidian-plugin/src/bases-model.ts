import {noteTarget} from "./notes-model.ts";

export const boardBaseType="map-it-out-boards";
export const boardBasePageSize=60;
type RowFile={path:string; extension:string};
type Properties=Record<string,unknown>;
type Group<E>={entries:readonly E[]; key?:{toString():string}; hasKey():boolean};

/** A frontmatter source is a vault reference, never a path for the OS.
 * Only explicit Map It Out index notes may refer to another file. */
export function indexBoardPath(properties?:Properties) {
  if (properties?.["mgcanvas-index"]!==true) return;
  const raw=properties["mgcanvas-source"];
  if (typeof raw!=="string") return;
  const path=noteTarget(raw);
  if (path && !path.includes("#") && path.endsWith(".mgcanvas")) return path;
}

/** Bases has already applied filters, grouping, order and its own query limit.
 * Keep both rows if an original and its index each match. Never fetch other
 * rows from the vault or silently regroup an index by the source's folder. */
export function boardBaseRows<E extends {file:RowFile}>(
  groups:readonly Group<E>[], mode:unknown, limit:number, metadata:(entry:E)=>Properties|undefined
) {
  const visible:{label?:string; count:number; rows:{entry:E; path:string}[]}[]=[];
  let total=0;
  for (const group of groups) {
    const rows:{entry:E; path:string}[]=[];
    let count=0;
    for (const entry of group.entries) {
      const {file}=entry;
      let path:string|undefined;
      if (file.extension==="mgcanvas" && mode!=="indexes") path=file.path;
      else if (file.extension==="md" && mode!=="boards") path=indexBoardPath(metadata(entry));
      if (!path) continue;
      if (total<limit) rows.push({entry,path});
      count++;
      total++;
    }
    if (!rows.length) continue;
    const label=group.hasKey()?group.key?.toString():groups.length>1?"未分组":undefined;
    visible.push({label,count,rows});
  }
  return {visible,total};
}

export function boardBasePath(parent:string,taken:(path:string)=>boolean) {
  const stem=(parent && parent!=="/"?parent+"/":"")+"画板库";
  for (let i=1; i<=10000; i++) {
    const path=stem+(i===1?"":" "+i)+".base";
    if (!taken(path)) return path;
  }
  throw new Error("同名数据库过多，请先整理所在目录。");
}

export const boardBaseTemplate=`filters:
  or:
    - 'file.ext == "mgcanvas"'
    - 'note["mgcanvas-index"] == true'
properties:
  mgcanvas-objects:
    displayName: 对象
  mgcanvas-tasks:
    displayName: 任务
  mgcanvas-completed:
    displayName: 已完成
  mgcanvas-links:
    displayName: 库内引用
views:
  - type: ${boardBaseType}
    name: 画板与索引
    groupBy:
      property: file.ext
      direction: DESC
    sort:
      - property: file.mtime
        direction: DESC
    order:
      - file.name
      - file.mtime
      - note.mgcanvas-objects
      - note.mgcanvas-tasks
      - note.mgcanvas-completed
  - type: table
    name: 索引与任务
    filters:
      and:
        - 'note["mgcanvas-index"] == true'
    order:
      - file.name
      - note.mgcanvas-source
      - note.mgcanvas-objects
      - note.mgcanvas-links
      - note.mgcanvas-tasks
      - note.mgcanvas-completed
      - file.tags
`;
