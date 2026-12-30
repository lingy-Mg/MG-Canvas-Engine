import {MAX_CARD_TEXT} from "../../core/card.ts";

// The host can skip an unchanged update before cloning any note text across
// the channel. The editor uses the same representation to verify every edit.
export function excerptLabel(reference:string,excerpt?:string){
  const path=reference.slice(2,-2);
  const title=(path.split("#")[0].split("/").pop()||path).replace(/\.md$/i,"");
  const heading=path.includes("#")?" · "+path.slice(path.indexOf("#")+1):"";
  const label="### "+title+heading+(excerpt?"\n\n"+excerpt.replace(/\r\n?/g,"\n"):"")+"\n\n> "+reference;
  if(label.length>MAX_CARD_TEXT)throw new Error("笔记内容超过卡片上限，请改为跟随摘录或指定标题。");
  return label;
}
