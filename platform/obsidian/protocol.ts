import type {ThemePreference} from "../theme.ts";
import type {RescueIssue} from "../../core/document-rescue.ts";
export type PreferenceChange = {type:"preference";key:string;value:string|null};

// Optional diagnostics cross the private port separately from project bytes.
// Both endpoints only use validated fields, never a recovery flag from the report.
export function rescueReport(value:unknown):readonly RescueIssue[]|undefined{
  if(!Array.isArray(value)||!value.length)return;
  const issues:RescueIssue[]=[];
  for(const row of value){
    if(!row||typeof row!=="object"||Array.isArray(row))return;
    const {path,reason,objectId,placeholder}=row;
    if(typeof path!=="string"||typeof reason!=="string"||
       objectId!==undefined&&typeof objectId!=="string"||
       placeholder!==undefined&&typeof placeholder!=="boolean")return;
    issues.push({path,reason,...(objectId!==undefined&&{objectId}),...(placeholder!==undefined&&{placeholder})});
  }
  return issues;
}

// Only plain data crosses this boundary. The editor never receives a Vault or a file handle.
export type NoteMedia={source:string;files:{path:string;name:string;data:ArrayBuffer}[]};
export type ExcerptCard = {id:string;link:string;label:string};
export type BoardQuery =
  | {action:"selection"|"outgoing"|"selected-outgoing"}
  | {action:"excerpts";ids?:string[]}
  | {action:"insert-note";link:string;body:string;x:number;y:number}
  | {action:"refresh";card:ExcerptCard;link:string;excerpt?:string};
export type BoardAnswer = {
  documentId?:string;
  retry?:boolean;
  selection?:string[];
  links?:{id:string;target:string}[];
  cards?:ExcerptCard[];
  refreshed?:ExcerptCard;
  error?:string;
};
export type ToBoard =
  | {type:"preview-update";data:ArrayBuffer;title:string}
  | {type:"load";data:ArrayBuffer;dark:boolean;theme?:ThemePreference;preview:boolean;title?:string;mode?:"lite"|"pro";preferences?:Record<string,string>;rescueIssues?:readonly RescueIssue[]}
  | {type:"theme";dark:boolean;theme?:ThemePreference}
  | PreferenceChange
  | {type:"rename";title:string}
  | {type:"focus";objectId:string}
  | {type:"query";request:BoardQuery;reply:MessagePort}
  | {type:"history"}
  | {type:"snapshot";id:number;flush?:boolean;savedRevision?:number}
  | {type:"saved";revision:number;message:string;archive?:Blob}
  | {type:"note";link:string;x:number;y:number;excerpt?:string;media?:NoteMedia}
  | {type:"text-drop";text:string;x:number;y:number}
  | {type:"file";path:string;data:ArrayBuffer;x:number;y:number}
  | {type:"markdown"};

export type BoardSnapshot = {data:ArrayBuffer;revision:number};
export type AnnouncementResource = "home" | "releases" | "guide";
export type HostShortcut = {type:"shortcut";key:"p"|"o"|"w"|"Tab";meta:boolean;shift:boolean};
export type FromBoard =
  | {type:"ready"}
  | {type:"rendering"}
  | {type:"loaded";recovered?:boolean}
  | {type:"changed";revision:number}
  | {type:"mode";mode:"lite"|"pro"}
  | {type:"theme";theme:ThemePreference}
  | PreferenceChange
  | HostShortcut
  | {type:"save"}
  | {type:"restore-copy";data:ArrayBuffer;automatic?:boolean;rescueIssues?:readonly RescueIssue[]}
  | ({type:"snapshot";id:number}&BoardSnapshot)
  | {type:"unchanged";id:number;revision:number}
  | {type:"open";link:string}
  | {type:"website";url:string}
  | {type:"vault-menu";x:number;y:number;noteId?:string}
  | {type:"announcement-link";resource:AnnouncementResource}
  | {type:"markdown";title:string;text:string}
  | {type:"error";message:string;id?:number};
