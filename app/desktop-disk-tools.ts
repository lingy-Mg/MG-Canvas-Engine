import {isId,isRecord} from "../core/document.ts";
import type {BoardDocument} from "../core/document.ts";
import {executeBatch,operationFields,readBoard,reject} from "../features/board-commands.ts";
import {readBoardOutline} from "../features/board-outline.ts";
import {readBoardContext} from "../features/board-context.ts";
import type {ContextQuery} from "../features/board-context.ts";
import {AssetVault} from "../features/image-assets.ts";
import {EditorSession} from "../session/editor.ts";
import {encodeProject} from "../platform/project.ts";
import {encodeProjectArchive,isProjectArchive,readProjectInput,readProjectStructure} from "../platform/project-archive.ts";
import {diskReadSchema} from "../platform/canvas-tools.ts";
import {validateToolInput} from "../platform/canvas-tool-input.ts";

/** The native CLI owns paths, revision checks and publication. The editor owns the document rules. */
export async function runDiskTool(command:string,options:Record<string,unknown>,input:Uint8Array):Promise<{report:Record<string,unknown>;output?:Blob}>{
  const args=options.arguments??{};
  if(!isRecord(args))reject("INVALID","Expected an argument object");
  if(command==="tools")return {report:{operations:operationFields,read:diskReadSchema}};
  if(command==="new"){
    const id=args.id??"board-"+crypto.randomUUID();
    if(!isId(id))reject("INVALID","Invalid board ID");
    const document:BoardDocument={schemaVersion:1,id,theme:"paper",order:[],objects:{},assets:{}};
    return {report:{documentId:id},output:await encodeProjectArchive(document,new AssetVault())};
  }
  if(command==="read"){
    validateToolInput(diskReadSchema,args);
    const outline=args.detail===undefined||args.detail==="outline";
    if(!outline&&["map","branch","depth","includeIds"].some(key=>Object.hasOwn(args,key)))reject("INVALID","Use detail:outline for outline options");
    const {document,title,fileName}=await readProjectStructure(input);
    if(args.detail==="full"){
      if(!Array.isArray(args.ids)||args.ids.length>10||args.kind||args.query!==undefined||args.offset!==undefined||args.limit!==undefined)
        reject("INVALID","Full disk reads require 1–10 object IDs");
      return {report:{objects:args.ids.map(id=>({id,object:readBoard(document,{id})}))}};
    }
    if(args.detail==="context")return {report:readBoardContext(document,args as ContextQuery,title??fileName)};
    if(!outline||args.ids||args.kind||args.query!==undefined)
      reject("INVALID","Use detail:outline for a directory or branch, or detail:context to search");
    return {report:readBoardOutline(document,args,title??fileName)};
  }
  const project=await readProjectInput(input),doc=project.document;
  if(command==="verify")return {report:{verified:true,documentId:doc.id,objectCount:doc.order.length,assetCount:project.assets.length}};
  if(command!=="apply")reject("INVALID","Unknown disk tool");
  if(!isId(args.operationId)||typeof args.baseRevision!=="string"||args.label!==undefined&&typeof args.label!=="string"||
    Object.keys(args).some(key=>!["baseRevision","operationId","operations","label"].includes(key)))reject("INVALID","Expected a revision-checked edit batch");
  const editor=new EditorSession(doc,{offset:{x:0,y:0},zoom:1}),vault=new AssetVault(project.assets);
  const {changed,results}=executeBatch(editor,vault,args.operations,args.label as string|undefined);
  const report={changed,results,operationId:args.operationId};
  if(!changed)return {report};
  const output=isProjectArchive(input)?await encodeProjectArchive(editor.doc,vault,project):
    new Blob([encodeProject(editor.doc,vault,project,project.encoding)]);
  return {report,output};
}
