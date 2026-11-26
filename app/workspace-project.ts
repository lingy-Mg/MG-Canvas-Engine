import type {BoardDocument} from "../core/document.ts";
import {CommandError} from "../features/board-commands.ts";
import {AssetVault} from "../features/image-assets.ts";
import {encodeProjectWithPages,readProjectNames} from "../platform/project.ts";
import type {ProjectNames,ProjectPackage,ProjectPage,ProjectPages} from "../platform/project.ts";
import type {PageSessionState} from "../session/editor.ts";

export type PageSelector={id:string}|{index:number};
type PageSummary={id:string;title:string;index:number};
export type PageList={pages:PageSummary[];activePageId:string};
type PageState={vault:AssetVault;session:PageSessionState;viewport:Readonly<{width:number;height:number}>};

function withDocument(page:ProjectPage,document:BoardDocument,vault:AssetVault):ProjectPage{
  if(page.document===document)return page;
  const assets=page.document.assets===document.assets?page.assets:Object.keys(document.assets).map(id=>{
    const asset=vault.get(id);
    if(!asset)throw new Error("画板中的图片原始数据缺失。");
    return asset;
  });
  return {...page,document,assets};
}

/** Holds committed page data and only the inactive pages' editor state. */
export class WorkspaceProject{
  readonly names:ProjectNames;
  readonly title:string;
  readonly generation=Symbol("project");
  private pages:readonly ProjectPage[];
  private active:number;
  private revision=0;
  private savedRevision:number;
  private readonly paged:boolean;
  private readonly summaries:PageSummary[];
  private readonly inactive=new Map<number,PageState>();
  private captured?:{revision:number;project:ProjectPackage};

  constructor(project:ProjectPackage,saved:boolean,fallbackTitle=project.document.id){
    this.names=readProjectNames(project);
    this.title=this.names.title||this.names.fileName?.replace(/\.(mgcanvas|json)$/i,"").trim()||fallbackTitle;
    this.paged=project.pages!==undefined;
    this.pages=project.pages??[{id:project.document.id,title:this.title,
      document:project.document,assets:project.assets}];
    this.active=this.paged?this.pages.findIndex(page=>page.id===project.activePageId):0;
    this.summaries=this.pages.map(({id,title},i)=>({id,title,index:i+1}));
    this.savedRevision=saved?0:-1;
  }
  get activePage(){return this.pages[this.active];}
  get activePageId(){return this.activePage.id;}
  get dirty(){return this.savedRevision!==this.revision;}
  get modified(){return this.dirty&&this.revision>0;}
  get stamp(){return {generation:this.generation,revision:this.revision};}
  get pageFields():ProjectPages{return this.paged?{pages:this.pages,activePageId:this.activePageId}:{};}

  noteEdit(){this.revision++;}
  markSaved({generation,revision}:WorkspaceProject["stamp"]){
    if(generation===this.generation&&revision>this.savedRevision&&revision<=this.revision)this.savedRevision=revision;
  }
  listPages():PageList{
    return {pages:this.summaries.map(page=>({...page})),activePageId:this.activePageId};
  }
  activate(selector:PageSelector,current:PageState){
    const target="id" in selector?this.summaries.find(page=>page.id===selector.id):this.summaries[selector.index-1];
    if(!target)throw new CommandError("NOT_FOUND","工程中没有该页面。");
    const next=target.index-1;
    if(next===this.active)return;
    const page=this.pages[next],prior=this.inactive.get(next);
    const nextVault=prior?.vault??new AssetVault(page.assets);
    const committed=withDocument(this.activePage,current.session.history.doc,current.vault);
    if(committed!==this.activePage)this.pages=this.pages.map((item,i)=>i===this.active?committed:item);
    this.inactive.set(this.active,current);
    this.inactive.delete(next);
    this.active=next;
    this.revision++;
    return {page,vault:nextVault,prior};
  }
  schemaVersion(document:BoardDocument){
    return this.pages.reduce((version,page,i)=>i!==this.active&&page.document.schemaVersion>version?
      page.document.schemaVersion:version,document.schemaVersion);
  }
  encode(document:BoardDocument,vault:AssetVault,names:ProjectNames=this.names){
    const {pages,activePageId}=this.pageFields;
    return encodeProjectWithPages(document,vault,names,pages,activePageId);
  }
  capture(document:BoardDocument,vault:AssetVault):ProjectPackage{
    if(this.captured?.revision===this.revision)return this.captured.project;
    const active=withDocument(this.activePage,document,vault);
    const pages=this.paged?this.pages.map((page,i)=>i===this.active?active:page):undefined;
    const project={...this.names,document,assets:active.assets,...(pages?{pages,activePageId:active.id}:{})};
    this.captured={revision:this.revision,project};
    return project;
  }
}
