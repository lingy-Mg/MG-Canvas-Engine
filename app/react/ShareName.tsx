import {tr} from "../i18n.ts";
import {useEffect,useState,useSyncExternalStore} from "react";
import type {ReactNode} from "react";
import {shareName,shareNameLimit} from "../share-name.ts";

const key="mg-canvas:share-name:v1";
function readDefault(){
  try{return shareName(localStorage.getItem(key))??"";}catch{return "";}
}
function subscribe(refresh:()=>void){
  const storage=(event:StorageEvent)=>{if(event.key===key||event.key===null)refresh();};
  window.addEventListener("storage",storage);
  window.addEventListener(key,refresh);
  return ()=>{window.removeEventListener("storage",storage);window.removeEventListener(key,refresh);};
}

/** Untouched invitations follow the device default. Never replace a draft in another window. */
export function ShareName({children}:{children?:(name:string|undefined)=>ReactNode}){
  const saved=useSyncExternalStore(subscribe,readDefault);
  const [draft,edit]=useState<string>(),[error,report]=useState("");
  const joining=!!children,id=joining?"share-name":"share-default-name";
  const value=draft??saved,name=shareName(value),invalid=!!value&&!name;
  const current=!!name&&name===saved;
  useEffect(()=>{
    if(joining)return;
    const settings=document.getElementById("desktop-settings");
    const reset=()=>{edit(undefined);report("");};
    settings?.addEventListener("close",reset);
    return ()=>settings?.removeEventListener("close",reset);
  },[joining]);
  function save(next:string){
    try{
      if(next)localStorage.setItem(key,next);
      else localStorage.removeItem(key);
      window.dispatchEvent(new Event(key));
      edit(undefined);report("");
    }catch{report(tr("无法保存默认名称，请检查本机存储。"));}
  }
  return <>
    {!joining&&<div className="settings-name-preview" aria-hidden="true">
      <div>
        <svg viewBox="-2 -2 24 24"><path d="M0 0 6 20 10 11 19 8Z" fill="var(--pointer-color)" stroke="white" strokeWidth="1.5" strokeLinejoin="round"/></svg>
        <bdi>{name??tr("你的名称")}</bdi>
      </div>
    </div>}
    <div className="share-name-field">
      <label htmlFor={id}>{joining?tr("你的名称"):tr("默认名称")}</label>
      <div>
        <input id={id} value={value} autoFocus={joining} required={joining} dir="auto"
          autoComplete="off" spellCheck={false} maxLength={shareNameLimit*2}
          placeholder={joining?tr("输入其他成员看到的名称"):tr("加入共享时自动填入")}
          aria-invalid={invalid} aria-describedby={id+"-hint"}
          onChange={e=>{edit(e.currentTarget.value);report("");}}
          onKeyDown={e=>{
            if(e.key!=="Enter"||e.nativeEvent.isComposing||e.keyCode===229)return;
            if(!joining){e.preventDefault();if(name)save(name);}
          }}/>
        {saved&&!joining&&(current||!value)?<button className="button" type="button" onClick={()=>save("")}>{tr("清除")}</button>:
          <button className="button" type="button" disabled={!name||current} onClick={()=>name&&save(name)}>
            {joining?current?tr("已设为默认"):tr("设为默认名称"):tr("保存")}
          </button>}
      </div>
      <small id={id+"-hint"} role="status" data-error={!!error||invalid||undefined}>
        {error||(invalid?tr("请输入 1 至 ")+shareNameLimit+tr(" 个可见字符。"):joining?
          current?tr("已填入默认名称，可临时修改。"):tr("设为默认后，在本机加入任意画板时自动填入。"):
          current?tr("已保存。下次加入共享时会自动填入，当前共享中的名称保持不变。"):tr("保存在本机，加入共享时自动填入。可以在加入前临时修改。"))}
      </small>
    </div>
    {children?.(name)}
  </>;
}
