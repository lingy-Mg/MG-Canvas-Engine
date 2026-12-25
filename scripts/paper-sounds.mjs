import {readFile} from "node:fs/promises";

// Embed the PCM payload so pen-down never waits for a fetch or an async decoder.
export async function paperSounds(){
  return Object.fromEntries(await Promise.all(["pen","marker","eraser"].map(async name=>{
    const wav=await readFile(new URL("../assets/sounds/"+name+".wav",import.meta.url));
    if(wav.toString("ascii",0,4)!=="RIFF"||wav.toString("ascii",8,16)!=="WAVEfmt "||
      wav.readUInt32LE(16)!==16||wav.readUInt16LE(20)!==1||wav.readUInt16LE(22)!==1||
      wav.readUInt32LE(24)!==24000||wav.readUInt16LE(34)!==16||wav.toString("ascii",36,40)!=="data"||
      wav.readUInt32LE(40)!==wav.length-44||wav.length%2)throw Error(name+".wav must be mono 24 kHz PCM16 with a standard 44-byte header");
    return ["__"+name.toUpperCase()+"_PCM__",wav.subarray(44).toString("base64")];
  })));
}
