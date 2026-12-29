// Blob accepts ordinary buffer views only. Preserve offsets and avoid copying
// ordinary slices. Shared buffers need a private snapshot first.
export function blobBytes(bytes:Uint8Array):Uint8Array<ArrayBuffer>{
  const {buffer,byteOffset,byteLength}=bytes;
  return buffer instanceof ArrayBuffer?new Uint8Array(buffer,byteOffset,byteLength):new Uint8Array(bytes);
}
