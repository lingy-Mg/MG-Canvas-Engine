// Use the production offline editor, including the same file menu and shortcuts.
import {readFile,mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {preview} from "../ai/files.mjs";
import {controls} from "../../core/interactions.ts";
import {newComponent,presets} from "../../features/components.ts";
import {fromLibrary,library} from "../../features/component-library.ts";

const board=await readFile("docs/fixtures/Book-Swap.mgcanvas","utf8");
const dir=resolve("dist/qa/print-preview");
await mkdir(dir,{recursive:true});
await writeFile(resolve(dir,"preview.html"),await preview(board));
const mixed=JSON.parse(board);
mixed.assets=[{id:"banner",mime:"image/png",pixelWidth:1120,pixelHeight:300,
  base64:await readFile("docs/images/map-it-out.png","base64")}];
// Keep the test bitmap across a page seam in both orientations of the current practice board.
mixed.objects.push({id:"logo",kind:"image",assetId:"banner",at:{x:224,y:514},width:448,height:120});
const data=JSON.stringify(mixed);
await writeFile(resolve(dir,"mixed.mgcanvas"),data);
await writeFile(resolve(dir,"mixed.html"),await preview(data));
// Use the production presets and exercise each static control projection.
const objects=controls.map((kind,i)=>{
  const at={x:40+i%4*400,y:90+Math.floor(i/4)*126},id="control-"+kind;
  const item=newComponent(Object.hasOwn(presets,kind)?kind:"button",id,at);
  if(kind==="hotspot"||kind==="variable"){
    item.interaction={kind,version:1,value:"12"};item.label=kind==="hotspot"?"热点":"变量";
  }
  return {...item,strokeWidth:2,labelFontSize:16};
});
objects.unshift({kind:"section",id:"panel",title:"控件打印检查",description:"保留控件位置和当前值",
  at:{x:0,y:0},width:1620,height:762});
await writeFile(resolve(dir,"controls.mgcanvas"),JSON.stringify({
  format:"mg-canvas.project",version:3,id:"controls",title:"控件打印检查",objects
}));
const variants=library.map((entry,i)=>fromLibrary(entry,"variant-"+i,{x:i%10*450,y:Math.floor(i/10)*230}));
await writeFile(resolve(dir,"control-styles.mgcanvas"),JSON.stringify({
  format:"mg-canvas.project",version:3,id:"control-styles",title:"可编程控件样式",objects:variants
}));
console.log(resolve(dir,"preview.html"));
