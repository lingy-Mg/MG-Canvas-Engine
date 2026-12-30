import {importCanvas,exportCanvasBundle} from "./convert.ts";
import {readProjectStructure,readValidatedProjectInput,writeProjectArchive} from "../platform/project-archive.ts";
import {boardReferences,searchBoardText} from "../platform/obsidian/board-links.ts";
import {indexData} from "./index-note.ts";

// Link scans reuse the worker sequentially. Conversion jobs run in isolation.
self.onmessage = async ({data:{source,title,links,check,query}}) => {
  try {
    if(check==="index"){
      const {document,recoveredVersion}=await readProjectStructure(new Uint8Array(source));
      if(recoveredVersion!==undefined)throw new Error("请先将画板恢复为完整副本。");
      self.postMessage({result:indexData(document)});
      return;
    }
    if(check){
      const project=await readValidatedProjectInput(source);
      if(project.recoveredVersion===undefined){self.postMessage({result:"intact"});return;}
      if(check!=="rebuild"){self.postMessage({result:"fallback"});return;}
      // A manually selected damaged local version may still contain a
      // complete older manifest. Never copy the torn primary into the vault.
      const assets=new Map(project.assets.map(item=>[item.meta.id,item.bytes]));
      const archive=await writeProjectArchive(project.document,assets,project);
      if((await readValidatedProjectInput(archive)).recoveredVersion!==undefined)throw new Error("恢复的版本不完整。");
      const result=await archive.arrayBuffer();
      self.postMessage({result},{transfer:[result]});
      return;
    }
    if (links) {
      const {document} = await readProjectStructure(new Uint8Array(source));
      self.postMessage({result:query?searchBoardText(document,query):boardReferences(document)});
      return;
    }
    const result = typeof source === "string" ? await importCanvas(source,title) : await exportCanvasBundle(source,title);
    self.postMessage({result},{transfer:result instanceof ArrayBuffer ? [result] : result.media.map(m=>m.data)});
  } catch (error) {
    self.postMessage({error:error instanceof Error ? error.message : String(error)});
  }
};
