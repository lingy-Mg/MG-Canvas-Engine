import {largeBoard} from "../tests/fixtures/large-board.ts";
import {readFileSync} from "node:fs";
import {decodeProject} from "../platform/project.ts";
import {AssetVault} from "../features/image-assets.ts";
import {encodeProjectArchive,projectArchiveWire,readProjectVersion,writeProjectArchive} from "../platform/project-archive.ts";
import {readProjectForOpen} from "../app/project-transfer.ts";
import type {BoardDocument,BoardObject} from "../core/document.ts";

const imageBoard=decodeProject(readFileSync(new URL("../docs/fixtures/M5AE-Image-Cache.mgcanvas",import.meta.url),"utf8"));
const cases=[
  {name:"small",objects:30,files:0,fileBytes:0,images:false},
  {name:"large-manifest",objects:30_000,files:0,fileBytes:0,images:false},
  {name:"large-assets",objects:500,files:45,fileBytes:1024*1024,images:true},
  {name:"many-assets",objects:500,files:512,fileBytes:16*1024,images:true},
];
const iterations=Number(process.argv[2]??7);
const history=process.argv.includes("--history");
if(!Number.isSafeInteger(iterations)||iterations<1)throw new Error("Expected a positive sample count.");

function sample(objects:number,files:number,fileBytes:number,images:boolean){
  const base=largeBoard(objects).document;
  const boardObjects:Record<string,BoardObject>={...base.objects};
  const assets:Record<string,BoardDocument["assets"][string]>=images?{...imageBoard.document.assets}:{};
  const vault=new AssetVault(images?imageBoard.assets:[]);
  const order=[...base.order];
  if(images){
    Object.assign(boardObjects,imageBoard.document.objects);
    order.push(...imageBoard.document.order);
  }
  const payload=new Uint8Array(fileBytes).fill(165);
  for(let i=0;i<files;i++){
    const id="bench-file-"+i,assetId="bench-asset-"+i,name=id+".bin";
    if(history)new DataView(payload.buffer).setUint32(payload.length-4,i);
    const meta={id:assetId,mime:"application/octet-stream" as const,byteLength:payload.length};
    assets[assetId]=vault.add({meta,bytes:payload});
    boardObjects[id]={kind:"attachment",id,assetId,name,at:{x:0,y:0},width:220,height:56,rotation:0};
    order.push(id);
  }
  return {doc:{...base,order,objects:boardObjects,assets},vault};
}

function median(values:number[]){
  const sorted=[...values].sort((a,b)=>a-b),middle=Math.floor(sorted.length/2);
  return Number(((sorted[middle]+sorted[Math.floor((sorted.length-1)/2)])/2).toFixed(2));
}

const records=[];
for(const item of cases){
  const {doc,vault}=sample(item.objects,item.files,item.fileBytes,item.images);
  if(history){
    // Time the same work as the archive worker. Snapshot capture, worker
    // startup, filesystem IO and the final test reopens are outside the timer.
    const assets=vault.capture(doc),key="s-0",shape=doc.objects[key];
    if(shape.kind!=="shape")throw new Error("Missing editable fixture");
    const revision=(n:number)=>({...doc,objects:{...doc.objects,[key]:{...shape,label:"版本 "+n}}});
    const times:Record<string,number[]>={first:[],edit:[],unchanged:[]};
    const save=async(kind:string,n:number,previous?:Blob)=>{
      const current=revision(n);
      globalThis.gc?.();
      const start=performance.now();
      const result=await writeProjectArchive(current,assets,{},undefined,previous,1000+n);
      if(n>0)times[kind].push(performance.now()-start);
      if(result.historyWarning)throw new Error(result.historyWarning);
      return result;
    };
    let previous=await save("first",-2);
    previous=await save("edit",-1,previous);
    previous=await save("edit",0,previous);
    previous=await save("unchanged",0,previous);
    for(let i=1;i<=iterations;i++){
      await save("first",i);
      previous=await save("edit",i,previous);
      previous=await save("unchanged",i,previous);
    }
    for(let i=0;i<3;i++){
      const {document,assets:opened}=await readProjectVersion(previous,i);
      const node=document.objects[key];
      if(document.order.length!==doc.order.length||node.kind!=="shape"||node.label!=="版本 "+(iterations-i)||
        assets.size!==opened.length||opened.some(a=>!Buffer.from(a.bytes).equals(assets.get(a.meta.id)!)))
        throw new Error("Unexpected version contents");
    }
    records.push({name:item.name,objects:doc.order.length,assets:assets.size,archiveBytes:previous.size,
      medianMs:Object.fromEntries(Object.entries(times).map(([key,values])=>[key,median(values)]))});
    continue;
  }
  const times:Record<string,number[]>={save:[],openBlob:[],openBytes:[],encodeWire:[],openWire:[]};
  const signal=new AbortController().signal;
  let archiveBytes=0;
  for(let i=-2;i<iterations;i++){
    globalThis.gc?.();
    const start=performance.now(),blob=await encodeProjectArchive(doc,vault),saved=performance.now();
    const opened=await readProjectForOpen(blob,signal),fromBlob=performance.now();
    const bytes=new Uint8Array(await blob.arrayBuffer()),fromBytesStart=performance.now();
    await readProjectForOpen(bytes,signal);
    const fromBytes=performance.now(),wire=await projectArchiveWire(blob),encoded=performance.now();
    await readProjectForOpen(wire,signal);
    const fromWire=performance.now();
    if(opened.document.order.length!==doc.order.length||opened.assets.length!==Object.keys(doc.assets).length)
      throw new Error("Unexpected archive contents");
    archiveBytes=blob.size;
    if(i<0)continue;
    times.save.push(saved-start);times.openBlob.push(fromBlob-saved);times.openBytes.push(fromBytes-fromBytesStart);
    times.encodeWire.push(encoded-fromBytes);times.openWire.push(fromWire-encoded);
  }
  records.push({name:item.name,objects:doc.order.length,assets:Object.keys(doc.assets).length,archiveBytes,
    medianMs:Object.fromEntries(Object.entries(times).map(([key,values])=>[key,median(values)]))});
}
console.log(JSON.stringify({node:process.version,platform:process.platform,iterations,records},null,2));
