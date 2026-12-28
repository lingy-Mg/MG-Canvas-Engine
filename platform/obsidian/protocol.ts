import type {ThemePreference} from "../theme.ts";
export type PreferenceChange = {type:"preference";key:string;value:string|null};

// Only plain data crosses this boundary. The editor never receives a Vault or a file handle.
export type NoteMedia={source:string;files:{path:string;name:string;data:ArrayBuffer}[]};
export type ToBoard =
  | {type:"load";data:ArrayBuffer;dark:boolean;theme?:ThemePreference;preview:boolean;title?:string;mode?:"lite"|"pro";preferences?:Record<string,string>}
  | {type:"theme";dark:boolean;theme?:ThemePreference}
  | PreferenceChange
  | {type:"rename";title:string}
  | {type:"history"}
  | {type:"snapshot";id:number;flush?:boolean}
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
  | {type:"restore-copy";data:ArrayBuffer;automatic?:boolean}
  | ({type:"snapshot";id:number}&BoardSnapshot)
  | {type:"open";link:string}
  | {type:"announcement-link";resource:AnnouncementResource}
  | {type:"markdown";title:string;text:string}
  | {type:"error";message:string;id?:number};
