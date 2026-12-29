// Keep the format identity and size budget available to hosts without loading
// the editor, validation code or ZIP codec just to create or inspect a file.
export const PROJECT_NAME="mg-canvas.project";
export const EDITABLE_PROJECT_VERSION=3;
// Large originals also need room for Base64 in editable JSON. ZIP manifests
// without resource bytes retain their previous decompression budget.
export const MAX_PROJECT_ARCHIVE_BYTES=288*1024*1024;
export const MAX_MANIFEST_BYTES=72*1024*1024;
export const ENCRYPTED_OVERHEAD=76+16;
const encryptedMagic=[0x89,0x4d,0x47,0x43,0x45,0x0d,0x0a,0x1a];
export const isEncryptedProject=(bytes:Uint8Array)=>encryptedMagic.every((byte,i)=>bytes[i]===byte);

export function blankBoard(title:string):ArrayBuffer {
  return new TextEncoder().encode(JSON.stringify({
    format:PROJECT_NAME,version:EDITABLE_PROJECT_VERSION,title,id:"board-"+crypto.randomUUID(),objects:[],
  })).buffer;
}
