import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {shortcutCommands} from "../app/shortcut-commands.ts";

test("the script manual classifies each shortcut exactly once across all platforms",()=>{
  const text=readFileSync("docs/Script-Coverage.md","utf8");
  const rows=[...text.matchAll(/^\| (脚本|工作台|部分|待补|手动) \| `([^`]+)` \|/gm)]
    .flatMap(([,type,list])=>list.split(" ").map(pattern=>({type,pattern})));
  const groups=(["desktop","web","native","android"] as const).map(p=>shortcutCommands(p).map(c=>c.id));
  const ids=[...new Set(groups.flat())];
  const matches=(id:string,p:string)=>p.endsWith("*")?id.startsWith(p.slice(0,-1)):id===p;
  for(const {pattern} of rows)assert.ok(ids.some(id=>matches(id,pattern)),pattern);
  const totals=[...text.matchAll(/^\| (脚本|工作台|部分|待补|手动|合计) \| (\d+) \| (\d+) \|/gm)];
  assert.equal(totals.length,6);
  for(const [column,set] of [groups[0],ids].entries()){
    const counts=new Map([["合计",set.length]]);
    for(const id of set){
      const hits=rows.filter(r=>matches(id,r.pattern));
      assert.equal(hits.length,1,id);
      const {type}=hits[0];
      counts.set(type,(counts.get(type)??0)+1);
    }
    for(const row of totals)assert.equal(Number(row[column+2]),counts.get(row[1])??0,row[1]);
  }
});
