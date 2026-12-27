import {tr} from "../i18n.ts";
import {useLayoutEffect,useMemo,useRef,useState} from "react";
import {legend,recordable,shortcutChord,type Shortcuts} from "../shortcuts.ts";
import type {ShortcutCommand} from "../shortcut-commands.ts";
import {useShortcut,useView,useWorkspace} from "./Controls.tsx";

export function ShortcutEntry(){
  const ui=useWorkspace(),binding=useShortcut("shortcut-settings");
  return <button type="button" className="shortcut-entry" aria-label={tr("自定义快捷键")} aria-keyshortcuts={binding?.keys} aria-haspopup="dialog" onClick={()=>ui.shortcutDialog.set(true)}>
    <svg className="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="3"/>
      <path d="M6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15h8"/></svg>{tr("快捷键")}<span>{binding?.keycap??tr("自定义")}</span>
  </button>;
}

// No command list, filtering or key recorder is mounted during canvas interaction.
export function ShortcutDialog(){
  const open=useView(useWorkspace().shortcutDialog);
  return open?<ShortcutEditor/>:null;
}
type Confirmation={message:string;next:Shortcuts};
const searchKey=(text:string)=>text.toLowerCase().replace(/\s+/g,"");
function ShortcutEditor(){
  const ui=useWorkspace(),bindings=useView(ui.shortcuts);
  const dialog=useRef<HTMLDialogElement>(null),list=useRef<HTMLDivElement>(null);
  const [search,setSearch]=useState(""),[category,setCategory]=useState("");
  const [recording,record]=useState(""),[message,announce]=useState("");
  const [pending,confirm]=useState<Confirmation>();
  useLayoutEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    el.querySelector("input")?.focus();
    return ()=>el.close();
  },[]);
  useLayoutEffect(()=>{list.current!.scrollTop=0;},[search,category]);
  useLayoutEffect(()=>{confirm(undefined);record("");},[bindings]);
  const commands=useMemo(()=>bindings.commands.filter(({id})=>
    (id!=="mind-add-time"&&id!=="fullscreen")||ui.hasAction(id,"click")),[ui,bindings]);
  const groups=[...new Set(commands.map(c=>c.group))];
  const query=searchKey(search);
  const visible=commands.filter(({id,label,group})=>
    (!category||category===group||category==="changed"&&bindings.changed(id))&&
    (!query||[label,group,id,bindings.binding(id)?.label,...bindings.keys(id)].some(s=>s&&searchKey(s).includes(query))));
  function apply(next:Shortcuts){
    announce(next.save()?tr("已保存到本机"):tr("本机存储不可用，改动仅在当前窗口生效"));
    ui.shortcuts.set(next);
  }
  function change(command:ShortcutCommand,keys:string[]){
    record("");confirm(undefined);
    const conflicts=bindings.conflicts(command.id,keys),next=bindings.withKeys(command.id,keys,conflicts);
    if(!conflicts.length){apply(next);return;}
    const names=conflicts.map(c=>"「"+c.label+"」").join("、");
    confirm({message:keys.map(k=>legend(k,bindings.apple)).join(" / ")+tr(" 已用于")+names+tr("。改为「")+command.label+tr("」并解除冲突的按键？"),next});
  }
  return <dialog ref={dialog} id="shortcut-settings" aria-labelledby="shortcut-heading" className="workspace-dialog workspace-overlay"
    onClose={()=>ui.shortcutDialog.set(false)} onKeyDown={e=>{
      e.stopPropagation();
      if(e.key!=="Escape"||e.nativeEvent.isComposing||e.keyCode===229)return;
      e.preventDefault();
      if(pending)confirm(undefined);
      else if(!recording)dialog.current?.close();
    }}>
    <div className="overlay-heading">
      <h2 id="shortcut-heading">{tr("自定义快捷键")}</h2>
      <button type="button" className="icon-button overlay-close" aria-label={tr("关闭快捷键设置")} onClick={()=>dialog.current?.close()}>
        <svg className="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#glyph-close"/></svg>
      </button>
    </div>
    <p className="shortcut-help">{tr("点按键后直接按下新组合，按 Esc 取消录制。设置自动保存到本机。")}</p>
    <div className="shortcut-filters">
      <input type="search" value={search} placeholder={tr("搜索功能或快捷键")} aria-label={tr("搜索功能或快捷键")} onChange={e=>setSearch(e.target.value)}/>
      <select aria-label={tr("功能分类")} value={category} onChange={e=>setCategory(e.target.value)}>
        <option value="">{tr("全部功能（")}{commands.length}）</option>
        <option value="changed">{tr("已修改（")}{bindings.count}）</option>
        {groups.map(group=><option key={group}>{group}</option>)}
      </select>
    </div>
    <div className="shortcut-list" ref={list}>
      {!visible.length&&<p className="shortcut-empty">{category==="changed"&&!query?tr("所有快捷键均为默认设置"):tr("没有匹配的功能")}</p>}
      {groups.map(group=>{
        const entries=visible.filter(c=>c.group===group);
        return entries.length>0&&<section key={group} aria-label={group}>
          <h3>{group}</h3>
          {entries.map(command=>{
            const {id,label}=command,binding=bindings.binding(id),active=recording===id;
            return <div key={id} className="shortcut-row" data-action={id} data-custom={bindings.changed(id)}>
              <span>{label}</span>
              <button type="button" className="shortcut-key" aria-label={tr("设置")+label+tr("快捷键")} aria-pressed={active}
                title={active?tr("按 Esc 取消录制"):tr("点击录制，替换此功能的现有按键")}
                onClick={e=>{e.currentTarget.focus();confirm(undefined);record(active?"":id);announce("");}}
                onBlur={()=>{if(active)record("");}}
                onKeyDown={e=>{
                  if(!active)return;
                  e.preventDefault();e.stopPropagation();
                  if(e.repeat||e.nativeEvent.isComposing||e.keyCode===229)return;
                  if(e.key==="Escape"){record("");return;}
                  const key=shortcutChord(e.nativeEvent);
                  if(!key)return;
                  if(!recordable(key)){announce(tr("请按字母、数字、标点、功能键或组合键"));return;}
                  change(command,[key]);
                }}>
                {active?tr("请按下快捷键…"):binding?<kbd>{binding.label}</kbd>:tr("未设置")}
              </button>
              <button type="button" disabled={!binding} aria-label={tr("清除")+label+tr("快捷键")} onClick={()=>change(command,[])}>{tr("清除")}</button>
              <button type="button" disabled={!bindings.changed(id)} aria-label={tr("恢复")+label+tr("默认快捷键")}
                title={command.defaults.length?tr("默认按键 ")+command.defaults.map(k=>legend(k,bindings.apple)).join(" / "):tr("默认未设置")}
                onClick={()=>change(command,command.defaults)}>{tr("恢复")}</button>
            </div>;
          })}
        </section>;
      })}
    </div>
    <div className="shortcut-footer">
      {pending?<><span role="alert">{pending.message}</span>
        <button type="button" onClick={()=>confirm(undefined)}>{tr("取消")}</button>
        <button type="button" className="shortcut-confirm" onClick={()=>apply(pending.next)}>{tr("确认")}</button></>:
        <><span role="status">{message||tr("仅在对应的工具或选区中生效")}</span>
        <button type="button" disabled={!bindings.count} onClick={()=>confirm({message:tr("恢复所有默认快捷键？"),next:bindings.reset()})}>{tr("恢复全部默认")}</button></>}
    </div>
  </dialog>;
}
