// Use the production offline editor, including the same file menu and shortcuts.
import {readFile,mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {preview} from "../ai/files.mjs";

const board=await readFile("docs/fixtures/Book-Swap.mgcanvas","utf8");
const dir=resolve("dist/qa/print-preview");
await mkdir(dir,{recursive:true});
await writeFile(resolve(dir,"preview.html"),await preview(board));
console.log(resolve(dir,"preview.html"));
