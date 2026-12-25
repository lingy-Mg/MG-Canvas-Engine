// Decode bundled assets on demand. The plugin makes no network requests.
export function decode(gzip:string):ArrayBuffer {
  if(typeof Uint8Array.fromBase64==="function")return Uint8Array.fromBase64(gzip).buffer;
  const bytes = atob(gzip);
  const compressed = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) compressed[i] = bytes.charCodeAt(i);
  return compressed.buffer;
}

export function unpack(gzip:string, mime:string) {
  return inflate(decode(gzip), mime);
}

export async function inflate(compressed:ArrayBuffer, mime:string):Promise<Blob> {
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"));
  return (await new Response(stream).blob()).slice(0, undefined, mime);
}
