// One zlib stream spans all IDAT chunks. Only the current strip is uncompressed.
const crcTable=Uint32Array.from({length:256},(_,n)=>{
  for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;
  return n;
});
function chunk(type:string,data:Uint8Array){
  const bytes=new Uint8Array(12+data.length),view=new DataView(bytes.buffer);
  view.setUint32(0,data.length);
  for(let i=0;i<4;i++)bytes[4+i]=type.charCodeAt(i);
  bytes.set(data,8);
  let crc=0xffffffff;
  for(let i=4;i<bytes.length-4;i++)crc=crcTable[(crc^bytes[i])&255]^(crc>>>8);
  view.setUint32(bytes.length-4,~crc);
  return bytes;
}

// Filter bottom-up in place. "Up" compresses repeated rows even for images
// wider than the deflate window. The first row in each strip uses "None".
function filterRows(bytes:Uint8Array,stride:number){
  for(let row=bytes.length-stride;row>0;row-=stride){
    bytes[row]=2;
    for(let i=row+1;i<row+stride;i++)bytes[i]-=bytes[i-stride];
  }
}

export type PngStrip={y:number;rows:number;stride:number;bytes:Uint8Array};
export async function encodePngStrips(width:number,height:number,paint:(strip:PngStrip)=>Promise<void>,
    signal:AbortSignal,progress:(fraction:number)=>void,byteLimit:number){
  signal.throwIfAborted();
  const header=new Uint8Array(13),view=new DataView(header.buffer);
  view.setUint32(0,width);view.setUint32(4,height);
  header.set([8,6],8); // RGBA, no interlace.
  const parts:BlobPart[]=[new Uint8Array([137,80,78,71,13,10,26,10]),chunk("IHDR",header)];
  const stream=new CompressionStream("deflate"),writer=stream.writable.getWriter();
  let size=45; // Signature, IHDR and IEND.
  const drain=stream.readable.pipeTo(new WritableStream({
    write(data:Uint8Array){
      size+=data.byteLength+12;
      if(size>byteLimit)throw new RangeError("PNG_SIZE");
      parts.push(new Blob([chunk("IDAT",data)]));
    }
  }));
  // An output error can arrive while the next strip is still rendering.
  drain.catch(()=>{});
  try{
    const stride=1+4*width,step=Math.min(1024,Math.max(1,Math.floor(16*1024*1024/stride)));
    for(let y=0;y<height;y+=step){
      signal.throwIfAborted();
      const rows=Math.min(step,height-y),bytes=new Uint8Array(rows*stride);
      await paint({y,rows,stride,bytes});
      signal.throwIfAborted();
      filterRows(bytes,stride);
      await writer.write(bytes);
      progress((y+rows)/height);
    }
    await writer.close();
    await drain;
    signal.throwIfAborted();
    parts.push(chunk("IEND",new Uint8Array()));
    return new Blob(parts,{type:"image/png"});
  }catch(error){
    await writer.abort(error).catch(()=>{});
    await drain.catch(()=>{});
    throw error;
  }
}
