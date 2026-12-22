import assert from "node:assert/strict";
import {test} from "node:test";
import {noteAnchor,noteBubbleSize,noteEditorPosition,noteOverlapsMindBranches,notePreviewPosition,placeNoteBubble} from "../app/element-note-bubbles.ts";
import type {DrawGroup} from "../scene/board.ts";
import {placeTopics} from "../scene/topic-placement.ts";

const measure=(text:string)=>[...text].length*12;
const viewport={left:0,top:0,right:360,bottom:240};

test("bubble previews display short notes and shorten long notes at a grapheme boundary",()=>{
  assert.equal(noteBubbleSize("请 复核",184,2,measure).text,"请 复核");
  const family="👨‍👩‍👧‍👦",note="材料已收到"+family+"请完成完整的验收检查并签字";
  const summary=noteBubbleSize(note,150,2,measure);
  assert.equal(summary.text.split("\n").length,2);
  assert(summary.text.includes(family));
  assert(summary.text.endsWith("…"));
  assert(!summary.text.includes("签字"));
});

test("one-line notes stay below the node, with an ellipsis for a second line or a long word",()=>{
  const size=noteBubbleSize("确认收件\r\n三天内回复",168,1,measure);
  assert.equal(size.text,"确认收件…");
  assert.equal(noteBubbleSize("确认收件",168,1,measure).text,"确认收件");
  assert.equal(noteBubbleSize("abcdefghijklmnop",108,1,measure).text,"abcdef…");
  const anchor={left:80,top:80,right:230,bottom:136};
  const placed=placeNoteBubble(anchor,viewport,[size],()=>false,"summary")!;
  assert.equal(placed.tail,"top");
  assert.equal(placed.area.left,anchor.left);
  assert(placed.area.top>anchor.bottom);
  assert.equal(placeNoteBubble(anchor,viewport,[size],area=>area.top>=anchor.bottom,"summary")?.tail,"left");
});

test("the card reserves space for its icon while both styles keep the same text column",()=>{
  const plain=noteBubbleSize("领券时请填写日期",168,1,measure,"margin");
  const card=noteBubbleSize("领券时请填写日期",194,1,measure,"card");
  assert.equal(plain.text,card.text);
  assert.equal(card.width-plain.width,26);
  assert.equal(card.height-plain.height,6);
});

test("editing keeps the preview origin as the owner moves and repositions only if blocked",()=>{
  const anchor={left:40,top:40,right:180,bottom:96};
  const area={left:40,top:107,right:165,bottom:153};
  const origin={anchor,area,tail:"top" as const};
  for(const width of [160,204,248]){
    const moved={left:52,top:30,right:192,bottom:86};
    assert.deepEqual(noteEditorPosition(moved,viewport,width,80,()=>false,origin),{left:52,top:97,tail:"top"});
  }
  const other=noteEditorPosition(anchor,viewport,160,80,box=>box.top>=anchor.bottom,origin);
  assert.equal(other.tail,"left");
  assert(other.left>anchor.right);
});

test("expanded notes cover the original hit area and stay clear of the dock at the viewport edge",()=>{
  const area={left:245,right:352,top:171,bottom:197},dock={left:15,right:345,top:204,bottom:236};
  const pos=notePreviewPosition(area,viewport,"top",204,150,[dock]);
  assert.equal(pos.left+area.left+204,viewport.right);
  assert.equal(pos.top+area.top+150,dock.top-2);
  const tight=notePreviewPosition(area,viewport,"right",204,150,[dock,{...dock,top:0,bottom:123}]);
  assert.equal(tight.left+area.left+204,area.right);
  assert.equal(tight.maxHeight,77);
  assert(tight.top<=0&&tight.top+tight.maxHeight>=area.bottom-area.top);
});

test("bubble placement changes sides to avoid a neighbor and remains in the viewport",()=>{
  const anchor={left:265,top:100,right:342,bottom:132},size=noteBubbleSize("待复核",184,2,measure);
  const result=placeNoteBubble(anchor,viewport,[size],area=>area.bottom<=100);
  assert(result);
  assert(result.area.right<=anchor.left);
  assert.equal(result.tail,"right");
  assert.equal(result.from.x,anchor.left);
  assert.equal(result.to.x,result.area.right);
});

