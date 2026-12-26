import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { previewFile } from "./release.mjs";

const file=process.argv[2]??"dist/"+previewFile;
const html=readFileSync(file,"utf8");
const bundle=readFileSync("dist/app/main.js","utf8");
assert(!bundle.includes("desktop_writing")&&!html.includes("desktop_writing"));
const css=readFileSync("dist/app/style.css","utf8");
assert(bundle.includes('import("./latex/latex.js")'));
assert(readFileSync("dist/app/latex/latex.js","utf8").includes("loadTypesetter"));
const map=JSON.parse(html.match(/<script type="importmap">([^<]+)<\/script>/)[1]);
assert(map.imports["./latex/latex.js"].startsWith("data:text/javascript;base64,"));
assert(bundle.includes('import("./interactions.js")'));
assert(bundle.includes('import("./avoidance.js")'));
assert(bundle.includes('import("./layout-editor.js")'));
assert.equal(map.imports["./layout-editor.js"],"data:text/javascript;base64,"+readFileSync("dist/app/layout-editor.js").toString("base64"));
assert(html.includes('<style id="mgcanvas-layout-editor">'+readFileSync("app/layout-editor.css","utf8")+'</style>'));
for(const style of ["desktop-layout","desktop-panels","settings"])assert(css.includes(readFileSync("app/"+style+".css","utf8")));
for(const [pack,fonts] of Object.entries({
  handwriting:{chinese:"Notes",journal:"Journal"},fineline:{chinese:"Fineline"},manuscript:{chinese:"Brush",script:"Script"}
})){
  assert(bundle.includes(`import("./${pack}.js")`));
  const data=html.split(`<script type="application/json" id="mgcanvas-${pack}">`)[1].split("</script>")[0];
  const writing=JSON.parse(data);
  assert.equal(readFileSync("dist/app/"+pack+".js","utf8"),"export default "+data+";");
  for(const [key,file] of Object.entries({...fonts,draft:"Draft"})){
    const font=readFileSync("assets/handwriting/"+file+".woff2");
    assert.equal(font.toString("ascii",0,4),"wOF2");
    assert.equal(writing[key],font.toString("base64"));
    assert(!bundle.includes(writing[key].slice(0,150)));
  }
  assert.match(writing.license,/SIL OPEN FONT LICENSE/);
}
assert(!bundle.includes('import("./english.js")'));
assert(!Object.hasOwn(map.imports,"./english.js"));
assert.equal(map.imports["./avoidance.js"],"data:text/javascript;base64,"+readFileSync("dist/app/avoidance.js").toString("base64"));
const atomicLoader=map.imports["./atomic-markdown.js"];
assert(bundle.includes('import("./atomic-markdown.js")')&&!bundle.includes("cm-atomic-table"));
assert(atomicLoader.length<4096);
for(const name of ["mountMarkdown","mountPlainText"])assert(Buffer.from(atomicLoader.split(",")[1],"base64").toString().includes(name));
assert.equal(html.match(/<script type="application\/octet-stream" id="mgcanvas-atomic">\n([\s\S]*?)\n<\/script>/)?.[1],
  readFileSync("dist/app/atomic-markdown.js","utf8"));
const interactionLoader=map.imports["./interactions.js"];
assert(interactionLoader.startsWith("data:text/javascript;base64,")&&interactionLoader.length<4096);
assert.match(Buffer.from(interactionLoader.split(",")[1],"base64").toString(),/URL\.revokeObjectURL/);
assert.equal(html.match(/<script type="application\/octet-stream" id="mgcanvas-interactions">\n([\s\S]*?)\n<\/script>/)?.[1],
  readFileSync("dist/app/interactions.js","utf8"));
assert.equal(html.match(/<script type="module" data-mgcanvas-editor>\n([\s\S]*?)<\/script>/)?.[1],bundle);
assert.equal(html.match(/<style>\n([\s\S]*?)\n<\/style>/)?.[1],css);
assert(html.includes("<!-- mgcanvas-input -->"));
const brand=readFileSync("app/brand-icon.png");
assert.equal(brand.subarray(0,8).toString("hex"),"89504e470d0a1a0a");
assert.deepEqual(readFileSync("dist/app/brand-icon.png"),brand);
const mark=brand.toString("base64");
const inlineIcon=`<link rel="icon" type="image/png" href="data:image/png;base64,${mark}">`;
assert(html.includes(inlineIcon));
assert.doesNotMatch(html.replace(inlineIcon,""),/<script\b[^>]*\bsrc=|<link\b[^>]*\bhref=/i);
const index=readFileSync("dist/app/index.html","utf8");
const glyphs=readFileSync("app/glyphs.svg","utf8");
assert(index.includes(glyphs)&&html.includes(glyphs));
assert(!bundle.includes('<symbol id="glyph-'));
assert(index.includes('<link rel="icon" type="image/png" href="./brand-icon.png">'));
assert.match(index,/<script type="module" src="\.\/main\.js"><\/script>/);
assert.match(index,/<link rel="stylesheet" href="\.\/style\.css">/);
const png=readFileSync("dist/ai-render.html","utf8");
assert(png.includes("<!-- mgcanvas-input -->"));
assert.match(png,/<script type="module" data-mgcanvas-png-renderer>[^<]/);
assert.doesNotMatch(png,/<script\b[^>]*\bsrc=/i);
console.log("Offline preview and HTTP entry use the same local React and CSS bytes. The PNG renderer is self-contained.");
