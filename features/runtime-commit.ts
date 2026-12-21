import type {BoardDocument} from "../core/document.ts";
import type {Transaction} from "../core/history.ts";
import type {Interaction} from "../core/interactions.ts";
import type {Intent} from "./interaction-script.ts";
import {lookup,transactionFor} from "./interaction-edits.ts";
import {resolveWrites} from "./interaction-programs.ts";

/**
 * A button event can explicitly publish a bounded set of values. Resolve names against
 * the live owner, not an ID supplied by script. A dry run uses this same planner.
 * Dispatch through the editor so normal binding, locks, validation and undo still apply.
 */
export function runtimeCommit(doc:BoardDocument,c:Interaction,intents:readonly Intent[],
                              available:(id:string)=>boolean):Transaction|undefined{
  if(!intents.length)return;
  if(c.version!==2||c.kind!=="button"||c.command!=="script"||!c.script||c.disabled||c.trigger||c.settings?.readOnly)
    throw new Error("仅可用的应用按钮可以保存数据");
  const get=lookup(doc);
  if(intents.length>64)throw new Error("一次事件最多保存 64 个字段");
  let size=0;
  for(const {alias,field,value} of intents){
    const ref=c.aliases&&Object.hasOwn(c.aliases,alias)?c.aliases[alias]:undefined;
    if(!ref||ref.lost||!get(ref.id)||!available(ref.id))
      throw new Error("保存目标已失效、隐藏或锁定 · "+alias);
    if((size+=value.length)>64000)throw new Error("一次事件的保存内容过长");
    // Do not let a temporary application grant itself new edit permissions.
    if(field==="disabled")throw new Error("临时停用控件请使用 frame.disabled");
    if(field==="value"){
      const input=get(ref.id)?.interaction;
      if(!input||input.target||input.disabled||input.settings?.readOnly||input.settings?.feedback==="loading")
        throw new Error("需要可写的独立控件 · "+alias);
    }
  }
  const writes=resolveWrites([...intents],c.aliases!);
  const tx=transactionFor(get,writes,"应用保存数据");
  return tx.patches.length?tx:undefined;
}
