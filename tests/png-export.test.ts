import assert from "node:assert/strict";
import {test} from "node:test";
import {crc32,inflateSync} from "node:zlib";
import {BOARD_PNG_SCALES,boardPngFrame} from "../app/png-render.ts";
import {fitPngSize,pngFits,previewPngFrame,tilePng} from "../features/png-layout.ts";
import {encodePngStrips} from "../platform/png-stream.ts";

test("PNG export multiplies the full frame and preserves placement at every scale",()=>{
  const bounds={min:{x:-40.5,y:20.25},max:{x:70,y:72}};
  for(const scale of BOARD_PNG_SCALES){
    const frame=boardPngFrame(bounds,scale);
    assert.deepEqual([frame.width,frame.height],[159*scale,100*scale]);
    assert.deepEqual(frame.offset,{x:64.5*scale,y:3.75*scale});
  }
  const blank=boardPngFrame(undefined,4);
  assert.deepEqual([blank.width,blank.height],[1024,768]);
});

test("PNG export keeps large board dimensions at the requested scale",()=>{
  const bounds={min:{x:158.604,y:-804},max:{x:10216,y:6217}};
  for(const scale of BOARD_PNG_SCALES){
    const {width,height}=boardPngFrame(bounds,scale);
    assert.deepEqual([width,height],[10106*scale,7069*scale]);
  }
});

test("pixel input keeps its exact axis through changes of padding, including downscaling",()=>{
  const bounds={min:{x:-40.5,y:20.25},max:{x:70,y:72}};
  const narrow=boardPngFrame(bounds,{axis:"width",pixels:99},"blueprint",0);
  assert.deepEqual([narrow.width,narrow.height,narrow.scale],[99,47,99/111]);
  assert.deepEqual(narrow.offset,{x:40.5*narrow.scale,y:-20.25*narrow.scale});
  const taller=boardPngFrame(bounds,{axis:"height",pixels:731},"paper",50);
  assert.deepEqual([taller.width,taller.height,taller.scale],[1015,731,731/152]);
  assert.equal(boardPngFrame(bounds,{axis:"height",pixels:731},"paper",12).height,731);
  const blank=boardPngFrame(undefined,{axis:"width",pixels:640});
  assert.deepEqual([blank.width,blank.height],[640,480]);
});

test("large exports keep the requested pixel count while previews stay small",()=>{
  const frame=boardPngFrame({min:{x:0,y:0},max:{x:10058,y:7021}},4);
  assert.ok(pngFits(frame)&&tilePng(frame));
  const preview=previewPngFrame(frame);
  assert.equal(preview.width,1200);
  assert.ok(preview.height<=900&&!tilePng(preview));
  assert.equal(preview.offset.x,24*preview.scale);
  assert.deepEqual([frame.width,frame.height],[40424,28276]);
  assert.ok(!pngFits({...frame,width:60000}));
  assert.ok(pngFits({...frame,width:131072,height:1}));
  for(const width of [NaN,Infinity,-1,0,1.25,131073])assert.ok(!pngFits({...frame,width,height:1}));
  assert.ok(!tilePng({...frame,width:4096,height:4096}));
  assert.ok(tilePng({...frame,width:4097,height:4096}));
});

test("fitting the long edge respects both pixel limits after rounding, including older browsers",()=>{
  for(const max of [{x:80000,y:78031},{x:880,y:600000},{x:1,y:31}])for(const canTile of [true,false]){
    const bounds={min:{x:-12,y:30},max};
    const size=fitPngSize(bounds,24,canTile);
    const fits=(pixels:number)=>{
      const frame=boardPngFrame(bounds,{...size,pixels});
      return pngFits(frame)&&(canTile||!tilePng(frame));
    };
    assert.ok(fits(size.pixels));
    assert.ok(!fits(size.pixels+1));
  }
});

test("PNG strips form one complete zlib stream with verified CRCs and unpremultiplied RGBA",async()=>{
  const width=111,height=2100,starts:number[]=[],progress:number[]=[];
  const expected=Buffer.alloc(width*height*4);
  for(let i=0;i<expected.length;i++)expected[i]=(i*73+(i>>6))&255;
  const png=await encodePngStrips(width,height,async({y,rows,stride,bytes})=>{
    starts.push(y);
    for(let i=0;i<rows;i++)bytes.set(expected.subarray((y+i)*width*4,(y+i+1)*width*4),i*stride+1);
  },new AbortController().signal,n=>progress.push(n),10_000_000);
  assert.equal(png.type,"image/png");
  assert.deepEqual(starts,[0,1024,2048]);assert.equal(progress.at(-1),1);
  const data=Buffer.from(await png.arrayBuffer()),compressed:Buffer[]=[];
  assert.equal(data.subarray(0,8).toString("hex"),"89504e470d0a1a0a");
  let end=8;
  while(end<data.length){
    const n=data.readUInt32BE(end),type=data.toString("ascii",end+4,end+8);
    const bytes=data.subarray(end+8,end+8+n);
    assert.equal(crc32(data.subarray(end+4,end+8+n)),data.readUInt32BE(end+8+n));
    if(type==="IHDR"){
      assert.equal(end,8);
      assert.deepEqual([bytes.readUInt32BE(),bytes.readUInt32BE(4),...bytes.subarray(8)],[width,height,8,6,0,0,0]);
    }else if(type==="IDAT")compressed.push(bytes);
    else{assert.equal(type,"IEND");assert.equal(data.length,end+12);}
    end+=12+n;
  }
  assert.equal(data.toString("ascii",end-8,end-4),"IEND");
  const raw=inflateSync(Buffer.concat(compressed)),stride=1+4*width;
  assert.equal(raw.length,height*stride);
  for(let y=0;y<height;y++){
    const offset=y*stride;
    assert.ok([0,2].includes(raw[offset]));
    if(raw[offset]===2)for(let i=1;i<stride;i++)raw[offset+i]+=raw[offset+i-stride];
    assert.deepEqual(raw.subarray(offset+1,offset+stride),expected.subarray(y*width*4,(y+1)*width*4));
  }
});

test("stop and encoded size limits reject the job without publishing a partial PNG",async()=>{
  const stop=new AbortController();
  let paints=0;
  await assert.rejects(encodePngStrips(1,4096,async()=>{paints++;},stop.signal,()=>stop.abort(),10000),{name:"AbortError"});
  assert.equal(paints,1);
  await assert.rejects(encodePngStrips(32,32,async()=>{},new AbortController().signal,()=>{},46),/PNG_SIZE/);
});
