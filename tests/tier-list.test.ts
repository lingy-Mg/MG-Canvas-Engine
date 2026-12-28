import assert from "node:assert/strict";
import {test} from "node:test";
import {demo} from "../app/demo.ts";
import {validCardStyle} from "../core/card.ts";
import {assertDocument} from "../core/document.ts";
import {rescueDocument} from "../core/document-rescue.ts";
import {localToWorld} from "../core/geometry.ts";
import {newCard} from "../features/card-content.ts";
import {commitTierList} from "../features/card-resources.ts";
import {captureClipboard,decodeClipboard,encodeClipboard,pasteClipboard} from "../features/clipboard.ts";
import {AssetVault} from "../features/image-assets.ts";
import {placementBox} from "../features/placement.ts";
import {changeTierItems,isTierCard,moveTierItem,removeTier,tierDrop,tierHit,tierLayout,tierPreset,withRanking,type TierCard} from "../features/tier-list.ts";
import {encodeBoardMarkdown} from "../platform/board-markdown.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {encodeProjectArchive,readProjectArchive} from "../platform/project-archive.ts";
import {renderSceneSvg} from "../renderers/mindmap-svg.ts";
import {buildScene} from "../scene/board.ts";
import {resizeObject} from "../session/resize.ts";
import {EditorSession} from "../session/editor.ts";
import {png} from "./fixtures/images.ts";

const image={path:"photo",name:"雪.png",bytes:new Uint8Array(Buffer.from(png,"base64"))};
const pool={row:5,index:0},first={row:0,index:0};
function fixture(){
  const card=newCard("tier",{x:110,y:88});
  assert(isTierCard(card));
  const editor=new EditorSession(demo,{offset:{x:0,y:0},zoom:1}),vault=new AssetVault();
  assert(editor.commitEdit({label:"榜单",patches:[{op:"putObject",value:card}]},editor.generation,[card.id]));
  const current=()=>editor.doc.objects[card.id] as TierCard;
  return {editor,vault,current,card:current()};
}

test("five defaults, custom templates and removed tiers keep ranked and unranked items",()=>{
  const initial=tierPreset();
  assert.deepEqual(initial.tiers.map(t=>t.name),["夯","顶级","人上人","NPC","拉完了"]);
  const list=changeTierItems(initial,pool,["甲","乙","丙"].map(text=>({text})));
  const a=moveTierItem(list,pool,first);
  assert.equal(moveTierItem(a,first,{...first,index:1}),a);
  assert.equal(moveTierItem(a,first,{row:100,index:0}),a);
  const b=moveTierItem(a,pool,{...first,index:1});
  const ranked=moveTierItem(b,first,{...first,index:2});
  assert.deepEqual(ranked.tiers[0].items,[{text:"乙"},{text:"甲"}]);
  const letters=tierPreset(true,ranked);
  assert.deepEqual(letters.tiers.map(t=>t.name),["S","A","B","C","D"]);
  assert.deepEqual(letters.tiers[0].items,ranked.tiers[0].items);
  const fewer=removeTier(letters,0);
  assert.deepEqual(fewer.pool,[{text:"丙"},{text:"乙"},{text:"甲"}]);
  assert.deepEqual(tierPreset(false,{...initial,tiers:[...initial.tiers,letters.tiers[0]]}).pool,letters.tiers[0].items);
  assert.equal(initial.pool.length,0);
});

test("wrapped rows share coordinates for rendering, clicks and insertion before or after a rotated tile",()=>{
  const {card}=fixture();
  const base={...card,rotation:.53},n=tierLayout(base).columns;
  const ranked=withRanking(base,changeTierItems(base.content.ranking,first,Array.from({length:n+1},(_,i)=>({text:"项目"+i}))));
  assert(ranked.height>base.height);
  const grid=tierLayout(ranked),slot=grid.rows[0].slot(n);
  const at=(x:number,y:number)=>localToWorld({x,y},ranked);
  assert.deepEqual(tierHit(ranked,at(slot.x+8,slot.y+10)),{kind:"edit",slot:{row:0,index:n}});
  assert.deepEqual(tierDrop(ranked,at(slot.x+2,slot.y+10)),{row:0,index:n});
  assert.deepEqual(tierDrop(ranked,at(slot.x+slot.w-2,slot.y+10)),{row:0,index:n+1});
  assert.deepEqual(tierHit(ranked,at(grid.add.x+4,grid.add.y+5)),{kind:"add",row:5});
  assert.deepEqual(tierHit(ranked,at(30,slot.y+8)),{kind:"settings",row:0});
  assert.equal(tierDrop(ranked,at(-1,slot.y)),undefined);
  assert.equal(withRanking(ranked,card.content.ranking).height,base.height);
  const placement=placementBox("tier",{x:42,y:73},{offset:{x:0,y:0},zoom:1});
  assert.deepEqual(placement,{at:{x:42,y:73},width:card.width,height:card.height});
});

