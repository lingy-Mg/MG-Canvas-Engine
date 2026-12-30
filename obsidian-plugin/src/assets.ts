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

// Only for the build's single-member gzip resources, never board contents.
// Stream small slices so large fonts don't require another full-size copy.
// Keep the verified bytes outside the Blob store for the srcdoc retry.
export async function inflate(compressed:ArrayBuffer,signal?:AbortSignal):Promise<Uint8Array<ArrayBuffer>> {
  signal?.throwIfAborted();
  if(typeof DecompressionStream!=="function")
    throw new Error("当前浏览器内核不支持 gzip 解压，请更新系统 WebView 或 Obsidian。");
  const input=new Uint8Array(compressed);
  if(input.length<18||input[0]!==0x1f||input[1]!==0x8b||input[2]!==8)
    throw new Error("插件资源不是有效的 gzip 文件。");
  // Workbench verifies the compressed hash before the trailer is trusted.
  const size=new DataView(compressed).getUint32(input.length-4,true);
  const output=new Uint8Array(size);
  let offset=0,written=0;
  const stream=new ReadableStream<BufferSource>({
    pull(controller){
      const end=Math.min(input.length,offset+65536);
      controller.enqueue(input.subarray(offset,end));
      offset=end;
      if(offset===input.length)controller.close();
    },
  });
  // Drain to completion even after the advertised size. The gzip decoder
  // checks its trailer at the end, after it may have emitted all the data.
  await stream.pipeThrough(new DecompressionStream("gzip")).pipeTo(new WritableStream({
    write(chunk:Uint8Array){
      if(written+chunk.length>size)throw new Error("插件资源解压长度不匹配。");
      output.set(chunk,written);
      written+=chunk.length;
    },
  }),{signal});
  if(written!==size)throw new Error("插件资源解压不完整。");
  return output;
}
