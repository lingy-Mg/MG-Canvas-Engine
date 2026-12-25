// Only plain data crosses this boundary. The editor never receives a Vault or a file handle.
export type ToBoard =
  | {type:"load";data:ArrayBuffer;dark:boolean;preview:boolean;title?:string}
  | {type:"theme";dark:boolean}
  | {type:"rename";title:string}
  | {type:"snapshot";id:number;flush?:boolean}
  | {type:"saved";revision:number;message:string}
  | {type:"note";link:string;x:number;y:number}
  | {type:"markdown"};

export type BoardSnapshot = {data:ArrayBuffer;revision:number};
export type FromBoard =
  | {type:"ready"}
  | {type:"loaded"}
  | {type:"changed";revision:number}
  | {type:"save"}
  | ({type:"snapshot";id:number}&BoardSnapshot)
  | {type:"open";link:string}
  | {type:"markdown";title:string;text:string}
  | {type:"error";message:string;id?:number};
