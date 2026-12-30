import type {AnnouncementResource,FromBoard,ToBoard,NoteMedia} from "../platform/obsidian/protocol.ts";
import {rescueReport} from "../platform/obsidian/protocol.ts";
import {hostShortcut} from "../platform/obsidian/shortcuts.ts";
import type {WorkspaceMode} from "./workspace-mode.ts";
import {boardReferences,wikiLinks} from "../platform/obsidian/board-links.ts";
import type {BoardAnswer,BoardQuery,ExcerptCard} from "../platform/obsidian/protocol.ts";
import {isId} from "../core/id.ts";
import {excerptLabel} from "../platform/obsidian/note-card.ts";
import {installBoardPreferences} from "../platform/obsidian/board-preferences.ts";
import type {ThemePreference} from "../platform/theme.ts";
import {applyLanguage} from "./i18n.ts";
import {languageKey,readLanguage} from "./workspace-language.ts";
import {newCard,fittedCard} from "../features/card-content.ts";
import type {Point} from "../core/geometry.ts";
import type {EditorSession} from "../session/editor.ts";
import {AssetVault} from "../features/image-assets.ts";
import {mindMapMarkdown} from "../features/mindmap-markdown.ts";
import {encodeBoardMarkdown} from "../platform/board-markdown.ts";
import {isProjectArchive,readProjectVersion} from "../platform/project-archive.ts";
import {readProjectNames,type ProjectPackage} from "../platform/project.ts";
import {showVersions} from "./version-dialog.ts";
import {projectDownload} from "./project-transfer.ts";
import {readObsidianBoard} from "./obsidian-board-input.ts";

type Load=Extract<ToBoard,{type:"load"}>;
type Actions={
  editor:EditorSession;
  capture?:()=>EditorSession["doc"];
  replacePreview?:(project:ProjectPackage)=>void;
  vault:AssetVault;
  title:()=>string;
  rename:(title:string)=>void;
  theme:(dark:boolean,theme?:ThemePreference)=>void;
  flush:()=>void;
  focusObject?:(id:string)=>boolean;
  editing?:()=>boolean;
  status:(message:string)=>void;
  topic:()=>{mapId:string;topicId:string}|undefined;
  note:(text:string,x:number,y:number,excerpt?:string,media?:NoteMedia)=>void;
  dropText:(text:string,x:number,y:number)=>void;
  file:(file:File,x:number,y:number)=>void;
};

// The last line is an editable source link, also readable by standalone clients.
export function noteCard(reference:string,at:Point,excerpt?:string){
  return newCard("markdown",at,excerptLabel(reference,excerpt),undefined,300);
}

function excerptCard(editor:EditorSession,id:string):ExcerptCard|undefined{
  const item=editor.doc.objects[id];
  if(item?.kind!=="shape"||!item.content||item.content.media?.length||item.content.readOnly)return;
  const {label}=item;
  if(item.content.kind==="markdown"||item.content.kind==="sticky"){
    const single=/^!?\[\[([^\[\]\r\n|]+)(?:\|[^\[\]\r\n]*)?\]\]$/u.exec(label.trim());
    if(single)return {id,link:single[1],label};
  }
  if(item.content.kind!=="markdown")return;
  const end=label.lastIndexOf("\n\n> [[");
  if(end<0||!label.endsWith("]]"))return;
  const link=label.slice(end+6,-2);
  if(!link||/[\[\]\r\n|]/u.test(link))return;
  const first=label.indexOf("\n\n");
  const body=first===end?"":label.slice(first+2,end);
  if(excerptLabel("[["+link+"]]",body)===label)return {id,link,label};
}

