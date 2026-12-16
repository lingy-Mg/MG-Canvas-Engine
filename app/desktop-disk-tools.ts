import {DOCUMENT_SCHEMA_VERSIONS,isId,isRecord} from "../core/document.ts";
import type {BoardDocument} from "../core/document.ts";
import {CommandError,contentOperationDetails,executeBatch,operationFields,readBoard,reject} from "../features/board-commands.ts";
import {readBoardOutline} from "../features/board-outline.ts";
import {readBoardContext} from "../features/board-context.ts";
import type {ContextQuery} from "../features/board-context.ts";
import {AssetVault} from "../features/image-assets.ts";
import {EditorSession} from "../session/editor.ts";
import {encodeProject} from "../platform/project.ts";
import {encodeProjectArchive,isProjectArchive,readProjectInput,readProjectStructure} from "../platform/project-archive.ts";
import {diskReadSchema} from "../platform/canvas-tools.ts";
import {validateToolInput} from "../platform/canvas-tool-input.ts";

const projectCapabilities={
  documentSchemaVersions:DOCUMENT_SCHEMA_VERSIONS,
  formats:["archive-v1","editable-v3","legacy-v1"],
  features:["elementNotes","fieldValidationIssues"],
};
const fileImageFields=["assetId","path","value"];

async function readImageOperations(input:unknown,readImageFile?: (index:number)=>Promise<Uint8Array>){
  const imageFiles=new Map<number,Uint8Array>();
  if(!Array.isArray(input)||input.length>1000)return {operations:input,imageFiles};
  const operations:unknown[]=[];
  for(const [index,item] of input.entries()){
    if(!isRecord(item)||item.op!=="addImageFile"){operations.push(item);continue;}
    if(!readImageFile||typeof item.path!=="string"||!item.path||Object.keys(item).some(key=>key!=="op"&&!fileImageFields.includes(key))){
      const error=new CommandError("INVALID","Expected an addImageFile operation with assetId, path and value");
      error.operationIndex=index;
      error.path="arguments.operations["+index+"]";
      throw error;
    }
    imageFiles.set(index,await readImageFile(index));
    operations.push({op:"addImage",assetId:item.assetId,value:item.value});
  }
  return {operations,imageFiles};
}

function projectRequirements(doc:BoardDocument){
  const paths:string[]=[];
  let count=0;
  const note=(path:string)=>{count++;if(paths.length<100)paths.push(path+".note");};
  for(const id of doc.order){
    const item=doc.objects[id],path="objects."+id;
    if((item.kind==="shape"||item.kind==="connector")&&item.note!==undefined)note(path);
    if(item.kind==="mindmap")for(const topic of Object.values(item.topics))if(topic.note!==undefined)note(path+".topics."+topic.id);
  }
  return {schemaVersion:doc.schemaVersion,features:count?[{feature:"elementNotes",count,paths}]:[]};
}

/** The native CLI owns paths, revision checks and publication. The editor owns the document rules. */
export async function runDiskTool(command:string,options:Record<string,unknown>,input:Uint8Array,
  readImageFile?: (index:number)=>Promise<Uint8Array>):Promise<{report:Record<string,unknown>;output?:Blob}>{
  const args=options.arguments??{};
  if(!isRecord(args))reject("INVALID","Expected an argument object");
  if(command==="tools")return {report:{operations:{...operationFields,addImageFile:fileImageFields},read:diskReadSchema,
    operationDetails:contentOperationDetails,project:projectCapabilities,png:{region:true}}};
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
  if(command==="verify")return {report:{verified:true,documentId:doc.id,objectCount:doc.order.length,assetCount:project.assets.length,
    requirements:projectRequirements(doc)}};
  if(command!=="apply")reject("INVALID","Unknown disk tool");
  if(!isId(args.operationId)||typeof args.baseRevision!=="string"||args.label!==undefined&&typeof args.label!=="string"||
    Object.keys(args).some(key=>!["baseRevision","operationId","operations","label"].includes(key)))reject("INVALID","Expected a revision-checked edit batch");
  const editor=new EditorSession(doc,{offset:{x:0,y:0},zoom:1}),vault=new AssetVault(project.assets);
  const {operations,imageFiles}=await readImageOperations(args.operations,readImageFile);
  const {changed,results}=executeBatch(editor,vault,operations,args.label as string|undefined,{imageFiles});
  const report={changed,results,operationId:args.operationId};
  if(!changed)return {report};
  const output=isProjectArchive(input)?await encodeProjectArchive(editor.doc,vault,project):
    new Blob([encodeProject(editor.doc,vault,project,project.encoding)]);
  return {report,output};
}