test("card resizing, individual and default image sizes flow together, including rotated drop targets",()=>{
  const {card,editor,vault,current}=fixture();
  const photos=[200,50,0,0,0,0,0].map(size=>({image:image.path,text:"",...(size?{size}:{})}));
  const list=changeTierItems({...card.content.ranking,imageSize:125},first,photos);
  assert(commitTierList(editor,vault,card,withRanking(card,list),[image],"调整大小"));
  const ranked=current(),layout=tierLayout(ranked),{slot}=layout.rows[0];
  assert(slot(0).h>slot(2).h&&slot(2).h>slot(1).h);
  assert(slot(1).x>=slot(0).x+slot(0).w);
  assert(slot(4).y>=slot(0).y+slot(0).h);
  assert.equal(tierPreset(true,list).imageSize,125);
  assert.equal(moveTierItem(list,first,pool).pool[0].size,200);
  assert.equal(removeTier(list,0).imageSize,125);
  assert(!validCardStyle({...ranked.content,ranking:{...list,imageSize:0}}));
  assert(!validCardStyle({...ranked.content,ranking:{...list,pool:[{...photos[0],size:201}]}}));
  assert(!validCardStyle({...ranked.content,ranking:{...list,pool:[{text:"无图",size:100}]}}));
  for(const dx of [-360,264]){
    const resized=resizeObject(ranked,"se",{x:dx,y:-226},false);
    assert(isTierCard(resized));
    assert.notEqual(resized.width,ranked.width);
    assert(resized.height<ranked.height);
    const tilted={...resized,rotation:.7},grid=tierLayout(tilted);
    for(const [i,photo] of photos.entries()){
      const r=grid.rows[0].slot(i),p=(offset:number)=>localToWorld({x:r.x+offset*r.w,y:r.y+r.h/2},tilted);
      assert(r.x+r.w<=grid.rows[0].box.x+grid.rows[0].box.w);
      assert(r.y+r.h<=grid.rows[0].box.y+grid.rows[0].box.h);
      assert.deepEqual(tierHit(tilted,p(.5)),{kind:"edit",slot:{row:0,index:i}});
      assert.deepEqual(tierDrop(tilted,p(.1)),{row:0,index:i});
      assert.deepEqual(tierDrop(tilted,p(.9)),{row:0,index:i+1});
      assert.equal(grid.rows[0].items[i].size,photo.size);
    }
  }
});

