import {build} from "esbuild";
import {mkdir,writeFile} from "node:fs/promises";
import {basename} from "node:path";

export const latexEntry="./latex/latex.js";
export const deferLatex={
  name:"defer-latex",
  setup({onResolve}){
    onResolve({filter:/^\.\.\/platform\/latex\.ts$/},({kind})=>{
      if(kind==="dynamic-import")return {path:latexEntry,external:true};
    });
  },
};
export function checkEditorInputs(inputs){
  if(inputs.some(path=>path.startsWith("obsidian-plugin/")||path.startsWith("node_modules/obsidian/")))
    throw Error("The standalone editor must use platform/obsidian, never the Obsidian host plugin");
  if(inputs.some(path=>/node_modules\/(@atomic-editor|@codemirror)\//.test(path)))throw Error("Atomic Editor must stay off the startup path");
  if(inputs.some(path=>path==="session/object-avoidance.ts"||path==="scene/avoidance-row.ts"||path.endsWith("/avoidance.ts")))
    throw Error("The disabled editor must not include the collision solver");
  if(inputs.some(path=>path.startsWith("node_modules/@mathjax/")||path.startsWith("node_modules/mhchemparser/")))
    throw Error("The editor entry must not include MathJax or extension dependencies");
  if(inputs.some(path=>path.startsWith("app/interaction-")||
      ["features/interaction-script.ts","features/interaction-edits.ts","features/task-dependencies.ts"].includes(path)))
    throw Error("The editor entry must defer rule execution, Gantt, control UI and the script interpreter");
}

export async function buildLatex(options){
  const base={...options,entryPoints:["platform/latex.ts"]};
  const [split,inline]=await Promise.all([
    build({...base,splitting:true,outdir:"dist/app/latex",chunkNames:"[name]-[hash]"}),
    build({...base,supported:{"inline-script":true}}),
  ]);
  for(const result of [split,inline]){
    if(Object.keys(result.metafile.inputs).some(file=>file.startsWith("tests/"))||
        Object.values(result.metafile.outputs).some(file=>file.imports.some(entry=>entry.external)))
      throw Error("Formula modules must use local production dependencies only");
  }
  // The file:// preview shares the HTTP editor bytes. Only this standalone
  // page needs to embed the deferred module in place of its local URL.
  const url="data:text/javascript;base64,"+Buffer.from(inline.outputFiles[0].contents).toString("base64");
  return {
    inline:inline.outputFiles[0].contents,
    importMap:'<script type="importmap">'+JSON.stringify({imports:{[latexEntry]:url}})+'</script>',
    async write(directory){
      await mkdir(directory,{recursive:true});
      await Promise.all(split.outputFiles.map(asset=>writeFile(directory+"/"+basename(asset.path),asset.contents)));
    },
  };
}
