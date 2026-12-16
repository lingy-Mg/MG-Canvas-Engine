/** Run with node scripts/bench-sharing.ts. Separate real CPU timings from the
 * deterministic, ordered-link simulation. Neither includes rendering or IPC. */
import assert from "node:assert/strict";
import {encodePointer} from "../app/share-presence.ts";
import type {BoardDocument} from "../core/document.ts";
import {AssetVault} from "../features/image-assets.ts";
import {compactChange,GuestBoard,HostBoard} from "../platform/shared-board.ts";
import type {Ack,Decision,Proposal} from "../platform/shared-board.ts";
import {EditorSession} from "../session/editor.ts";
import {largeBoard} from "../tests/fixtures/large-board.ts";

function session(doc:BoardDocument){
  const vault=new AssetVault();
  return {editor:new EditorSession(doc,{offset:{x:0,y:0},zoom:1}),vault:()=>vault};
}
function stats(samples:number[]){
  samples.sort((a,b)=>a-b);
  const percentile=(p:number)=>Number(samples[Math.ceil(p*samples.length)-1].toFixed(3));
  return {p50:percentile(.5),p95:percentile(.95)};
}
function move(editor:EditorSession,id:string,x:number){
  const node=editor.doc.objects[id];
  assert.equal(node.kind,"shape");
  assert.ok(editor.commitEdit({label:"move",patches:[{op:"putObject",value:{...node,at:{x,y:0}}}]},editor.generation));
}
function clients(objects:number,count:number,realtime:boolean){
  const {document}=largeBoard(objects),main=session(document),host=new HostBoard(main);
  const peers=Array.from({length:count},(_,index)=>{
    const board=session(document),id=index+1;
    return {editor:board.editor,id,guest:new GuestBoard(board,id,0,realtime)};
  });
  function verify(){
    for(const p of peers){
      assert.ok(!p.guest.waiting);
      assert.deepEqual(JSON.parse(JSON.stringify(p.editor.doc)),JSON.parse(JSON.stringify(main.editor.doc)));
    }
  }
  return {host,peers,verify};
}
function commit(host:HostBoard,author:number,edit:Proposal,realtime:boolean){
  const before=host.document,decision=host.receive(author,edit,realtime);
  assert.equal(decision.kind,"commit");
  const json=JSON.stringify(realtime?compactChange(before,decision):decision);
  const ack=realtime?JSON.stringify({kind:"ack",ticket:edit.ticket,seq:decision.seq}):json;
  return {json,ack};
}
function cpu(objects:number,realtime:boolean){
  const {host,peers,verify}=clients(objects,2,realtime);
  const [author,observer]=peers,times:number[]=[];
  for(let i=1;i<=24;i++){
    move(author.editor,"s-0",i);
    const start=performance.now();
    const edit=JSON.parse(JSON.stringify(author.guest.local()));
    const {json,ack}=commit(host,1,edit,realtime);
    author.guest.receive(JSON.parse(ack));observer.guest.receive(JSON.parse(json));
    if(i>4)times.push(performance.now()-start);
  }
  verify();
  return {objects,realtime,ms:stats(times)};
}

// Four authors, one observing guest, one host. Per-direction FIFO links with
// deterministic jitter and a brief stall. Credit superseding updates towards
// visibility only once the observer has actually integrated the newer state.
function simulate(rtt:number,jitter:number,mbps:number,realtime:boolean){
  const {host,peers,verify}=clients(20,5,realtime);
  const observer=peers.at(-1)!,authors=peers.slice(0,-1);
  const queue:{at:number;work:()=>void}[]=[];
  let now=0,bytes=0,proposals=0;
  const link=()=>{
    let serial=0,arrival=0,index=0;
    return (json:string,work:()=>void)=>{
      const size=Buffer.byteLength(json);
      bytes+=size;serial=Math.max(now,serial)+size*8/(1000*mbps);
      const delay=rtt/2+jitter*Math.sin(++index*13.7);
      arrival=Math.max(arrival,serial+delay+(jitter&&index===11?100:0));
      queue.push({at:arrival,work});
    };
  };
  const up=authors.map(link),down=peers.map(link),seen=authors.map(()=>0),delays:number[]=[];
  const start=(author:number,step:number)=>(step-1)*40+author*3;
  const send=(author:number,proposal?:Proposal)=>{
    if(!proposal)return;
    proposals++;
    const data=JSON.stringify(proposal);
    up[author](data,()=>{
      const {json,ack}=commit(host,author+1,JSON.parse(data),realtime);
      peers.forEach((peer,index)=>{
        const payload=index===author?ack:json;
        down[index](payload,()=>{
          const event:Decision|Ack=JSON.parse(payload);
          const {next,conflict}=peer.guest.receive(event);
          assert.ok(!conflict);
          if(peer===observer){
            const node=peer.editor.doc.objects["s-"+author];
            assert.equal(node.kind,"shape");
            while(seen[author]<node.at.x)delays.push(now-start(author,++seen[author]));
          }else send(index,next);
        });
      });
    });
  };
  for(let step=1;step<=32;step++)authors.forEach((peer,index)=>{
    queue.push({at:start(index,step),work:()=>{
      move(peer.editor,"s-"+index,step);
      send(index,peer.guest.local());
    }});
  });
  while(queue.length){
    queue.sort((a,b)=>a.at-b.at);
    const {at,work}=queue.shift()!;
    now=at;work();
  }
  verify();assert.equal(delays.length,32*authors.length);
  return {rtt,jitter,mbps,realtime,proposals,applicationBytes:bytes,visibleMs:stats(delays)};
}
const pen={action:"draw" as const,boxes:[],at:{x:342.78,y:199.36},
  stroke:Array.from({length:192},(_,i)=>({x:i*1.7,y:Math.sin(i*.12)*10+199.36}))};
console.log(JSON.stringify({
  node:process.version,
  previewBytes:{legacy:Buffer.byteLength(JSON.stringify({kind:"pointer",member:1,presence:pen})),
    realtime:Buffer.byteLength(encodePointer(1,pen))},
  measuredThreeClientCpu:[1500,10000].flatMap(size=>[false,true].map(mode=>cpu(size,mode))),
  simulatedSixClientNetwork:[[2,0,100],[80,10,8],[180,30,2]].flatMap(([rtt,jitter,mbps])=>
    [false,true].map(mode=>simulate(rtt,jitter,mbps,mode))),
},null,2));
