import assert from "node:assert/strict";
import {test} from "node:test";
import {demo} from "../app/demo.ts";
import {assertDocument,type CardObject} from "../core/document.ts";
import {cardBlocks,cardLayout,newCard} from "../features/card-content.ts";
import {cardPatches,commitResources} from "../features/card-resources.ts";
import {mediaRefs,noteTargets,mediaResolver} from "../features/markdown-media.ts";
import {AssetVault} from "../features/image-assets.ts";
import {captureClipboard,pasteClipboard,encodeClipboard,decodeClipboard} from "../features/clipboard.ts";
import {encodeProject,decodeProject} from "../platform/project.ts";
import {encodeBoardMarkdown} from "../platform/board-markdown.ts";
import {EditorSession} from "../session/editor.ts";
import {buildScene} from "../scene/board.ts";
import {readNoteMedia} from "../obsidian-plugin/src/note-media.ts";
import {png} from "./fixtures/images.ts";

const source="前文\n![[素材/图.png|80x70]]\n中间 ![图](素材/%E5%9B%BE.png) 后文\n[值班表](<a b.pdf>)\n![[a b.pdf#page=2|文档]]\n末行";
const image=new Uint8Array(Buffer.from(png,"base64")),pdf=new TextEncoder().encode("PDF bytes");
const files=[{path:"素材/图.png",name:"图.png",bytes:image},{path:"a b.pdf",name:"a b.pdf",bytes:pdf}];
function fixture(){
  const editor=new EditorSession(demo),vault=new AssetVault(),card=newCard("markdown",{x:10,y:12},source);
  assert(commitResources(editor,vault,card,files,editor.generation));
  return {editor,vault,card:editor.doc.objects[card.id] as CardObject};
}

test("document references use authored offsets and ignore examples, remote and absolute paths",()=>{
  const s=source+"\n~~~\n![[example.pdf]]\n~~~\n"+String.fromCharCode(96)+"![x](a.png)"+String.fromCharCode(96)+
    "\n![x](https://example.org/i.png)\n[doc](file:///a.pdf)\n![x](/abs.png)\n[link](C:/test.pdf)";
  const refs=mediaRefs(s,cardBlocks(s));
  assert.deepEqual(refs.map(r=>r.path),["素材/图.png","素材/图.png","a b.pdf","a b.pdf"]);
  assert.deepEqual(noteTargets(s),["素材/图.png","a b.pdf"]);
  assert.equal(s.slice(refs[1].from,refs[1].to),"![图](素材/%E5%9B%BE.png)");
  const paths=[{path:"笔记/图.png"},{path:"素材/图.png"}];
  assert.equal(mediaResolver(paths,"笔记/原稿.md")("图.png"),paths[0]);
  assert.equal(mediaResolver(paths,"原稿.md")("图.png"),undefined);
  assert.equal(mediaResolver(paths,"笔记/原稿.md")("../素材/图.png"),paths[1]);
  const ref="![照片][图]\n\n[图]: a.png";
  assert.equal(mediaRefs(ref,cardBlocks(ref))[0].path,"a.png");
});

test("import is atomic, shared bytes survive save, cross-board paste, removal and undo",()=>{
  const {editor,vault,card}=fixture();
  assert.equal(Object.keys(editor.doc.assets).length,2);
  assert.equal(card.content.media?.length,2);
  const reopened=decodeProject(encodeProject(editor.doc,vault));
  assert.deepEqual(reopened.document.objects[card.id],card);
  assert.deepEqual(reopened.assets.map(a=>a.bytes),[image,pdf]);
  assert.throws(()=>assertDocument({...editor.doc,assets:{}}));
  const fragment=decodeClipboard(encodeClipboard(captureClipboard(editor.doc,[card.id],vault)!))!;
  assert.equal(fragment.assets.length,2);
  const dest=new EditorSession(demo),other=new AssetVault();
  assert(pasteClipboard(dest,other,fragment,{delta:{x:10,y:10}}));
  const pasted=dest.doc.objects[dest.selection!] as CardObject;
  for(const m of pasted.content.media!)assert.deepEqual(other.get(m.assetId)!.bytes,m.width?image:pdf);
  const edited={...card,label:"仅保留 ![[素材/图.png]]"};
  assert(editor.commitEdit({label:"修改",patches:cardPatches(editor,edited,vault)},editor.generation,[card.id]));
  assert.equal(Object.keys(editor.doc.assets).length,1);
  editor.undo();assert.equal(Object.keys(editor.doc.assets).length,2);
  editor.undo();assert.equal(Object.keys(editor.doc.assets).length,0);
  editor.redo();assert.equal(Object.keys(editor.doc.assets).length,2);
});

test("scene and Markdown exports preserve mixed image positions without leaking attachment bytes",()=>{
  const {editor,vault,card}=fixture();
  const layout=cardLayout(card),[first,second]=layout.media!;
  assert.equal(first.width,80);assert.equal(first.height,50);
  assert(first.y+first.height<second.y);
  assert(layout.glyphs.find(g=>g.text==="后文")!.baseline>second.y+second.height);
  assert.equal(layout.media!.filter(m=>!m.image).length,2);
  const group=buildScene(editor.doc,undefined,[card.id])[0];
  assert.equal(group.items.filter(item=>item.kind==="image").length,2);
  const out=encodeBoardMarkdown(editor.doc,"图文",{images:vault.capture(editor.doc)});
  assert.equal(out.split("data:image/png;base64,").length,2);
  assert(!out.includes(Buffer.from(pdf).toString("base64")));
  assert(out.includes("a b.pdf"));
});

test("Obsidian resolves attachment names in the source note's vault",async()=>{
  const note={path:"笔记/文.md",extension:"md",stat:{size:140}},asset={path:"附件/a b.pdf",name:"a b.pdf",extension:"pdf",stat:{size:pdf.length}};
  const link=note.path,api={vault:{getFileByPath:(path:string)=>path===link?note:asset,
    cachedRead:async()=>"![[a b.pdf#page=2]]",readBinary:async()=>pdf.slice().buffer},
    metadataCache:{getFirstLinkpathDest:(path:string,origin:string)=>path==="a b.pdf"&&origin===link?asset:null}};
  const result=await readNoteMedia(api as unknown as Parameters<typeof readNoteMedia>[0],link);
  assert.equal(result?.files[0].name,asset.name);
  assert.deepEqual(new Uint8Array(result!.files[0].data),pdf);
});
