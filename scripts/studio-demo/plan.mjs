// Generate tool arguments only. The native editor does all validation, edits and export.
import {mkdir,writeFile} from "node:fs/promises";
import {counter} from "./counter.mjs";
import {dawn} from "./dawn.mjs";

const output=new URL("../../dist/qa/studio-demo/",import.meta.url);
await mkdir(output,{recursive:true});
for(const [title,data,probes] of [
  ["Counter-09",counter(),[
    {op:"inspectComponents",name:"计价器"},{op:"inspectProgram",id:"counterB",event:"press"},
    {op:"inspectProgram",id:"less"}
  ]],
  ["Dawn-09",await dawn(),[
    {op:"inspectProgram",id:"launch",event:"deploy"},{op:"inspectAttachments",id:"launch"},
    {op:"inspectProgram",id:"deploy"}
  ]]
]){
  const batch=[...data.operations,...probes,...data.trials];
  await writeFile(new URL(title+".json",output),JSON.stringify(batch));
  console.log(title,batch.length,"operations");
}
