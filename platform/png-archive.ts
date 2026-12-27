import {BlobReader,ZipWriter} from "@zip.js/zip.js/lib/zip-core-custom.js";

/** A numeric prefix keeps names unique even on case-insensitive file systems,
 * including reserved Windows stems. Never trust a layer title as a ZIP path. */
export function pngEntryName(index:number,title:string){
  const clean=title.slice(0,240).toWellFormed().replace(/[<>:"/\\|?*\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu,"_")
    .replace(/\s+/gu," ").replace(/^[. ]+|[. ]+$/gu,"");
  return String(index+1).padStart(3,"0")+"-"+(Array.from(clean).slice(0,56).join("")||"PNG")+".png";
}

export async function writePngArchive(names:readonly string[],render:(index:number)=>Promise<Blob>,
    signal:AbortSignal,maxBytes:number){
  signal.throwIfAborted();
  if(!names.length)throw new RangeError("PNG_EMPTY");
  const chunks:BlobPart[]=[];
  let size=0;
  const zip=new ZipWriter(new WritableStream<Uint8Array<ArrayBuffer>>({write(chunk){
    size+=chunk.byteLength;
    if(size>maxBytes)throw new RangeError("PNG_ARCHIVE_SIZE");
    // Blob parts let the browser release each JS buffer before the next image.
    chunks.push(new Blob([chunk]));
  }}),{useWebWorkers:false});
  for(const [index,title] of names.entries()){
    signal.throwIfAborted();
    const png=await render(index);
    signal.throwIfAborted();
    if(size+png.size>maxBytes)throw new RangeError("PNG_ARCHIVE_SIZE");
    // Each PNG already contains compressed data. Copy its bytes once in chunks.
    await zip.add(pngEntryName(index,title),new BlobReader(png),{level:0,signal,extendedTimestamp:false});
  }
  await zip.close();
  signal.throwIfAborted();
  return new Blob(chunks,{type:"application/zip"});
}
