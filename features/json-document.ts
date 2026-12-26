import {MAX_CARD_TEXT} from "../core/card.ts";

export type JsonView="code"|"tree"|"table";
export type JsonAction=JsonView|{toggle:number};
export type JsonNode={
  at:number;end:number;raw:string;key?:string;keyAt?:number;
  children?:JsonNode[];
};
export type JsonTable={path:string;at:number;columns:string[];rows:Map<string,JsonNode>[]};

// JSON.parse checks the grammar only. Working from the literal tokens preserves
// duplicate keys, property order, escapes and numbers outside IEEE-754 precision.
const token=/"(?:\\.|[^"\\])*"|[{}\[\],:]|[^\s{}\[\],:"]+/g;
export const jsonTokens=(text:string)=>text.matchAll(token);
function validContainer(text:string){
  if(!/^\s*[\[{]/.test(text))return false;
  try{JSON.parse(text);return true;}catch{return false;}
}

/** undefined means ordinary clipboard text, null means the document would overflow. */
export function pastedJsonDocument(source:string):string|null|undefined{
  const text=source.replace(/^\uFEFF/,"");
  if(text.length>MAX_CARD_TEXT||!validContainer(text))return;
  let result="\x60\x60\x60json\n",depth=0,last="";
  for(const [word] of jsonTokens(text)){
    const closing=word==="}"||word==="]",opening=last==="{"||last==="[";
    if(closing)depth--;
    // An empty [] or {} needs no line break between its delimiters.
    if(last===","||closing!==opening)result+="\n"+"  ".repeat(depth);
    if(last===":")result+=" ";
    result+=word;
    if(result.length+4>MAX_CARD_TEXT)return null;
    if(word==="{"||word==="[")depth++;
    last=word;
  }
  return result+"\n\x60\x60\x60";
}

/** Positions are in the full Markdown source, including the opening fence. */
function parseBody(body:string,offset:number){
  if(!validContainer(body))return;
  const stack:JsonNode[]=[];
  let root:JsonNode|undefined,key:string|undefined,keyAt:number|undefined;
  for(const match of jsonTokens(body)){
    const raw=match[0],at=offset+match.index;
    if(raw==="}"||raw==="]"){stack.pop()!.end=at+1;continue;}
    if(raw===","||raw===":")continue;
    const parent=stack.at(-1);
    if(parent?.raw==="{"&&key===undefined){key=raw;keyAt=at;continue;}
    const node:JsonNode={raw,at,end:at+raw.length,key,keyAt};
    key=keyAt=undefined;
    if(parent)parent.children!.push(node);else root=node;
    if(raw==="{"||raw==="["){
      // Edited or imported compact blocks can be far deeper than any formatted paste.
      if(stack.length>=512)return;
      node.children=[];stack.push(node);
    }
  }
  return root;
}

function recordTable(node:JsonNode,path:string):JsonTable|undefined{
  if(node.raw!=="["||!node.children?.length||!node.children.every(row=>row.raw==="{"))return;
  const columns=new Set<string>(),rows:Map<string,JsonNode>[]=[];
  let fields=0;
  for(const row of node.children){
    const values=new Map<string,JsonNode>();
    for(const field of row.children!){
      const key=JSON.parse(field.key!) as string;
      if(values.has(key))return; // A table would silently discard one of the values.
      values.set(key,field);columns.add(key);fields++;
    }
    rows.push(values);
  }
  // Do not inflate a sparse list of unrelated objects into a quadratic grid.
  if(!columns.size||columns.size*rows.length>Math.max(4096,fields*4))return;
  return {path,at:node.at,columns:[...columns],rows};
}
function tablesIn(root:JsonNode){
  const tables:JsonTable[]=[];
  function visit(node:JsonNode,path:string){
    if(!node.children)return;
    const table=recordTable(node,path);
    if(table){tables.push(table);return;}
    for(const [i,child] of node.children.entries()){
      if(!child.children)continue;
      const key=child.key;
      const segment=key===undefined?"["+i+"]":/^"[a-zA-Z_$][\w$]*"$/.test(key)?"."+key.slice(1,-1):"["+key+"]";
      const next=path+segment;
      // A long common prefix must not be repeated at full length above
      // thousands of small tables. Only shorten the displayed breadcrumb.
      visit(child,next.length<=180?next:"$…"+next.slice(-176).toWellFormed());
    }
  }
  visit(root,"$");return tables;
}
type Block=Readonly<{start:number;end:number;bodyStart:number;bodyEnd:number}>;
const header=/^( {0,3}(?:\x60{3,}|~{3,})json)(?: (tree|table))?(?: fold=(\d+(?:,\d+)*))?[ \t]*$/i;
export function jsonBlock(label:string,block:Block){
  if(block.bodyEnd===block.end)return;
  const match=header.exec(label.slice(block.start,block.bodyStart-1));
  if(!match)return;
  const root=parseBody(label.slice(block.bodyStart,block.bodyEnd),block.bodyStart);
  if(!root)return;
  const tables=tablesIn(root),view=match[2]?.toLowerCase();
  const mode:JsonView=view==="tree"?"tree":view==="table"&&tables.length?"table":"code";
  return {root,tables,mode,folded:new Set(match[3]?.split(",").map(Number))};
}

// Only the Markdown info string changes. The code-copy action always gets the
// same full JSON, even when the displayed tree is folded or a table omits siblings.
export function jsonViewSource(label:string,start:number,bodyStart:number,action:JsonAction){
  const match=header.exec(label.slice(start,bodyStart-1));
  if(!match)return;
  const view=typeof action==="string"?action:"tree";
  const folded=new Set(match[3]?.split(",").map(Number));
  if(typeof action!=="string"&&!folded.delete(action.toggle))folded.add(action.toggle);
  const info=match[1]+(view==="code"?"":" "+view)+(view==="tree"&&folded.size?" fold="+[...folded].join(","):"");
  return label.slice(0,start)+info+label.slice(bodyStart-1);
}
