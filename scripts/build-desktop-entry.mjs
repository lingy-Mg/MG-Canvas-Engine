import {relative,resolve,sep} from "node:path";
import {build} from "esbuild";
import {parse} from "acorn";
import {compileLanguage} from "./build-language.mjs";
import {checkEditorInputs,deferLatex,latexEntry} from "./build-latex.mjs";

// The optional module reuses these exact editor instances. In particular a
// second React or a second history/validation cache would break the session.
const shared={
  "react":"memo,useState,useEffect,useRef",
  "react-dom":"createPortal,flushSync",
  "react/jsx-runtime":"jsx,jsxs,Fragment",
  "@tauri-apps/api/core":"invoke",
  "./app/desktop-bridge.ts":"getDesktopVersion",
  "./app/i18n.ts":"englishMode,localized,subscribeLanguage",
  "./app/motion-preference.ts":"motionAllowed",
  "./app/share-name.ts":"shareName",
  "./app/react/ShareName.tsx":"ShareName",
  "./app/react/Controls.tsx":"Control,useView,useWorkspace",
  "./app/react/workspace-ui.ts":"ViewState",
  "./app/react/HeaderCanvasActions.tsx":"HeaderGlyph",
  "./app/image-cache.ts":"decodeBrowserImage,releaseBitmap",
  "./core/binding-keys.ts":"stabilize",
  "./core/id.ts":"allocateId",
  "./core/history.ts":"diffDocuments,validatedGeometry,validatedOrganization,validatedTheme",
  "./core/document.ts":"assertDocument,baseSchema,contentVersion,freezeData,isId,isImageAsset,isRecord,objectById,organization,readDocument",
  "./session/layer-locks.ts":"preservesLayerLocks",
  "./core/geometry.ts":"screenToWorld,worldToScreen,ZOOM",
  "./features/image-assets.ts":"assertAsset,assetByteLimit,MAX_BOARD_ASSET_BYTES,sameAssetMetadata",
  "./platform/project.ts":"decodeBase64,encodeBase64,MAX_PROJECT_CHARS",
};

export async function buildDesktopEntry(outdir,options,exportPlugin,deferred){
  const {entryPoints,define,...base}=options;
  const common={...base,define:{...define,__DESKTOP_SHARING__:"true",__DESKTOP_LAYOUT__:"true"}};
  const api=Object.entries(shared).map(([path,names])=>'export {'+names+'} from '+JSON.stringify(path)).join(";\n");
  const main=await build({...common,outfile:outdir+"/main.js",
    stdin:{contents:'import "./'+entryPoints[0]+'";\n'+api,resolveDir:process.cwd()},
    plugins:[compileLanguage(),deferLatex,exportPlugin,{name:"defer-sharing",setup({onResolve}){
      onResolve({filter:/^\.\/desktop-sharing\.ts$/},({kind})=>{
        if(kind==="dynamic-import")return {path:"./sharing.js",external:true};
      });
    }}]});
  const sharing=await build({...common,outfile:outdir+"/sharing.js",entryPoints:["app/desktop-sharing.ts"],
    plugins:[compileLanguage(),{name:"reuse-editor",setup({onResolve,onLoad}){
      onResolve({filter:/.*/},({path,resolveDir,namespace})=>{
        if(namespace==="editor-api")return {path:"./main.js",external:true};
        const key=path.startsWith(".")?"./"+relative(process.cwd(),resolve(resolveDir,path)).split(sep).join("/"):path;
        if(Object.hasOwn(shared,key))return {path:key,namespace:"editor-api"};
      });
      onLoad({filter:/.*/,namespace:"editor-api"},({path})=>({contents:'export {'+shared[path]+'} from "./main.js"'}));
    }}]});
  // A build plugin must never recompile the virtual editor-api modules as
  // source files. Check the actual deferred import contract before shipping.
  const exported=new Set(Object.values(main.metafile.outputs)[0].exports);
  const module=parse(sharing.outputFiles[0].text,{sourceType:"module",ecmaVersion:"latest"});
  for(const node of module.body){
    if(node.type!=="ImportDeclaration"||node.source.value!=="./main.js")continue;
    for(const spec of node.specifiers)if(!exported.has(spec.imported?.name))
      throw new Error("Desktop sharing requires a missing editor export: "+spec.imported?.name);
  }
  const inputs=Object.keys(main.metafile.inputs);
  checkEditorInputs(inputs);
  const lazy=Object.keys(sharing.metafile.inputs).filter(file=>!file.startsWith("editor-api:"));
  if([...inputs,...lazy].some(file=>file.startsWith("tests/")||file==="app/english.ts"||file==="app/layout-editor.ts")||
     lazy.some(file=>inputs.includes(file))||!lazy.includes("core/revision.ts")||
     !["react","react-dom"].every(name=>inputs.some(path=>path.startsWith("node_modules/"+name+"/")))){
    throw new Error("Expected separate desktop and collaboration modules with one copy of editor dependencies");
  }
  const external=["./sharing.js",latexEntry,...deferred];
  const imports=Object.values(main.metafile.outputs).flatMap(entry=>entry.imports);
  if(new Set(imports.map(i=>i.path)).size!==external.length||imports.some(i=>i.kind!=="dynamic-import"||!i.external||!external.includes(i.path)))
    throw new Error("Desktop entry must only import optional features on demand");
  return [main.outputFiles[0],sharing.outputFiles[0]];
}
