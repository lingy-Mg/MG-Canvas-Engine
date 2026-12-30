import assert from "node:assert/strict";
import {test} from "node:test";
import {demo} from "../app/demo.ts";
import {cardInk,cardLayout,cardOffsetAt,newCard,type CardGlyphs} from "../features/card-content.ts";
import {excerptLabel} from "../platform/obsidian/note-card.ts";
import {wikiLinks} from "../platform/obsidian/board-links.ts";
import {buildScene} from "../scene/board.ts";
import {CanvasView} from "../renderers/canvas2d/canvas.ts";
import {notePalette} from "../renderers/canvas2d/note-card.ts";
import {renderSceneSvg} from "../renderers/mindmap-svg.ts";

const point=(g:CardGlyphs)=>({x:g.x+g.width/2,y:g.baseline-g.size*.34});
const cardFor=(body:string,width=310,fill?:string)=>
  newCard("markdown",{x:0,y:0},excerptLabel("[[书架/换书规则.md]]",body),fill,width);

test("one callout surrounds the wrapped title and every quoted body row, preserving authored headings and link offsets",()=>{
  const text=["# 换书规则","> [!example]- **今日推荐**","> 一起阅读本周推荐的书籍，交换收藏的书签，记录下次阅读计划。",
    ">"," > - [x] 核对 [[书屋/书名#登记|登记信息]]","> [!TIP]","集合","> **16:30** 结束"].join("\n");
  const card=cardFor(text,248),{glyphs,bands,blocks,height}=cardLayout(card);
  const boxes=bands.filter(b=>b.kind==="callout");
  assert.deepEqual(boxes.map(b=>b.accent),["example","tip"]);
  const [box,next]=boxes;
  assert(box.radius>0&&box.x>0&&box.width+2*box.x===card.width);
  assert.equal(box.y+box.height,next.y);
  assert.equal(box.y,blocks.find(b=>b.start===card.label.indexOf("> [!example]"))!.top);
  assert(height<=card.height);
  const body=glyphs.filter(g=>g.at>=card.label.indexOf("一起")&&g.at<card.label.indexOf("。\n>"));
  assert(body.length>=2&&body.every(g=>g.x===body[0].x));
  const title=glyphs.find(g=>g.text==="今日推荐")!;
  assert(title.font.includes("700")&&title.accent==="example");
  assert(glyphs.some(g=>g.symbol==="example"&&g.x<title.x));
  assert(glyphs.some(g=>g.text==="提示"&&g.fixedOffset&&g.accent==="tip"));
  assert(bands.some(b=>b.kind==="quote"&&b.accent&&b.y===blocks.find(b=>b.start===card.label.indexOf("> **16"))?.top));
  assert.equal(glyphs.filter(g=>g.text==="换书规则").length,2);
  assert.equal(glyphs.find(g=>g.text==="换书规则")!.at,card.label.indexOf("换书规则",card.label.indexOf("\n\n")));
  assert(glyphs.map(g=>g.text).join("").endsWith("来源 · 换书规则"));
  for(const g of glyphs.filter(g=>g.link)){
    assert.equal(g.accent,"link");
    assert.equal(card.label.slice(g.at,g.at+g.text.length),g.text);
    const at=cardOffsetAt(card,point(g),true);
    assert.notEqual(at,undefined);
    assert.equal(wikiLinks(card.label,at).next().value,g.link);
    if(g.link==="书屋/书名#登记"){
      assert(g.strike&&g.baseline<box.y+box.height);
      assert.equal(g.text,"登记信息");
    }
  }
});

