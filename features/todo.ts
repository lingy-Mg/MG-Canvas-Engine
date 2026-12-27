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