test("inline editing follows a translated topic and uses clear space before covering a neighbor",()=>{
  const box={at:{x:20,y:10},width:60,height:28,rotation:0};
  const group=placeTopics({id:"map",topicCount:1,topicIds:["topic"],picks:[{shape:"rect",box}],items:[],
    bounds:{min:box.at,max:{x:80,y:38}}},{x:40,y:20});
  const anchor=noteAnchor(group,{zoom:2,offset:{x:-100,y:20}},"mindmap","topic");
  assert.deepEqual(anchor,{left:20,top:80,right:140,bottom:136});
  const spot=noteEditorPosition(anchor,viewport,192,90,area=>area.left>140);
  assert.equal(spot.tail,"top");
  assert(spot.top>anchor.bottom&&spot.top+90<=viewport.bottom);
  assert.equal(noteEditorPosition(anchor,viewport,192,90,area=>area.top>anchor.bottom).tail,"left");
  assert.equal(noteEditorPosition(anchor,viewport,192,90,()=>true).tail,"top");
});

test("the editor stays reachable when its owner fills or leaves the viewport",()=>{
  const frame={left:12,top:30,right:316,bottom:250};
  for(const anchor of [undefined,{left:-500,top:-50,right:700,bottom:340},{left:500,top:800,right:900,bottom:950}]){
    const pos=noteEditorPosition(anchor,frame,304,170,()=>false);
    assert.equal(pos.left,12);
    assert(pos.top>=30&&pos.top+170<=250);
    assert.equal(pos.tail,undefined);
  }
});

test("dense layout can fall back to a pin without crossing an occupied area",()=>{
  const anchor={left:24,top:24,right:60,bottom:52},pin={width:28,height:28,text:""};
  const result=placeNoteBubble(anchor,{left:0,top:0,right:110,bottom:72},[noteBubbleSize("完整备注",184,2,measure),pin],
    area=>area.left<67||area.right>100);
  assert(result);
  assert.equal(result.size,pin);
  assert.equal(placeNoteBubble(anchor,viewport,[pin],()=>true),undefined);
});

test("a note beside a translated mind map avoids the painted curve and its straight continuation",()=>{
  const from={x:10,y:135},entry={x:67,y:90},to={x:102,y:90};
  const local:DrawGroup={id:"map",topicCount:2,picks:[],bounds:{min:from,max:to},items:[{
    kind:"path",points:[from,entry,to],curved:true,color:"#123456",width:2,
    segments:[{from,to:entry,controls:{c1:{x:38,y:135},c2:{x:38,y:90}}},{from:entry,to}],
  }]};
  const group=placeTopics(local,{x:20,y:15});
  const anchor={left:122,top:90,right:195,bottom:120},frame={left:0,top:0,right:220,bottom:210};
  const size={width:90,height:44,text:"完整备注"};
  const hits=(area:typeof anchor)=>noteOverlapsMindBranches(group,{min:{x:area.left,y:area.top},max:{x:area.right,y:area.bottom}});
  const occupied=(area:typeof anchor)=>area.bottom<=anchor.top;
  const left=placeNoteBubble(anchor,frame,[size],occupied)!;
  assert.equal(left.tail,"right");
  assert(hits(left.area));
  assert(hits({left:111,top:104,right:118,bottom:106}));
  assert(!hits({left:91,top:123,right:113,bottom:133}));
  const clear=placeNoteBubble(anchor,frame,[size],area=>occupied(area)||hits(area));
  assert.equal(clear?.tail,"top");
});

test("a free spot is skipped when only the note leader would cross a branch",()=>{
  const anchor={left:122,top:90,right:195,bottom:120},frame={left:0,top:0,right:220,bottom:210};
  const size={width:90,height:44,text:"完整备注"},from={x:115,y:100},to={x:115,y:112};
  const group:DrawGroup={id:"map",topicCount:2,picks:[],bounds:{min:from,max:to},items:[{
    kind:"path",points:[from,to],segments:[{from,to,controls:{c1:from,c2:to}}],curved:true,color:"#123456",width:2,
  }]};
  const hits=(area:typeof anchor,curvesOnly=false)=>noteOverlapsMindBranches(group,
    {min:{x:area.left,y:area.top},max:{x:area.right,y:area.bottom}},curvesOnly);
  const blocked=(area:typeof anchor)=>area.bottom<=anchor.top||hits(area);
  assert.equal(placeNoteBubble(anchor,frame,[size],blocked)?.tail,"right");
  assert.equal(placeNoteBubble(anchor,frame,[size],(area,leader)=>blocked(area)||hits(leader,true))?.tail,"top");
});
