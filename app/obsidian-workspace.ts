import type {FromBoard,ToBoard} from "../obsidian-plugin/src/protocol.ts";
import type {WorkspaceMode} from "./workspace-mode.ts";
import {wikiLinks} from "../obsidian-plugin/board-links.ts";
import {newCard} from "../features/card-content.ts";
import type {Point} from "../core/geometry.ts";
import type {EditorSession} from "../session/editor.ts";
import type {AssetVault} from "../features/image-assets.ts";
import {mindMapMarkdown} from "../features/mindmap-markdown.ts";
import {encodeBoardMarkdown} from "../platform/board-markdown.ts";
import {isProjectArchive} from "../platform/project-archive.ts";
import {projectDownload,readProjectForOpen} from "./project-transfer.ts";

type Load=Extract<ToBoard,{type:"load"}>;
type Actions={
  editor:EditorSession;
  vault:AssetVault;
  title:()=>string;
  rename:(title:string)=>void;
  theme:(dark:boolean)=>void;
  flush:()=>void;
  status:(message:string)=>void;
  topic:()=>{mapId:string;topicId:string}|undefined;
  note:(text:string,x:number,y:number,excerpt?:string)=>void;
  dropText:(text:string,x:number,y:number)=>void;
  file:(file:File,x:number,y:number)=>void;
};

// The last line is an editable source link, also readable by standalone clients.
export function noteCard(reference:string,at:Point,excerpt?:string){
  const path=reference.slice(2,-2);
  const title=(path.split("#")[0].split("/").pop()||path).replace(/\.md$/i,"");
  const label="### "+title+(excerpt?"\n\n"+excerpt:"")+"\n\n> "+reference;
  return newCard("markdown",at,label,undefined,300);
}

/** An iframe gets one private channel and one file for its entire lifetime.
 * No global message listener or filesystem commands are needed. */
export function connectObsidian(){
  if(window.parent===window)throw new Error("请在 Obsidian 中打开画板。");
  const channel=new MessageChannel();
  window.parent.postMessage({type:"mg-connect"},"*",[channel.port2]);
  return openObsidianPort(channel.port1);
}

export async function openObsidianPort(port:MessagePort){
  const send=(packet:FromBoard)=>port.postMessage(packet,packet.type==="snapshot"?[packet.data]:[]);
  const fail=(error:unknown,id?:number)=>send({type:"error",message:error instanceof Error?error.message:String(error),id});
  const {data,dark,preview,title,mode}=await new Promise<Load>(resolve=>{
    port.onmessage=({data}:MessageEvent<ToBoard>)=>{if(data.type==="load")resolve(data);};
    send({type:"ready"});
  });
  // Loading a large archive in a worker can outlast a rename or a theme change.
  const pending={dark,title};
  port.onmessage=({data}:MessageEvent<ToBoard>)=>{
    if(data.type==="theme")pending.dark=data.dark;
    if(data.type==="rename")pending.title=data.title;
  };
  const bytes=new Uint8Array(data),archive=isProjectArchive(bytes);
  const initial=await readProjectForOpen(bytes,new AbortController().signal).catch(error=>{
    fail(error);
    throw error;
  });
  const encoding=archive?"archive":initial.encoding??"legacy";
  return {
    initial,preview,mode:mode==="pro"?"pro" as const:"lite" as const,
    rememberMode(mode:WorkspaceMode){if(!preview)send({type:"mode",mode});},
    open(){send({type:"open",link:""});},
    save(){if(!preview)send({type:"save"});},
    noteTarget(label:string){
      const reference=label.includes("\n> [[")?label.slice(label.lastIndexOf("\n> [[")+3):label;
      if(!/^\[\[[^\[\]\r\n]+\]\]$/u.test(reference.trim()))return;
      return wikiLinks(reference).next().value;
    },
    inlineTarget(text:string){return wikiLinks(text).next().value;},
    noteCard,
    follow(link:string){if(!preview)send({type:"open",link});},
    bind(actions:Actions,signal:AbortSignal){
      const {editor,vault}=actions,generation=editor.generation;
      actions.theme(pending.dark);
      if(pending.title)actions.rename(pending.title);
      let revision=editor.history.revision;
      const off=editor.listen(()=>{
        if(preview||generation!==editor.generation||revision===editor.history.revision)return;
        revision=editor.history.revision;
        send({type:"changed",revision});
      });
      signal.addEventListener("abort",()=>{off();port.close();},{once:true});
      port.onmessage=async({data:msg}:MessageEvent<ToBoard>)=>{
        try{
          if(signal.aborted||generation!==editor.generation)return;
          if(msg.type==="theme"){actions.theme(msg.dark);return;}
          if(msg.type==="rename"){actions.rename(msg.title);return;}
          if(preview)return;
          switch(msg.type){
            case "saved":
              editor.markSaved(generation,msg.revision);
              if(msg.revision===revision)actions.status(msg.message);
              break;
            case "snapshot":{
              // A normal autosave must not blur a field or interrupt IME composition.
              if(msg.flush)actions.flush();
              const captured=revision;
              const blob=await projectDownload(editor.doc,vault,{title:actions.title()},encoding,signal);
              const data=await blob.arrayBuffer();
              if(!signal.aborted)send({type:"snapshot",id:msg.id,data,revision:captured});
              break;
            }
            case "note":
              actions.flush();
              actions.note("[["+msg.link+"]]",msg.x,msg.y,msg.excerpt);
              break;
            case "text-drop":
              actions.flush();
              actions.dropText(msg.text,msg.x,msg.y);
              break;
            case "file":
              actions.flush();
              actions.file(new File([msg.data],msg.path.split("/").pop()!),msg.x,msg.y);
              break;
            case "markdown":{
              actions.flush();
              const ref=actions.topic(),map=ref&&editor.doc.objects[ref.mapId];
              if(ref&&map?.kind==="mindmap"){
                send({type:"markdown",title:map.topics[ref.topicId].text,text:mindMapMarkdown(map,ref.topicId)});
              }else send({type:"markdown",title:actions.title(),text:encodeBoardMarkdown(editor.doc,actions.title())});
              break;
            }
          }
        }catch(error){if(!signal.aborted)fail(error,msg.type==="snapshot"?msg.id:undefined);}
      };
      send({type:"loaded"});
    },
  };
}
