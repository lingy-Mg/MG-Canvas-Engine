import {Modal, Notice, type Plugin, TFile} from "obsidian";
import type {BoardMatch,BoardReference} from "../../platform/obsidian/board-links.ts";
import {BoardSearchScope} from "./backlinks-query.ts";

export type BoardReader = (file:TFile, source?:ArrayBuffer, query?:string) => Promise<readonly (BoardReference|BoardMatch)[]>;

export function openSource(plugin:Plugin, file:TFile, id?:string) {
  if (plugin.app.vault.getFileByPath(file.path)!==file) {
    new Notice("画板已被删除或替换，请重新查找。");
    return;
  }
  const state=id ? {eState:{subpath:"#^"+id}} : undefined;
  void plugin.app.workspace.getLeaf("tab").openFile(file,state).catch(error=>new Notice(String(error)));
}

/** Searches are scoped to this dialog. Each edit cancels older results and
 * waits for the current file before allocating a new worker job. */
export function registerBoardSearch(plugin:Plugin, read:BoardReader) {
  const {vault}=plugin.app;
  let active:Modal|undefined;
  let last=Promise.resolve();
  plugin.register(()=>active?.close());
  function open(){
    active?.close();
    const modal=active=new Modal(plugin.app);
    modal.setTitle("搜索库内画板正文和标签");
    const input=modal.contentEl.createEl("input",{type:"search",cls:"mgc-board-query"});
    input.placeholder="输入关键词、#标签 或 tag:标签";
    input.maxLength=256;
    input.setAttribute("aria-label","画板正文和标签");
    const status=modal.contentEl.createEl("p",{cls:"mgc-search-status",attr:{role:"status"}});
    const list=modal.contentEl.createDiv({cls:"mgc-backlinks-list mgc-search-results"});
    const scope=new BoardSearchScope<TFile>();
    let ordered:TFile[]|undefined;
    const events=[
      vault.on("modify",file=>{if (file instanceof TFile) scope.invalidate(file);}),
      vault.on("create",file=>{if (file instanceof TFile && file.extension==="mgcanvas") ordered=undefined;}),
      vault.on("delete",file=>{ordered=undefined;if (file instanceof TFile) scope.invalidate(file);}),
      vault.on("rename",file=>{ordered=undefined;if (file instanceof TFile) scope.invalidate(file);}),
    ];
    let revision=0, timer:ReturnType<typeof setTimeout>|undefined;
    function update() {
      const token=++revision,query=input.value.trim();
      clearTimeout(timer);
      list.empty();
      status.setText(query?"正在查找…":"搜索已保存的画板。多个关键词用空格隔开，按回车打开首个结果。");
      if (!query) return;
      timer=setTimeout(()=>{
        last=last.then(()=>search(query,token)).catch(()=>{
          if (revision===token) status.setText("无法读取库内画板，请重试。");
        });
      },300);
    }
    async function search(query:string,token:number) {
      if (revision!==token) return;
      scope.begin(query);
      const boards=ordered??=vault.getFiles().filter(file=>file.extension==="mgcanvas").sort((a,b)=>a.path.localeCompare(b.path));
      let count=0, failed=0, progressAt=0;
      for (const [i,board] of boards.entries()) {
        const checked=scope.check(board);
        if (!checked) continue;
        if (performance.now()>=progressAt) {
          status.setText("正在查找 "+(i+1)+" / "+boards.length+" · 已找到 "+count+" 个对象");
          progressAt=performance.now()+100;
        }
        let matches;
        try { matches=await read(board,undefined,query); }
        catch { failed++; }
        if (revision!==token) return;
        if (!matches) continue;
        if (vault.getFileByPath(board.path)!==board || !checked(matches.length===0)) { failed++; continue; }
        for (const match of matches) {
          if (!("text" in match)) continue;
          const button=list.createEl("button",{type:"button"});
          button.createSpan({text:match.text});
          button.createSpan({text:board.path,cls:"mgc-search-path"});
          button.onclick=()=>{ modal.close(); openSource(plugin,board,match.id); };
          if (++count===100) break;
        }
        if (count===100) break;
      }
      const summary=count===100?"仅显示前 100 个对象，请细化关键词":count?"找到 "+count+" 个对象":"没有匹配的画板内容";
      status.setText(summary+(failed?" · "+failed+" 张画板已变化或无法读取":""));
    }
    input.oninput=event=>{if (!(event as InputEvent).isComposing) update();};
    input.addEventListener("compositionend",update);
    input.onkeydown=event=>{
      if (event.isComposing || event.keyCode===229) return;
      const first=list.querySelector("button");
      if (!first || (event.key!=="Enter" && event.key!=="ArrowDown")) return;
      event.preventDefault();
      if (event.key==="Enter") first.click();
      else first.focus();
    };
    list.onkeydown=event=>{
      if (event.key!=="ArrowDown" && event.key!=="ArrowUp") return;
      const focused=list.querySelector("button:focus");
      if (!focused) return;
      event.preventDefault();
      const next=event.key==="ArrowDown" ? focused.nextElementSibling : focused.previousElementSibling??input;
      (next as HTMLElement|null)?.focus();
    };
    modal.onClose=()=>{
      revision++;
      for (const event of events) vault.offref(event);
      clearTimeout(timer);
      modal.contentEl.empty();
      if (active===modal) active=undefined;
    };
    update();
    const focused=plugin.app.workspace.activeLeaf?.view.containerEl.ownerDocument.activeElement;
    if (focused?.matches("iframe.mgc-frame")) (focused as HTMLIFrameElement).blur();
    modal.open();
    input.focus();
  }
  plugin.addCommand({id:"search-board-text",name:"搜索库内画板正文和标签",callback:open});
  return open;
}
