import {gunzip} from "node:zlib";

// Decode bundled assets on demand. The plugin makes no network requests.
export function decode(gzip:string):ArrayBuffer {
  if(typeof Uint8Array.fromBase64==="function")return Uint8Array.fromBase64(gzip).buffer;
  const bytes = atob(gzip);
  const compressed = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) compressed[i] = bytes.charCodeAt(i);
  return compressed.buffer;
}

export async function unpack(gzip:string, mime:string) {
  return new Blob([await inflate(decode(gzip))], {type:mime});
}

// Desktop host only. Both navigation paths used to depend on Response.blob()
// returning a readable page. Keep the verified bytes outside the Blob store.
export function inflate(compressed:ArrayBuffer):Promise<Uint8Array<ArrayBuffer>> {
  return new Promise((resolve,reject) => {
    gunzip(new Uint8Array(compressed),(error,bytes) => {
      if (error) reject(error);
      else resolve(Uint8Array.from(bytes));
    });
  });
}