test("tier edits are atomic, including images, clipboard, three project formats, SVG and Markdown",async t=>{
  const {card,current,editor,vault}=fixture();
  const ranking=changeTierItems(card.content.ranking,first,[{text:"雪",image:image.path},{text:"雨"}]);
  assert(commitTierList(editor,vault,card,{...withRanking(card,ranking),label:"天气"},[image],"上榜"));
  const saved=current(),asset=saved.content.media![0].assetId;
  assertDocument(editor.doc);
  const zip=await encodeProjectArchive(editor.doc,vault);
  for(const project of [await readProjectArchive(zip),...(["legacy","editable"] as const).map(encoding=>
    decodeProject(encodeProject(editor.doc,vault,{encoding})))]){
    assert.deepEqual(project.document.objects[card.id],saved);
    assert.deepEqual(project.assets[0].bytes,image.bytes);
  }
  const scene=buildScene(editor.doc,undefined,[card.id]);
  assert(scene[0].items.some(i=>i.kind==="image"&&i.assetId===asset));
  const ctx={measureText:(text:string)=>({width:text.length*12})};
  Object.defineProperty(globalThis,"document",{configurable:true,value:{createElement:()=>({getContext:()=>ctx})}});
  t.after(()=>{Reflect.deleteProperty(globalThis,"document");});
  const svg=renderSceneSvg(scene,"榜单",0,0,900,700,()=>"data:image/png;base64,"+png);
  assert.match(svg,/天气/);assert.match(svg,/拉完了/);assert.doesNotMatch(svg,/添加项目|分档设置|添加文字或图片/);
  const markdown=encodeBoardMarkdown(editor.doc,"榜单",{images:vault.capture(editor.doc)});
  assert.match(markdown,/天气[\s\S]*夯.*雪.*雨/);assert.match(markdown,/data:image\/png;base64,/);
  const copy=decodeClipboard(encodeClipboard(captureClipboard(editor.doc,[saved.id],vault)!))!;
  const dest=new EditorSession(demo,editor.camera),other=new AssetVault();
  assert(pasteClipboard(dest,other,copy,{delta:{x:44,y:22}}));
  const pasted=dest.doc.objects[dest.selection!];assert(isTierCard(pasted));
  assert.deepEqual(pasted.content.ranking,ranking);
  assert.deepEqual(other.get(pasted.content.media![0].assetId)?.bytes,image.bytes);
  assert(commitTierList(editor,vault,saved,withRanking(saved,changeTierItems(ranking,first,[],first)),[],"删图"));
  assert(!editor.doc.assets[asset]&&!current().content.media);
  editor.undo();assert.deepEqual(current(),saved);assert(editor.doc.assets[asset]);
  editor.undo();assert.deepEqual(current(),card);
  editor.redo();assert.deepEqual(current(),saved);
  assert(!commitTierList(editor,vault,card,card,[],"过期"));
});

test("reject bad tiers, missing images and invalid imports without adding history or retaining partial files",()=>{
  const {card,current,editor,vault}=fixture();
  const {ranking}=card.content;
  const row=ranking.tiers[0];
  for(const tiers of [[],Array(13).fill(row),[{...row,name:" "}],[{...row,color:"bad"}],[{...row,items:[{text:""}]}],
    [{...row,items:[{text:"图",image:"unknown"}]}],[{...row,items:Array(257).fill({text:"a"})}]]){
    assert(!validCardStyle({...card.content,ranking:{tiers,pool:[]}}));
  }
  assert(!validCardStyle({...card.content,kind:"markdown"}));
  assert(!validCardStyle({kind:"tier",fontSize:16}));
  const history=editor.history;
  assert.throws(()=>commitTierList(editor,vault,card,card,[image,{...image,path:"bad",bytes:new Uint8Array()}],"批量导入"));
  assert.deepEqual(vault.assetIds(),[]);assert.equal(editor.history,history);assert.equal(current(),card);
  editor.setReadOnly(true);
  assert(!commitTierList(editor,vault,card,{...card,label:"禁止"},[],"只读"));
  assert.equal(current(),card);
});

test("pure pictures need no captions, fit their aspect ratio and keep their places in a recovery copy",()=>{
  const {card,editor,current,vault}=fixture();
  const list=changeTierItems(card.content.ranking,first,[{image:image.path,text:""},{text:"保留"}]);
  assert(commitTierList(editor,vault,card,withRanking(card,list),[image],"图片"));
  const item=current(),[group]=buildScene(editor.doc,undefined,[card.id]);
  const bitmap=group.items.find(p=>p.kind==="image");
  assert(bitmap?.kind==="image");
  assert(Math.abs(bitmap.box.width/bitmap.box.height-8/5)<1e-6);
  assert(!group.items.some(p=>p.kind==="text"&&p.text.includes(image.name)));
  const result=rescueDocument(editor.doc,new Set([item.content.media![0].assetId]));
  const rescued=result?.document.objects[card.id];assert(isTierCard(rescued));
  assert.deepEqual(rescued.content.ranking.tiers[0].items,[{text:"（图片缺失）"},{text:"保留"}]);
  assert(!rescued.content.media);
});
