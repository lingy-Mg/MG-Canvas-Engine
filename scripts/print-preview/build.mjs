// Use the production offline editor, including the same file menu and shortcuts.
import {readFile,mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {preview} from "../ai/files.mjs";

const board=await readFile("docs/fixtures/Book-Swap.mgcanvas","utf8");
const dir=resolve("dist/qa/print-preview");
await mkdir(dir,{recursive:true});
await writeFile(resolve(dir,"preview.html"),await preview(board));
const mixed=JSON.parse(board);
mixed.assets=[{id:"banner",mime:"image/png",pixelWidth:1120,pixelHeight:300,
  base64:await readFile("docs/images/map-it-out.png","base64")}];
mixed.objects.push({id:"logo",kind:"image",assetId:"banner",at:{x:252,y:514},width:448,height:120});
const data=JSON.stringify(mixed);
await writeFile(resolve(dir,"mixed.mgcanvas"),data);
await writeFile(resolve(dir,"mixed.html"),await preview(data));
console.log(resolve(dir,"preview.html"));