async function answerQuery(actions:Actions,request:BoardQuery):Promise<BoardAnswer>{
  const {editor}=actions;
  if(request.action==="outgoing")return {links:boardReferences(editor.doc)};
  if(request.action==="selected-outgoing"){
    const {doc,selectedIds}=editor;
    if(selectedIds.length!==1)return {selection:[],links:[]};
    const id=selectedIds[0],item=doc.objects[id];
    const links=item?boardReferences({...doc,objects:{[id]:item},order:[id]}):[];
    return {selection:[id],links};
  }
  if(request.action==="selection")return {selection:[...editor.selectedIds]};
  if(request.action==="excerpts"){
    const ids=request.ids??editor.selectedIds;
    const cards=ids.flatMap(id=>excerptCard(editor,id)??[]);
    return {cards,documentId:editor.doc.id};
  }
  if(request.action==="insert-note"){
    const {link,body,x,y}=request,ref="[["+link+"]]";
    const label=excerptLabel(ref,body);
    actions.flush();
    await actions.note(ref,x,y,body);
    const card=editor.selectedIds.length===1&&excerptCard(editor,editor.selectedIds[0]);
    if(!card||card.label!==label)throw new Error("未能确认新卡片，未开启跟随。");
    return {refreshed:card,documentId:editor.doc.id};
  }
  if(request.action!=="refresh")throw new Error("不支持的画板操作。");
  const {card,link,excerpt}=request;
  const current=excerptCard(editor,card.id),item=editor.doc.objects[card.id];
  if(!current||current.label!==card.label||item?.kind!=="shape"||!item.content)
    throw new Error("卡片内容已变化，已停止跟随原文。");
  const label=excerptLabel("[["+link+"]]",excerpt);
  if(current.label===label)return {refreshed:current};
  if(editor.busy||actions.editing?.())return {retry:true};
  if(editor.isLocked(card.id)||editor.isHidden(card.id))throw new Error("卡片已锁定或隐藏，本次未刷新。");
  const value=fittedCard({...item,content:{...item.content,kind:"markdown"},label});
  if(!editor.commitEdit({label:"更新笔记卡片",patches:[{op:"putObject",value}]},editor.generation))
    throw new Error("当前画板无法更新笔记卡片。");
  return {refreshed:{id:card.id,link,label}};
}

/** An iframe gets one private channel and one file for its entire lifetime.
 * No global message listener or filesystem commands are needed. */
export function connectObsidian(){
  if(window.parent===window)throw new Error("请在 Obsidian 中打开画板。");
  // An isolated host can also provide the private channel before this module runs.
  const offered=(window as Window & {__mgBoardPort?:Promise<MessagePort>}).__mgBoardPort;
  if(offered)return offered.then(port=>openObsidianPort(port,true));
  const channel=new MessageChannel();
  window.parent.postMessage({type:"mg-connect"},"*",[channel.port2]);
  return openObsidianPort(channel.port1,true);
}

export async function openObsidianPort(port:MessagePort,embedded=false){
  try{return await initializeBoard(port,embedded);}
  catch(error){
    port.postMessage({type:"error",message:error instanceof Error?error.message:String(error)} satisfies FromBoard);
    throw error;
  }
}

