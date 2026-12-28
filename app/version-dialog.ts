import {tr} from "./i18n.ts";
import {listProjectVersions} from "../platform/project-archive.ts";

export type LocalVersion={id:string;title:string;time:number;size:number;encrypted?:boolean;group:string};
export type VersionChoice={index:number}|{local:LocalVersion};
export type VersionLibrary={
  enabled():Promise<boolean>;
  setEnabled(value:boolean):Promise<void>;
  list():Promise<LocalVersion[]>;
};

// Never render filenames or board titles as markup. Read the chosen version
// again on restore. A row in this listing is not authorization to overwrite.
export function showVersions(archive:Blob|undefined,library:VersionLibrary|undefined,signal:AbortSignal){
  signal.throwIfAborted();
  const dialog=document.createElement("dialog");
  dialog.className="board-versions";
  dialog.setAttribute("aria-labelledby","board-versions-title");
  const element=<K extends keyof HTMLElementTagNameMap>(parent:HTMLElement,tag:K,text?:string)=>{
    const node=document.createElement(tag);
    if(text!==undefined)node.textContent=text;
    parent.append(node);
    return node;
  };
  const top=element(dialog,"header");
  element(top,"h2",tr("历史版本")).id="board-versions-title";
  const close=element(top,"button",tr("关闭"));
  close.onclick=()=>dialog.close();
  element(dialog,"p",tr("恢复会打开独立副本，保留原文件。工程可能包含旧文字和已移除的附件，分享前请检查。"));
  const inside=element(dialog,"section");
  element(inside,"h3",tr("工程内 · 最近 3 版"));
  const status=element(inside,"small",archive?tr("正在校验版本…"):tr("保存或打开 ZIP 工程后可查看。"));
  status.setAttribute("role","status");
  const controller=new AbortController();
  let choice:VersionChoice|undefined;
  const row=(parent:HTMLElement,label:string,detail:string,value?:VersionChoice)=>{
    const line=element(parent,"div");
    const caption=element(line,"span");
    element(caption,"strong",label);
    element(caption,"small",detail);
    if(value){
      const button=element(line,"button",tr("恢复副本"));
      button.onclick=()=>{choice=value;dialog.close();};
    }
  };
  const date=(time:number)=>new Date(time).toLocaleString();
  if(archive)void listProjectVersions(archive,controller.signal).then(items=>{
    status.hidden=true;
    for(const item of items){
      const title=[tr("当前保存版本"),tr("上一版"),tr("上两版")][item.index];
      const detail=[item.savedAt?date(item.savedAt):"",item.objectCount+tr(" 个对象"),
        item.recovered?tr("使用镜像"):item.historyWarning].filter(Boolean).join(" · ");
      row(inside,title,item.unavailable?tr("版本损坏"):detail,item.unavailable?undefined:{index:item.index});
    }
  }).catch(()=>{status.textContent=tr("工程内版本无法读取。");});
  if(library){
    const local=element(dialog,"section");
    const settings=element(local,"label");
    const toggle=element(settings,"input");
    toggle.type="checkbox";toggle.disabled=true;
    element(settings,"strong",tr("应用内另存每张画板最近 10 版"));
    element(local,"small",tr("默认关闭。开启后占用本机空间，关闭后保留已有历史。"));
    const message=element(local,"small");
    message.setAttribute("role","status");
    const error=()=>{message.textContent=tr("无法访问应用历史，请检查本地存储权限和空间。");};
    void library.enabled().then(on=>{toggle.checked=on;toggle.disabled=false;}).catch(error);
    toggle.onchange=async()=>{
      toggle.disabled=true;
      try{await library.setEnabled(toggle.checked);message.textContent="";}
      catch{toggle.checked=!toggle.checked;error();}
      finally{toggle.disabled=false;}
    };
    void library.list().then(items=>{
      if(!items.length){element(local,"small",tr("暂无应用历史。"));return;}
      const groups=new Map<string,LocalVersion[]>();
      for(const item of items){
        const group=groups.get(item.group)??[];
        group.push(item);groups.set(item.group,group);
      }
      const select=element(local,"select");
      select.setAttribute("aria-label",tr("选择画板"));
      const entries=[...groups.values()];
      for(const [index,group] of entries.entries()){
        const recent=group[0];
        element(select,"option",recent.title+" · "+date(recent.time)+" ("+group.length+")").value=String(index);
      }
      const rows=element(local,"section");
      const render=()=>{
        rows.replaceChildren();
        for(const item of entries[select.selectedIndex]){
          const detail=[item.title,(item.size/1048576).toFixed(2)+" MiB",item.encrypted?tr("加密画板"):""].filter(Boolean);
          row(rows,date(item.time),detail.join(" · "),{local:item});
        }
      };
      select.onchange=render;render();
    }).catch(error);
  }
  document.body.append(dialog);
  return new Promise<VersionChoice|undefined>(resolve=>{
    const abort=()=>dialog.close();
    const finish=()=>{
      signal.removeEventListener("abort",abort);
      controller.abort();dialog.remove();resolve(choice);
    };
    signal.addEventListener("abort",abort,{once:true});
    dialog.onclose=finish;
    try{dialog.showModal();}catch{finish();}
  });
}
