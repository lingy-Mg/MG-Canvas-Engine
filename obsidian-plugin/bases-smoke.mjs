import assert from "node:assert/strict";
import {blankBoard} from "../platform/project-format.ts";
import {indexMarkdown} from "./index-note.ts";
import {boardBaseType} from "./src/bases-model.ts";

/** Called only from smoke.mjs in its disposable profile. The generated Base
 * exercises the command. A separate query verifies native grouping and sort. */
export async function checkBases(page) {
  const supported=await page.evaluate(()=>typeof window.app.plugins.plugins["map-it-out"].registerBasesView==="function");
  if (!supported) {
    console.log("Skipping Bases on a host without the public view API");
    return;
  }
  const folder="Board Bases QA";
  const a=folder+"/A.mgcanvas",b=folder+"/B.mgcanvas",index=folder+"/A index.md",base=folder+"/Query.base";
  const files=[
    ...[a,b,folder+"/Excluded.mgcanvas"].map(path=>[path,new TextDecoder().decode(blankBoard(path))]),
    [index,indexMarkdown(a,{documentId:"test",fields:[],references:[],tags:[],objects:0,tasks:0,completed:0},()=>undefined)],
    [folder+"/Unrelated.md","Unrelated note"],
  ];
  await page.evaluate(async({folder,files})=>{
    const {vault}=window.app;
    await vault.createFolder(folder);
    for (const [path,data] of files) await vault.create(path,data);
  },{folder,files});
  await page.waitForFunction(path=>{
    const {vault,metadataCache}=window.app;
    return metadataCache.getFileCache(vault.getFileByPath(path))?.frontmatter?.["mgcanvas-index"]===true;
  },index);
  const created=await page.evaluate(()=>window.app.commands.executeCommandById("map-it-out:new-board-base"));
  assert(created,"Expected the new board Base command with the Bases core plugin enabled");
  const active=page.locator(".workspace-leaf.mod-active .mgc-bases");
  await active.locator(".mgc-base-card").first().waitFor();
  assert.match(await page.evaluate(()=>window.app.workspace.getActiveFile().path),/画板库( \d+)?\.base$/u);
  const query=`filters:
  and:
    - 'file.inFolder("${folder}")'
    - 'file.path != "${folder}/Excluded.mgcanvas"'
formulas:
  checked: 'file.size + 1'
properties:
  formula.checked:
    displayName: 核验公式
views:
  - type: ${boardBaseType}
    name: Boards
    groupBy:
      property: file.ext
      direction: ASC
    sort:
      - property: file.name
        direction: DESC
    order:
      - file.name
      - formula.checked
      - note.mgcanvas-objects
`;
  await page.evaluate(async({base,query})=>{
    const {vault,workspace}=window.app;
    await workspace.getLeaf("tab").openFile(await vault.create(base,query));
  },{base,query});
  const card=path=>active.locator('.mgc-base-card[data-path="'+path+'"]');
  await card(index).waitFor();
  assert.equal(await active.locator(".mgc-base-heading").count(),2);
  assert.deepEqual(await active.locator(".mgc-base-card").evaluateAll(cards=>cards.map(c=>c.dataset.path)),[index,b,a]);
  assert.match(await card(index).innerText(),/核验公式/u);
  assert.equal(await active.locator("iframe").count(),0);
  await active.screenshot({path:"dist/qa/obsidian/bases.png"});
  await card(index).getByRole("button",{name:"预览画板"}).click();
  const preview=page.locator(".mgc-base-preview");
  await preview.frameLocator("iframe").locator("#canvas").waitFor();
  assert.equal(await preview.locator("iframe").count(),1);
  await preview.locator(".mg-board-open").click();
  await page.waitForFunction(path=>window.app.workspace.getActiveFile()?.path===path,a);
  await preview.waitFor({state:"detached"});
  await page.evaluate(path=>{
    const {workspace}=window.app;
    workspace.iterateAllLeaves(leaf=>{
      if (leaf.view.file?.path===path) workspace.setActiveLeaf(leaf,{focus:true});
    });
  },base);
  await card(b).locator(".mgc-base-main").click();
  await page.waitForFunction(path=>window.app.workspace.getActiveFile()?.path===path,b);
  console.log("Native Bases filtering, groups, sort, formulas, lazy preview and source navigation passed");
}
