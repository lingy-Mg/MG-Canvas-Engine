import {createRoot} from "react-dom/client";
import {WorkspaceApp} from "./react/WorkspaceApp.tsx";
import {readWorkspaceSource} from "./workspace-source.ts";
import {openEmbeddedWorkspace} from "./embedded-workspace.ts";
import {attachDesktopBridge,usesNativeWorkspace,usesWindowsProjectFiles} from "./desktop-bridge.ts";
import {chooseLanguage,readLanguage} from "./workspace-language.ts";
import {tr} from "./i18n.ts";

const host=document.getElementById("root");
if(!host)throw new Error("缺少编辑器挂载点");
const source=readWorkspaceSource(document);
if(usesNativeWorkspace(source)&&usesWindowsProjectFiles())attachDesktopBridge.prime();
const marker=document.getElementById("mgcanvas-embed");
if(readLanguage()==="en"){
  try{await chooseLanguage("en",false);}
  catch(error){console.warn("Could not load English UI",error);}
}
if(marker){
  void openEmbeddedWorkspace(host,marker).then(portable=>{
    createRoot(host).render(<WorkspaceApp source={{kind:"local",portable}}/>);
  }).catch(error=>{
    host.inert=false;
    host.setAttribute("role","alert");
    host.textContent=tr("画板打开失败 · ")+String(error);
  });
}else createRoot(host).render(<WorkspaceApp source={source}/>);
