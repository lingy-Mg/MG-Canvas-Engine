// A tiny v3 seed keeps the full codec in the editor. Covered by the native reader test.
export function blankBoard(title:string):ArrayBuffer {
  return new TextEncoder().encode(JSON.stringify({
    format:"mg-canvas.project",version:3,title,id:"board-"+crypto.randomUUID(),objects:[],
  })).buffer;
}
