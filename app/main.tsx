import {createRoot} from "react-dom/client";
import {WorkspaceApp} from "./react/WorkspaceApp.tsx";
import {readWorkspaceSource} from "./workspace-source.ts";
import {openEmbeddedWorkspace} from "./embedded-workspace.ts";
import {attachDesktopBridge,usesNativeWorkspace,usesWindowsProjectFiles} from "./desktop-bridge.ts";

const host=document.getElementById("root");
if(!host)throw new Error("缺少编辑器挂载点");
const source=readWorkspaceSource(document);
if(usesNativeWorkspace(source)&&usesWindowsProjectFiles())attachDesktopBridge.prime();
const marker=document.getElementById("mgcanvas-embed");
if(marker){
  void openEmbeddedWorkspace(host,marker).then(portable=>{
    createRoot(host).render(<WorkspaceApp source={{kind:"local",portable}}/>);
  }).catch(error=>{
    host.inert=false;
    host.setAttribute("role","alert");
    host.textContent="画板打开失败 · "+String(error);
  });
}else createRoot(host).render(<WorkspaceApp source={source}/>);
