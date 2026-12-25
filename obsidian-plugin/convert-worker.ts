import {importCanvas,exportCanvas} from "./convert.ts";
import {readProjectStructure} from "../platform/project-archive.ts";
import {boardLinks} from "./board-links.ts";

// One conversion per worker. A malformed input never reaches Vault.create().
self.onmessage = async ({data:{source,title,links}}) => {
  try {
    if (links) {
      const {document} = await readProjectStructure(new Uint8Array(source));
      self.postMessage({result:boardLinks(document)});
      return;
    }
    const result = typeof source === "string" ? await importCanvas(source,title) : await exportCanvas(source);
    self.postMessage({result},{transfer:result instanceof ArrayBuffer ? [result] : []});
  } catch (error) {
    self.postMessage({error:error instanceof Error ? error.message : String(error)});
  }
};
