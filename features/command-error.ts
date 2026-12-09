export class CommandError extends Error {
  code:string;
  operationIndex?:number;
  path?:string;
  constructor(code:string,message:string){super(message);this.code=code;}
}
