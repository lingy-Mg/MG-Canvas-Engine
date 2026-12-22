import {language,tr} from "./i18n.ts";
import type {BoardDocument,MindMap} from "../core/document.ts";
import {MAX_MIND_CELL_VALUE,MAX_MIND_DIMENSION_TITLE,MAX_MIND_TABLE_COLUMNS,validDimensionTitle} from "../core/mind-structure.ts";
import type {TopicRef} from "../features/mindmap.ts";
import {addMatrixColumn,commitMindTableChange} from "../features/mindmap.ts";
import {changeMatrixRow,changeTreeTableColumn,materializeMatrixRows,withTreeTableValue} from "../features/mindmap-table-data.ts";
import {topicStructureView} from "../features/mindmap-layout.ts";
import type {EditorSession} from "../session/editor.ts";
import type {LiveProperties} from "./property-draft.ts";
import {propertyWidget} from "./property-view.ts";

export function mindTableProperties(editor:EditorSession,map:MindMap,ref:TopicRef,live:LiveProperties,layout:HTMLElement,branch:HTMLElement){
  const get=(doc:BoardDocument)=>doc.objects[map.id] as MindMap;
  const rootId=topicStructureView(map,ref.topicId).rootId;
  function actions(parent:HTMLElement){
    const body=document.createElement("div");body.className="mind-table-actions";parent.append(body);return body;
  }
  function button(body:HTMLElement,label:string,plan:(map:MindMap)=>MindMap,disabled=false,removesTopics=false){
    return propertyWidget(body,{kind:"action",label,disabled,run:()=>{
      if(live.current())commitMindTableChange(editor,plan(get(editor.doc)),label,removesTopics);
    }}) as HTMLButtonElement;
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
  const table=actions(layout),values=actions(branch);
  title(table,tr("树型表格列"));
  buttonsForColumns();
  live.watch(()=>{
    const current=topicStructureView(get(editor.doc),ref.topicId),shown=current.layout==="tree-table";
    table.hidden=!shown||ref.topicId!==rootId;values.hidden=!shown||!columns.length;
  });
  function buttonsForColumns(){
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
    if(columns.length)title(values,tr("当前行数据"));
    for(const {id,title} of columns){
      const field=propertyWidget(values,{kind:"textarea",name:"treeValue-"+id,caption:title,maxLength:MAX_MIND_CELL_VALUE});
      const input=field.querySelector("textarea")!;
      live.input(input,"修改树型表格单元格",d=>get(d).topics[ref.topicId].structureData?.cells?.[id],d=>withTreeTableValue(get(d),rootId,ref.topicId,id,input.value));
      live.watch(()=>{
        const label=get(editor.doc).topics[rootId].structureData?.columns?.find(column=>column.id===id)?.title??title;
        input.setAttribute("aria-label",label);field.querySelector("span")!.textContent=label;
      });
    }
  }

  const matrix=actions(layout),rows=map.topics[rootId].structureData?.rows;
  title(matrix,tr("矩阵行列"));
  const tools=actions(matrix);tools.classList.add("mind-dimension-buttons");
  button(tools,tr("新增矩阵行"),m=>changeMatrixRow(m,rootId,"add"));
  button(tools,tr("新增矩阵列"),m=>addMatrixColumn(m,rootId));
  if(!rows&&map.topics[rootId].childIds.some(id=>map.topics[id].childIds.length)){
    button(matrix,tr("编辑现有行标题"),m=>materializeMatrixRows(m,rootId));
  }
  if(rows?.length){
    let selectedId=map.topics[ref.topicId].structureData?.rowId;
    if(!rows.some(row=>row.id===selectedId))selectedId=rows[0].id;
    const field=document.createElement("div");field.className="transform-fields appearance-fields";matrix.append(field);
    const select=propertyWidget(field,{kind:"select",name:"matrixRow",caption:tr("选择要管理的行"),values:rows.map(({id,title})=>[id,title])}).querySelector("select")!;
    const input=propertyWidget(field,{kind:"input",name:"matrixRowTitle",label:tr("行标题"),caption:tr("行标题")}).querySelector("input")!;
    input.maxLength=MAX_MIND_DIMENSION_TITLE;
    const controls=actions(matrix);controls.classList.add("mind-dimension-buttons");
    const up=button(controls,tr("上移矩阵行"),m=>changeMatrixRow(m,rootId,"up",selectedId));
    const down=button(controls,tr("下移矩阵行"),m=>changeMatrixRow(m,rootId,"down",selectedId));
    button(controls,tr("删除矩阵行"),m=>changeMatrixRow(m,rootId,"remove",selectedId),false,true);
    live.input(input,"修改矩阵行标题",d=>get(d).topics[rootId].structureData?.rows?.find(row=>row.id===selectedId)?.title,
      d=>validDimensionTitle(input.value)?changeMatrixRow(get(d),rootId,"rename",selectedId,input.value.trim()):undefined);
    select.addEventListener("change",()=>{selectedId=select.value;live.sync();});
    live.watch(()=>{
      const current=get(editor.doc).topics[rootId].structureData?.rows??[],index=current.findIndex(row=>row.id===selectedId);
      const titles=new Map(current.map(row=>[row.id,row.title]));
      for(const option of select.options)option.textContent=titles.get(option.value)??option.textContent;
      select.value=selectedId??"";up.disabled=index<=0;down.disabled=index<0||index>=current.length-1;
    });
  }
  live.watch(()=>{matrix.hidden=ref.topicId!==rootId||topicStructureView(get(editor.doc),ref.topicId).layout!=="matrix";});
}