async function initializeBoard(port:MessagePort,embedded:boolean){
  const send=(packet:FromBoard)=>port.postMessage(packet,packet.type==="snapshot"||packet.type==="restore-copy"?[packet.data]:[]);
  const fail=(error:unknown,id?:number)=>send({type:"error",message:error instanceof Error?error.message:String(error),id});
  const {data,dark,theme,preview,title,mode,preferences,rescueIssues:report}=await new Promise<Load>(resolve=>{
    port.onmessage=({data}:MessageEvent<ToBoard>)=>{if(data?.type==="load")resolve(data);};
    send({type:"ready"});
  });
  if(Object.prototype.toString.call(data)!=="[object ArrayBuffer]"||typeof preview!=="boolean"||typeof dark!=="boolean")
    throw new Error("画板加载数据无效。");
  // Loading a large archive in a worker can outlast a rename or a theme change.
  const pending={dark,theme,title};
  const receive=embedded&&!preview?installBoardPreferences(preferences,send):undefined;
  const syncLanguage=()=>{
    const next=readLanguage();
    document.documentElement.lang=next;
    applyLanguage(next);
  };
  if(receive)syncLanguage();
  function preference(msg:Extract<ToBoard,{type:"preference"}>){
    receive?.(msg);
    if(receive&&msg.key===languageKey)syncLanguage();
  }
  port.onmessage=({data}:MessageEvent<ToBoard>)=>{
    if(data.type==="theme"){pending.dark=data.dark;pending.theme=data.theme;}
    if(data.type==="preference")preference(data);
    if(data.type==="rename")pending.title=data.title;
  };
  const bytes=new Uint8Array(data),archive=isProjectArchive(bytes);
  // Only a repair made while decoding these bytes protects the current target.
  // A report sent by the host belongs to an already verified, editable copy.
  const loading=new AbortController();
  const abort=()=>loading.abort();
  globalThis.window?.addEventListener("pagehide",abort,{once:true});
  const {rescueIssues,...decoded}=await readObsidianBoard(bytes,loading.signal)
    .finally(()=>globalThis.window?.removeEventListener("pagehide",abort));
  let recovered=rescueIssues!==undefined||decoded.recoveredVersion!==undefined;
  const display=!preview&&!recovered?rescueReport(report):undefined;
  let initial=display?{...decoded,rescueIssues:display}:decoded;
  // Read-only embeds can neither open history nor commit a new archive.
  let baseline=preview||recovered?undefined:new Blob([data]);
  send({type:"rendering"});
  const encoding=archive?"archive":initial.encoding??"legacy";
  let timerChanged:(()=>void)|undefined;
  let selectedNote:(()=>string|undefined)|undefined;
  let targeted=false;
  return {
    get targeted(){return targeted;},
    timerChanged(){timerChanged?.();},
    get initial(){return initial;},preview,mode:mode==="pro"?"pro" as const:"lite" as const,
    renderError(error:unknown){fail(error);},
    rememberMode(mode:WorkspaceMode){if(!preview)send({type:"mode",mode});},
    rememberTheme(theme:ThemePreference){if(!preview)send({type:"theme",theme});},
    open(){send({type:"open",link:""});},
    openResource(resource:AnnouncementResource){if(!preview)send({type:"announcement-link",resource});},
    save(){if(!preview&&!recovered)send({type:"save"});},
    noteTarget(label:string){
      const reference=label.includes("\n> [[")?label.slice(label.lastIndexOf("\n> [[")+3):label;
      if(!/^\[\[[^\[\]\r\n]+\]\]$/u.test(reference.trim()))return;
      return wikiLinks(reference).next().value;
    },
    inlineTarget(text:string,offset?:number){return wikiLinks(text,offset).next().value;},
    noteCard,
    follow(link:string){if(!preview)send({type:"open",link});},
    followMarkdown(url:string){
      if(preview||!url||/^[a-z][a-z0-9+.-]*:|^\/|[<>\r\n]/i.test(url))return;
      try{send({type:"open",link:decodeURIComponent(url)});}
      catch{fail(new Error("笔记链接编码无效。"));}
    },
    website(url:string){if(!preview)send({type:"website",url});},
    menu(rect:DOMRect){
      if(preview)return;
      const noteId=selectedNote?.();
      send({type:"vault-menu",x:rect.right,y:rect.bottom,...(noteId&&{noteId})});
    },
    bind(actions:Actions,signal:AbortSignal){
      actions.theme(pending.dark,pending.theme);
      if(pending.title)actions.rename(pending.title);
      function displayMessage(msg:ToBoard){
        if(msg.type==="theme")actions.theme(msg.dark,msg.theme);
        else if(msg.type==="preference")preference(msg);
        else if(msg.type==="rename")actions.rename(msg.title);
        else if(msg.type==="focus"&&!recovered&&isId(msg.objectId)){
          targeted=!!actions.focusObject?.(msg.objectId);
          if(!targeted)fail(new Error("无法定位画板对象，请检查对象是否存在、可见或正在编辑。"));
        }else return false;
        return true;
      }
      function loaded(){send({type:"loaded",...(recovered&&{recovered:true})});}
      if(preview){
        // Only a visible, ready preview receives a refresh. The host tears
        // down the frame if another version supersedes an outstanding decode.
        let reading=false;
        signal.addEventListener("abort",()=>port.close(),{once:true});
        port.onmessage=async({data:msg}:MessageEvent<ToBoard>)=>{
          if(signal.aborted||displayMessage(msg)||msg.type!=="preview-update"||reading)return;
          reading=true;
          try{
            const {rescueIssues,...project}=await readObsidianBoard(new Uint8Array(msg.data),signal);
            if(signal.aborted)return;
            if(!actions.replacePreview)throw new Error("预览已失效，请重新打开。");
            actions.replacePreview(project);
            actions.rename(msg.title);
            initial=project;
            recovered=rescueIssues!==undefined||project.recoveredVersion!==undefined;
            targeted=false;
            loaded();
          }catch(error){if(!signal.aborted)fail(error);}
          finally{reading=false;}
        };
        loaded();
        return;
      }
      const {editor,vault}=actions,generation=editor.generation;
      // Only inspect the selected card when the user opens the menu. A
      // selection change must not send text or trigger a vault read.
      selectedNote=()=>editor.selectedIds.length===1?excerptCard(editor,editor.selectedIds[0])?.id:undefined;
      let history=editor.history.revision,revision=history;
      let pendingWrite:{revision:number;blob:Blob}|undefined;
      const restore=async(project:ProjectPackage,automatic=false)=>{
        // Encode only the validated result. The source may be malformed JSON
        // with no ZIP manifest, and must not become the new archive's parent.
        const blob=await projectDownload(project.document,new AssetVault(project.assets),readProjectNames(project),"archive",signal);
        const data=await blob.arrayBuffer();
        if(!signal.aborted)send({type:"restore-copy",data,automatic,...(automatic&&rescueIssues&&{rescueIssues})});
      };
      // The host tracks saves as well as edits. Timer checkpoints do not add undo frames.
      timerChanged=()=>{
        if(!recovered&&generation===editor.generation)send({type:"changed",revision:++revision});
      };
      const off=editor.listen(()=>{
        if(recovered||generation!==editor.generation||history===editor.history.revision)return;
        history=editor.history.revision;
        send({type:"changed",revision:++revision});
      });
      signal.addEventListener("abort",()=>{timerChanged=undefined;off();port.close();},{once:true});
      if(embedded){
        const capture={capture:true,signal};
        let composing=false;
        window.addEventListener("compositionstart",()=>{composing=true;},capture);
        window.addEventListener("compositionend",()=>{composing=false;},capture);
        window.addEventListener("keydown",event=>{
          const shortcut=hostShortcut(event);
          if(!shortcut||!document.hasFocus()||document.querySelector("dialog[open]"))return;
          event.stopImmediatePropagation();
          if(composing)return;
          event.preventDefault();
          if(event.repeat)return;
          try{
            if(shortcut.key==="w")actions.flush();
            send(shortcut);
          }catch(error){fail(error);}
        },capture);
      }
      async function captureSnapshot(msg:Extract<ToBoard,{type:"snapshot"}>){
        // A normal autosave must not blur a field or interrupt IME composition.
        if(msg.flush)actions.flush();
        const captured=revision;
        // Only the host knows which revision was durably saved. Finishing an
        // input or checkpointing a running timer above can change it.
        if(msg.flush&&msg.savedRevision===captured){
          send({type:"unchanged",id:msg.id,revision:captured});
          return;
        }
        const title=actions.title();
        const names=initial.fileName?{title,fileName:title+".mgcanvas"}:{title};
        const blob=await projectDownload(actions.capture?.()??editor.doc,vault,names,encoding,signal,undefined,archive?baseline:undefined);
        pendingWrite={revision:captured,blob};
        const data=await blob.arrayBuffer();
        if(!signal.aborted)send({type:"snapshot",id:msg.id,data,revision:captured});
      }
      port.onmessage=async({data:msg}:MessageEvent<ToBoard>)=>{
        try{
          if(signal.aborted||generation!==editor.generation)return;
          if(displayMessage(msg)||recovered)return;
          if(msg.type==="history"){
            if(!baseline||document.querySelector("dialog[open]"))return;
            const source=baseline;
            const item=await showVersions(source,undefined,signal);
            if(item&&"index" in item)await restore(await readProjectVersion(source,item.index,signal));
            return;
          }
          switch(msg.type){
            case "query":
              try{msg.reply.postMessage(await answerQuery(actions,msg.request));}
              catch(error){msg.reply.postMessage({error:error instanceof Error?error.message:String(error)});}
              finally{msg.reply.close();}
              break;
            case "saved":
              if(msg.archive){baseline=msg.archive;pendingWrite=undefined;}
              else if(pendingWrite?.revision===msg.revision){baseline=pendingWrite.blob;pendingWrite=undefined;}
              if(msg.revision===revision){editor.markSaved(generation,history);actions.status(msg.message);}
              break;
            case "snapshot":await captureSnapshot(msg);break;
            case "note":
              actions.flush();
              await actions.note("[["+msg.link+"]]",msg.x,msg.y,msg.excerpt,msg.media);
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
              }else send({type:"markdown",title:actions.title(),text:encodeBoardMarkdown(editor.doc,actions.title(),{images:vault.capture(editor.doc)})});
              break;
            }
          }
        }catch(error){if(!signal.aborted)fail(error,msg.type==="snapshot"?msg.id:undefined);}
      };
      loaded();
      if(recovered){
        const workspace=globalThis.document?.getElementById("workspace");
        if(workspace)workspace.inert=true;
        void restore(initial,true).catch(error=>{if(!signal.aborted)fail(error);});
      }
    },
  };
}
