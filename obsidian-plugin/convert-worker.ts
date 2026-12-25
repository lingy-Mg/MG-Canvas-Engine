import {importCanvas,exportCanvas} from "./convert.ts";

// One conversion per worker. A malformed input never reaches Vault.create().
self.onmessage = async ({data:{source,title}}) => {
  try {
    const result = typeof source === "string" ? await importCanvas(source,title) : await exportCanvas(source);
    self.postMessage({result},{transfer:result instanceof ArrayBuffer ? [result] : []});
  } catch (error) {
    self.postMessage({error:error instanceof Error ? error.message : String(error)});
  }
};
