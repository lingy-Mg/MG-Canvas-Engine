// Decode bundled assets on demand. The plugin makes no network requests.
export async function unpack(gzip:string, mime:string):Promise<Blob> {
  const bytes = atob(gzip);
  const compressed = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) compressed[i] = bytes.charCodeAt(i);
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"));
  return (await new Response(stream).blob()).slice(0, undefined, mime);
}
