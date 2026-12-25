import {tr} from "./i18n.ts";
export type CopyCode=(source:string,kind?:"calculator")=>Promise<boolean>;

export const codeCopyInset=4;
export const codeCopySize=(height:number,rightPadding:number)=>Math.min(24,height-2*codeCopyInset,rightPadding-codeCopyInset-2);

export function codeCopyButton(copy:()=>Promise<boolean>){
  const button=document.createElement("button");
  button.type="button";
  button.className="code-copy";
  button.title=tr("复制代码");
  button.setAttribute("aria-label",button.title);
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
  svg.setAttribute("viewBox","0 0 24 24");
  svg.setAttribute("aria-hidden","true");
  const icon=document.createElementNS(svg.namespaceURI,"use");
  icon.setAttribute("href","#glyph-copy");
  svg.append(icon);button.append(svg);
  button.addEventListener("pointerdown",event=>{if(event.button===0)event.preventDefault();});
  let reset:ReturnType<typeof setTimeout>|undefined;
  button.addEventListener("click",async ()=>{
    if(!await copy()||!button.isConnected)return;
    icon.setAttribute("href","#glyph-check");
    button.title=tr("已复制");
    button.dataset.copied="";
    clearTimeout(reset);
    reset=setTimeout(()=>{
      icon.setAttribute("href","#glyph-copy");
      button.title=tr("复制代码");
      delete button.dataset.copied;
    },1600);
  });
  return button;
}
