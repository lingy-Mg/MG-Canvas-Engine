import {tr} from "./i18n.ts";
import {applyDownstreamLayout,planDownstreamLayout} from "../features/downstream-layout.ts";
import type {DownstreamPlan} from "../features/downstream-layout.ts";
import type {EditorSession} from "../session/editor.ts";
import type {DrawGroup} from "../scene/board.ts";
import type {SceneProjection} from "../scene/projector.ts";

/** The preview is painted only on screen. The selected anchor and the document stay authoritative for other commands. */
export class DownstreamAction{
  private plan?:DownstreamPlan;
  patch?:ReadonlyMap<string,DrawGroup>;
  get scope(){return this.plan?.scope;}
  get poses(){return this.plan?.state==="planned"?[...this.plan.nodes,...this.plan.lines]:undefined;}
  get hint(){
    if(this.plan?.state==="planned")return tr("预览 ")+this.plan.scope.length+tr(" 个后续节点 · 起点固定 · 点按应用 · Esc 取消");
    return this.plan?.message;
  }
  constructor(private editor:EditorSession,private scene:SceneProjection,private refresh:()=>void){}
  preview(){
    this.plan=planDownstreamLayout(this.editor,this.scene);
    if(this.plan.state==="planned")this.patch=this.scene.overlay({objects:new Map([...this.plan.nodes,...this.plan.lines].map(item=>[item.id,item]))});
    this.refresh();
    return this.plan;
  }
  apply(){
    const plan=this.plan;if(!plan)return;
    this.cancel();
    return applyDownstreamLayout(this.editor,plan).message;
  }
  cancel(){
    if(!this.plan)return;
    this.plan=undefined;this.patch=undefined;this.refresh();
  }
}
