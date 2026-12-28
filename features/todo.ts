import {MAX_TODO_TEXT} from "../core/card.ts";
import type {Interaction} from "../core/interactions.ts";

export type Todo=Readonly<{text:string;done:boolean}>;
export function isTodo(c?:Interaction){
  return c?.kind==="textarea"&&c.settings?.variant==="todo";
}

// A plain line is an unchecked item. Only consume a marker at the start of
// a line, so duplicate titles and literal brackets inside a task survive.
export function parseTodos(value:string):Todo[]{
  const items:Todo[]=[];
  for(const line of value.split(/\r\n?|\n/)){
    const raw=line.trim(),mark=/^(?:[-*+]\s+)?\[([ xX])\](?:\s+|$)/.exec(raw);
    const text=mark?raw.slice(mark[0].length):raw;
    if(text)items.push({text,done:!!mark&&mark[1]!==" "});
  }
  return items;
}

export function formatTodos(items:readonly Todo[]){
  return items.map(({text,done})=>`- [${done?"x":" "}] ${text}`).join("\n");
}

export function todosFit(value:string,limit?:number){
  return value.length<=MAX_TODO_TEXT&&(!limit||Array.from(value).length<=limit);
}

// Both indices refer to the full list. When filtering, only redistribute
// visible items. Hidden rows keep their slots even across a long drag.
export function moveTodo(items:readonly Todo[],from:number,to:number,openOnly=false):readonly Todo[]{
  const visible=(item:Todo)=>!openOnly||!item.done;
  if(from===to||!items[from]||!items[to]||!visible(items[from])||!visible(items[to]))return items;
  const next=items.slice(),step=to>from?1:-1;
  let gap=from;
  for(let i=from+step;i!==to+step;i+=step){
    if(visible(items[i])){next[gap]=items[i];gap=i;}
  }
  next[to]=items[from];
  return next;
}