test("legacy and Markdown tasks share icons and source positions; untyped quotes never become callouts",()=>{
  const text=["- [x] 登记","- [ ] 归还","☑ 分类","☐ 领取","1. ☑ 步骤","> 今日推荐","> ☑ 结束",
    "[x](X.md)","~~~","> [!warning] 示例","☑ 代码","~~~"].join("\n");
  for(const align of ["left","center","right"] as const){
    const original=cardFor(text);
    const card={...original,content:{...original.content,align}};
    const {glyphs,bands}=cardLayout(card);
    assert(!bands.some(b=>b.kind==="callout"));
    const icons=glyphs.filter(g=>g.symbol);
    assert.deepEqual(icons.map(g=>g.symbol),["checked","unchecked","checked","unchecked","checked","checked"]);
    for(const [i,word] of ["登记","归还","分类","领取","步骤","结束"].entries()){
      const icon=icons[i],label=glyphs.find(g=>g.text===word)!;
      assert(icon.x+icon.width<label.x&&icon.baseline===label.baseline);
      assert.equal(Boolean(label.strike),icon.symbol==="checked");
      assert.equal(cardOffsetAt(card,point(icon),true),icon.at);
      assert.match(card.label[icon.at],/[\[☑☐]/);
    }
    assert.equal(glyphs.find(g=>g.text==="x")?.link,"X.md");
    assert(!glyphs.find(g=>g.text==="代码")?.strike);
  }
  const regular=cardLayout(newCard("markdown",{x:0,y:0},"### 其他\n\n> [!example] 标题\n> 正文\n- [x] 完成"));
  assert(!regular.hasNote&&!regular.glyphs.some(g=>g.symbol||g.accent||g.strike));
});

test("nested numbered tasks fit beside checkboxes on narrow note cards",()=>{
  const card=cardFor("> [!example] 推荐\n>       12. [x] 归还",160);
  const {glyphs}=cardLayout(card);
  const number=glyphs.find(g=>g.text==="12.")!,task=glyphs.find(g=>g.symbol==="checked")!;
  assert(number.x+number.width<task.x);
  assert.equal(cardOffsetAt(card,point(number),true),card.label.indexOf("12."));
  assert.equal(cardOffsetAt(card,point(task),true),card.label.indexOf("[x]"));
});

test("a legacy note uses its original padding before the projected paper grows to include the source",()=>{
  const source=cardFor("# 换书规则\n## 开市\n> [!example] 今日推荐\n> 新书\n> 交换\n> 积分\n> 编辑");
  const layout=cardLayout(source);
  assert.equal(layout.glyphs.find(g=>g.text==="换书规则")?.size,source.content.fontSize*1.6);
  assert.equal(layout.glyphs.find(g=>g.text==="开市")?.size,source.content.fontSize*1.4);
  const projected=(height:number)=>{
    const old={...source,height};
    const [group]=buildScene({...demo,order:[old.id],objects:{[old.id]:old}});
    const text=group.items.find(g=>g.kind==="cardText");
    assert(text?.kind==="cardText");
    assert.equal(old.height,height);
    assert.deepEqual(text.box.at,old.at);
    assert.equal(text.box.width,old.width);
    return text.box.height;
  };
  const required=layout.blocks.at(-1)!.bottom;
  assert.equal(projected(layout.height-4),layout.height-4);
  assert.equal(projected(layout.height+12),layout.height+12);
  const raised=projected(Math.floor(required-10));
  assert(raised>=required&&raised<layout.height);
});

test("Canvas and SVG paint the same note accents, task boxes and underline on light and dark paper",t=>{
  const old=Object.getOwnPropertyDescriptor(globalThis,"document");
  t.after(()=>{if(old)Object.defineProperty(globalThis,"document",old);else Reflect.deleteProperty(globalThis,"document");});
  for(const fill of ["#ffffff","#131522"]){
    const inkByWord=new Map<string,string>(),rects:{ink:string;top:number}[]=[],fills:string[]=[],strokes:string[]=[];
    const state={fillStyle:"",strokeStyle:"",globalAlpha:1,font:"",
      measureText:(s:string)=>({width:[...s].length*9}),
      fillText(s:string){inkByWord.set(s,this.fillStyle);},
      stroke(){strokes.push(this.strokeStyle);},
      fill(){fills.push(this.fillStyle);},
      fillRect(_x:number,top:number){rects.push({top,ink:this.fillStyle});},
    };
    const ctx=new Proxy(state,{get:(target,key)=>Reflect.get(target,key)??(()=>{})});
    const canvas={getContext:()=>ctx} as unknown as HTMLCanvasElement;
    Object.defineProperty(globalThis,"document",{configurable:true,value:{createElement:()=>canvas}});
    const card=cardFor("> [!example] 推荐\n> 正文\n- [x] 完成\n☐ 等待\n[[书名|书单]]",380,fill);
    const scene=buildScene({...demo,order:[card.id],objects:{[card.id]:card}});
    const view=new CanvasView(canvas);
    view.size(720,800,1);view.draw(scene,{zoom:1,offset:{x:20,y:20}},[]);
    const ink=cardInk(card,"light"),palette=notePalette(ink);
    assert(fills.includes(palette.example)&&fills.includes("#8459dc"));
    assert(strokes.includes("#ffffff")&&strokes.includes(palette.quote));
    assert.equal(inkByWord.get("推荐"),palette.example);
    assert.equal(inkByWord.get("正文"),ink);
    assert.equal(inkByWord.get("书单"),palette.link);
    assert(!inkByWord.has("☐")&&!inkByWord.has("☑"));
    const {glyphs}=cardLayout(card),done=glyphs.find(g=>g.text==="完成")!,link=glyphs.find(g=>g.text==="书单")!;
    assert(rects.some(r=>r.top===done.baseline-done.size*.32));
    assert(rects.some(r=>r.top===link.baseline+1&&r.ink===palette.link));
    const svg=renderSceneSvg(scene,"笔记",0,0,720,800);
    assert(svg.includes(palette.example)&&svg.includes("#8459dc")&&svg.includes("<polyline"));
    assert(!svg.includes("☑")&&!svg.includes("☐"));
  }
});
