import {language,tr} from "./i18n.ts";
import type {BoardDocument,Id,MindMap} from "../core/document.ts";
import {MAX_MIND_CELL_VALUE,MAX_MIND_DIMENSION_TITLE,MAX_MIND_TABLE_COLUMNS,validDimensionTitle} from "../core/mind-structure.ts";
import type {TopicRef} from "../features/mindmap.ts";
import {commitMindTableChange} from "../features/mindmap.ts";
import {changeTreeTableColumn,withTreeTableValue} from "../features/mindmap-table-data.ts";
import {topicStructureView} from "../features/mindmap-layout.ts";
import type {EditorSession} from "../session/editor.ts";
import type {LiveProperties} from "./property-draft.ts";
import {propertyWidget} from "./property-view.ts";

export function mindTableProperties(editor:EditorSession,map:MindMap,ref:TopicRef,live:LiveProperties,layout:HTMLElement,branch:HTMLElement){
  const get=(doc:BoardDocument)=>doc.objects[map.id] as MindMap;
  const scope=topicStructureView(map,ref.topicId),{rootId}=scope;
  if(scope.layout!=="tree-table")return;
  function actions(parent:HTMLElement){
    const body=document.createElement("div");body.className="mind-table-actions";parent.append(body);return body;
  }
  function button(body:HTMLElement,label:string,plan:(map:MindMap)=>MindMap,disabled=false){
    propertyWidget(body,{kind:"action",label,disabled,run:()=>{
      if(live.current())commitMindTableChange(editor,plan(get(editor.doc)),label);
    }});
  }
  function title(body:HTMLElement,text:string){
    const name=document.createElement("h3");name.textContent=text;body.append(name);
  }
  function dimensionInput(body:HTMLElement,name:string,caption:string,read:(map:MindMap)=>string,plan:(map:MindMap,value:string)=>MindMap){
    const field=document.createElement("div");field.className="transform-fields appearance-fields";body.append(field);
    const input=propertyWidget(field,{kind:"input",name,label:caption,caption}).querySelector("input")!;
    input.maxLength=MAX_MIND_DIMENSION_TITLE;
    live.input(input,"修改"+caption,doc=>read(get(doc)),doc=>validDimensionTitle(input.value)?plan(get(doc),input.value.trim()):undefined);
  }

  const columns=map.topics[rootId].structureData?.columns??[];
  if(ref.topicId===rootId)buttonsForColumns(columns);
  if(!columns.length)return;
  const values=actions(branch);
  title(values,tr("当前行数据"));
  for(const {id,title} of columns){
    const field=propertyWidget(values,{kind:"textarea",name:"treeValue-"+id,caption:title,maxLength:MAX_MIND_CELL_VALUE});
    const input=field.querySelector("textarea")!;
    live.input(input,"修改树型表格单元格",d=>get(d).topics[ref.topicId].structureData?.cells?.[id],d=>withTreeTableValue(get(d),rootId,ref.topicId,id,input.value));
    live.watch(()=>{
      const label=get(editor.doc).topics[rootId].structureData?.columns?.find(column=>column.id===id)?.title??title;
      input.setAttribute("aria-label",label);field.querySelector("span")!.textContent=label;
    });
  }
  function buttonsForColumns(columns:readonly {id:Id;title:string}[]){
    const table=actions(layout);
    title(table,tr("树型表格列"));
    button(table,tr("新增数据列"),m=>changeTreeTableColumn(m,rootId,"add"),columns.length>=MAX_MIND_TABLE_COLUMNS);
    columns.forEach(({id},i)=>{
      const item=actions(table);
      dimensionInput(item,"treeColumn-"+id,language()==="en"?`Column ${i+1} name`:`第 ${i+1} 列名称`,m=>m.topics[rootId].structureData?.columns?.find(col=>col.id===id)?.title??"",
        (m,value)=>changeTreeTableColumn(m,rootId,"rename",id,value));
      const row=actions(item);row.classList.add("mind-dimension-buttons");
      button(row,tr("左移列"),m=>changeTreeTableColumn(m,rootId,"left",id),i===0);
      button(row,tr("右移列"),m=>changeTreeTableColumn(m,rootId,"right",id),i===columns.length-1);
      button(row,tr("删除列"),m=>changeTreeTableColumn(m,rootId,"remove",id));
    });
  }
}
