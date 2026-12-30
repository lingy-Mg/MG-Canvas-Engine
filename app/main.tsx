import {bindPopupFallback,bindSelectPickers} from "./popovers.ts";
import {createRoot} from "react-dom/client";
import {WorkspaceApp} from "./react/WorkspaceApp.tsx";
import {readWorkspaceSource} from "./workspace-source.ts";
import {openEmbeddedWorkspace} from "./embedded-workspace.ts";
import {attachDesktopBridge,usesNativeWorkspace,usesWindowsProjectFiles} from "./desktop-bridge.ts";
import {englishMode,tr} from "./i18n.ts";
import {prepareMotionPreference} from "./motion-preference.ts";

const host=document.getElementById("root");
if(!host)throw new Error("缺少编辑器挂载点");
prepareMotionPreference();
bindSelectPickers();
bindPopupFallback(host);
const source=readWorkspaceSource(document);
declare const __DESKTOP_SHARING__:boolean;
if(__DESKTOP_SHARING__&&source.kind==="local"&&location.protocol==="http:"&&location.pathname==="/join"){
  const marker=document.querySelector<HTMLMetaElement>('meta[name="mgcanvas-join"]');
  if(marker){
    source.webJoin={version:marker.content,token:location.hash.slice(1)};
    history.replaceState(null,"",location.pathname);
  }
}
if(usesNativeWorkspace(source)&&usesWindowsProjectFiles())attachDesktopBridge.prime();
const marker=document.getElementById("mgcanvas-embed");
if(englishMode)document.documentElement.lang="en";
if(marker){
  void openEmbeddedWorkspace(host,marker).then(portable=>{
    const board=portable.obsidian;
    // Obsidian installs its storage adapter during the embedded handshake.
    if(board)prepareMotionPreference(board.preview);
    // React reports render and layout-effect errors outside the opening promise.
    // The parent cannot inspect the sandbox's DOM or console.
    createRoot(host,board?{onUncaughtError:(error:unknown)=>{
      console.error(error);
      board.renderError(error);
    }}:undefined).render(<WorkspaceApp source={{kind:"local",portable}}/>);
  }).catch(error=>{
    host.inert=false;
    host.setAttribute("role","alert");
    host.textContent=tr("画板打开失败 · ")+String(error);
  });
}else createRoot(host).render(<WorkspaceApp source={source}/>);
