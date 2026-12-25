// Keep the format identity and size budget available to hosts without loading
// the editor, validation code or ZIP codec just to create or inspect a file.
export const PROJECT_NAME="mg-canvas.project";
export const EDITABLE_PROJECT_VERSION=3;
export const MAX_PROJECT_ARCHIVE_BYTES=72*1024*1024;

export function blankBoard(title:string):ArrayBuffer {
  return new TextEncoder().encode(JSON.stringify({
    format:PROJECT_NAME,version:EDITABLE_PROJECT_VERSION,title,id:"board-"+crypto.randomUUID(),objects:[],
  })).buffer;
}
