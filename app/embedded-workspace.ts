import {tr} from "./i18n.ts";
import type {Point} from "../core/geometry.ts";
import {readRecoverableJson} from "../platform/project-archive.ts";
import {connectBoardHost} from "./mcp-board.ts";
import {connectObsidian} from "./obsidian-workspace.ts";
import {bindViewerGestures} from "./viewer-gestures.ts";

type Controls={
  zoomAt:(point:Point,factor:number)=>void;
  pan:(delta:Point)=>void;
  fit:()=>void;
};
type Host=Awaited<ReturnType<typeof connectBoardHost>>;

function chooseName(title:string,host?:Host):Promise<string|undefined>{
  const dialog=document.createElement("dialog");
  dialog.className="board-copy";
  dialog.innerHTML=`<form method="dialog">
    <strong>${tr("另存为工程")}</strong>
    <label>${tr("文件名")}<input maxlength="80" required autocomplete="off" autofocus></label>
    <small></small>
    <div><button class="workspace-command" type="button">${tr("取消")}</button>
    <button class="workspace-command board-primary" type="button">${tr("另存为")}</button></div>
  </form>`;
  const input=dialog.querySelector("input")!;
  input.value=title.replace(/[<>:"/\\|?*\x00-\x1f]/g,"-").slice(0,72)+tr("-副本");
  const name=()=>input.value.trim().replace(/\.mgcanvas$/i,"").trim();
  dialog.querySelector("small")!.textContent=host?tr("保存到 ")+host.directory+tr("，同名自动编号。"):tr("下载为 .mgcanvas 工程文件");
  input.oninput=()=>input.setCustomValidity("");
  dialog.querySelector("button")!.onclick=()=>dialog.close();
  // Some MCP hosts omit allow-forms even for method=dialog.
  const submit=dialog.querySelector<HTMLButtonElement>(".board-primary")!;
  input.onkeydown=event=>{
    if(event.key==="Enter"&&!event.isComposing){event.preventDefault();submit.click();}
  };
  submit.onclick=()=>{
    if(!name()||/[<>:"/\\|?*\x00-\x1f]|\.$/.test(name())||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name())){
      input.setCustomValidity(tr("请使用不含路径或特殊字符的文件名。"));input.reportValidity();
    }else dialog.close("save");
  };
  document.body.append(dialog);
  return new Promise(resolve=>{
    dialog.onclose=()=>{dialog.remove();resolve(dialog.returnValue==="save"?name():undefined);};
    dialog.showModal();input.select();
  });
}

// The workbench stays mounted across display changes. Preview only intercepts input,
// so the document, camera, selection and undo history never have to cross a bridge.
export async function openEmbeddedWorkspace(root:HTMLElement,marker:HTMLElement){
  const html=document.documentElement;
  const obsidianHost=marker.hasAttribute("data-obsidian");
  let controls:Controls|undefined,editing=false;
  root.textContent=tr("正在打开画板…");
  const shell=document.createElement("section");
  shell.className="board-preview";
  shell.innerHTML=`<div class="board-surface" role="img"></div>
    <footer><strong dir="auto"></strong>
      <button class="workspace-command" aria-label="${tr("缩小")}">−</button>
      <button class="workspace-command">${tr("全图")}</button>
      <button class="workspace-command" aria-label="${tr("放大")}">+</button>
      <button class="workspace-command board-primary">${tr("编辑")}</button>
    </footer>`;
  const surface=shell.querySelector<HTMLElement>(".board-surface")!;
  const [out,fit,plus,edit]=shell.querySelectorAll("button");
  const setEditing=(value:boolean)=>{
    if(editing===value&&html.dataset.boardMode)return;
    editing=value;
    shell.hidden=value;root.inert=!value;
    html.dataset.boardMode=value?"edit":"preview";
    if(!obsidianHost)requestAnimationFrame(()=>controls?.fit());
  };
  const host=marker.hasAttribute("data-mcp")?await connectBoardHost(mode=>{
    if(mode==="fullscreen")setEditing(true);
    else if(editing)setEditing(false);
  }):undefined;
  const obsidian=obsidianHost?await connectObsidian():undefined;
  const offline=obsidian?undefined:readRecoverableJson(host?.project??marker.textContent!);
  const initial=obsidian?.initial??offline!;
  marker.remove();
  html.dataset.boardHost=obsidian?"obsidian":host?"app":"offline";
  function setTitle(title:string){
    document.title=title+tr(" · 图个明白");
    shell.querySelector("strong")!.textContent=title;
    surface.setAttribute("aria-label",title+tr(" · 只读画板"));
  }
  setTitle(initial.title||initial.document.id);
  document.body.append(shell);
  setEditing(obsidian?!obsidian.preview:editing);
  const centerZoom=(factor:number)=>controls?.zoomAt({x:surface.clientWidth/2,y:surface.clientHeight/2},factor);
  out.onclick=()=>centerZoom(.8);plus.onclick=()=>centerZoom(1.25);fit.onclick=()=>controls?.fit();
  edit.onclick=()=>{
    if(obsidian?.preview){obsidian.open();return;}
    setEditing(true);void host?.changeMode("fullscreen");
  };
  // Prevent global workbench shortcuts, clipboard handlers and file drops in preview.
  if(!obsidian||obsidian.preview)for(const type of ["keydown","keyup","paste","cut","copy","drop","dragover","beforeinput"]){
    window.addEventListener(type,event=>{
      if(editing)return;
      if(type==="drop"||type==="dragover")event.preventDefault();
      event.stopImmediatePropagation();
    },true);
  }
  return {
    get initial(){return obsidian?.initial??offline!;},obsidian,setTitle,
    bind(actions:Controls,signal:AbortSignal){
      // Obsidian editors stay in edit mode. adopt() handles the opening
      // camera, and the editor's viewport observer preserves it on resize.
      if(obsidian&&!obsidian.preview)return;
      controls=actions;
      bindViewerGestures(surface,()=>"zoom",actions.zoomAt,actions.pan,signal);
      let width=0,height=0;
      const resize=new ResizeObserver(([entry])=>{
        if(signal.aborted)return;
        if(obsidian){
          // A hidden tab can report zero, then its previous size. Neither
          // should reset preview navigation or schedule a fit for later.
          const rect=entry.contentRect;
          if(!rect.width||!rect.height||width===rect.width&&height===rect.height)return;
          width=rect.width;
          height=rect.height;
          if(obsidian.targeted)return;
        }
        actions.fit();
      });
      resize.observe(document.documentElement);
      signal.addEventListener("abort",()=>resize.disconnect(),{once:true});
    },
    preview(){
      setEditing(false);
      void host?.changeMode("inline");
    },
    async saveAs(title:string,snapshot:(name:string)=>Promise<Blob>){
      const name=await chooseName(title,host);
      if(!name)return;
      const blob=await snapshot(name);
      if(host)return {message:tr("已另存为 ")+await host.saveAs(name,blob),saved:true};
      const a=document.createElement("a");
      a.href=URL.createObjectURL(blob);a.download=name+".mgcanvas";
      a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      return {message:tr("已请求下载 ")+a.download,saved:false};
    },
  };
}
export type EmbeddedWorkspace=Awaited<ReturnType<typeof openEmbeddedWorkspace>>;
