// Nested code is outside frontendDist. Build both slices even for a host-only
// debug build so the same bundles can be copied into a universal app.
import {execFileSync} from "node:child_process";
import {mkdir,readFile} from "node:fs/promises";

const version=(await readFile("src-tauri/Cargo.toml","utf8")).match(/^version = "([^"]+)"/m)[1];
const identifier="app.mgcanvas.desktop";
const plist=(file,values)=>execFileSync("/usr/bin/plutil",["-convert","xml1","-o",file,"-"],{input:JSON.stringify(values)});
const run=(command,...args)=>execFileSync(command,args,{stdio:"inherit"});
await mkdir("dist/macos",{recursive:true});
const entitlements="dist/macos/QuickLook.entitlements";
plist(entitlements,{"com.apple.security.app-sandbox":true,"com.apple.security.files.user-selected.read-only":true});

async function bundle(name,displayName,point,minimum,flags){
  const extension=!!point;
  const root="dist/macos/"+name+(extension?".appex":".app");
  await mkdir(root+"/Contents/MacOS",{recursive:true});
  const path=root+"/Contents/MacOS/"+name;
  const attributes={QLSupportedContentTypes:[identifier+".board"]};
  if(point==="preview")attributes.QLIsDataBasedPreview=true;
  if(point==="thumbnail")attributes.QLThumbnailMinimumDimension=0;
  plist(root+"/Contents/Info.plist",{
    CFBundleIdentifier:identifier+"."+name.toLowerCase(),
    CFBundleExecutable:name,CFBundleName:name,CFBundleDisplayName:displayName,
    CFBundlePackageType:extension?"XPC!":"APPL",CFBundleInfoDictionaryVersion:"6.0",
    CFBundleShortVersionString:version,CFBundleVersion:version,LSMinimumSystemVersion:minimum,
    ...(extension?{NSExtension:{
      NSExtensionPointIdentifier:"com.apple.quicklook."+point,
      NSExtensionPrincipalClass:name,NSExtensionAttributes:attributes,
    }}:{LSUIElement:true}),
  });
  run("xcrun","clang","-arch","arm64","-arch","x86_64","-fobjc-arc","-Os","-mmacosx-version-min="+minimum,
    "-framework","Foundation",...flags,...(extension?["-fapplication-extension","-Wl,-e,_NSExtensionMain",
      "-framework","ImageIO","-framework","CoreGraphics","src-tauri/macos/QuickLook.m"]:["src-tauri/macos/LoginItem.m"]),
    "-o",path);
  run("/usr/bin/codesign","--force","--sign",process.env.APPLE_SIGNING_IDENTITY||"-",
    ...(extension?["--entitlements",entitlements]:[]),root);
}

await bundle("MGLogin","图个明白 · Map It Out","","10.15",["-framework","AppKit"]);
await bundle("MGThumbnail","图个明白缩略图 · Map It Out Thumbnails","thumbnail","10.15",
  ["-DMG_THUMBNAIL","-framework","QuickLookThumbnailing"]);
await bundle("MGPreview","图个明白快速查看 · Map It Out Preview","preview","12.0",["-framework","QuickLookUI"]);
