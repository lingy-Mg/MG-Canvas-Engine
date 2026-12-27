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
import {mindGroup} from "./mind-inspector.ts";

export function mindTableProperties(editor:EditorSession,map:MindMap,ref:TopicRef,live:LiveProperties,layout:HTMLElement,branch:HTMLElement){
  const get=(doc:BoardDocument)=>doc.objects[map.id] as MindMap;
  const scope=topicStructureView(map,ref.topicId),{rootId}=scope;
  if(scope.layout!=="tree-table")return;
  const columnsOf=(m:MindMap)=>m.topics[rootId].structureData?.columns??[];
  const columns=columnsOf(map);
  if(ref.topicId===rootId)columnControls();
  if(!columns.length)return;
  const values=mindGroup(branch,"table",tr("当前行数据"));
  values.classList.add("mi-row-values");
  for(const {id,title} of columns){
    const field=propertyWidget(values,{kind:"textarea",name:"treeValue-"+id,caption:title,maxLength:MAX_MIND_CELL_VALUE});
    const input=field.querySelector("textarea")!;
    input.rows=1;
    live.input(input,"修改树型表格单元格",d=>get(d).topics[ref.topicId].structureData?.cells?.[id],d=>withTreeTableValue(get(d),rootId,ref.topicId,id,input.value));
    live.watch(()=>{
      const label=columnsOf(get(editor.doc)).find(column=>column.id===id)?.title??title;
      input.setAttribute("aria-label",label);
      field.querySelector("span")!.textContent=label;
      input.rows=Math.min(4,Math.max(1,input.value.split("\n").length));
    });
  }

  function columnControls(){
    const table=mindGroup(layout,"table",tr("树型表格列"),{count:columns.length+" / "+MAX_MIND_TABLE_COLUMNS});
    table.classList.add("mi-columns");
    table.dataset.miTable=rootId;
    const add=tr("新增数据列"),remove=tr("删除列");
    function commit(next:MindMap,label:string,focusId?:Id,select=false){
      if(!live.current())return;
      const panel=table.closest("#mind-panel-fields,#inspector");
      if(!commitMindTableChange(editor,next,label)||!panel)return;
      // A structural edit rebuilds the form. Follow the column by ID, not
      // its old row number, and leave newer user input alone.
      const generation=editor.generation;
      requestAnimationFrame(()=>{
        if(editor.generation!==generation||!panel.isConnected||editor.selection!==map.id)return;
        const list=panel.querySelector<HTMLElement>('.mi-columns[data-mi-table="'+CSS.escape(rootId)+'"]');
        if(!list?.getClientRects().length)return;
        const field=focusId&&list.querySelector<HTMLInputElement>('input[name="'+CSS.escape("treeColumn-"+focusId)+'"]');
        const target=field||list.querySelector<HTMLButtonElement>(".mi-column-add");
        if(!target||target.disabled)return;
        const active=document.activeElement;
        if(active&&active!==document.body&&!list.contains(active)&&active.id!=="canvas")return;
        target.focus({preventScroll:true});
        if(field&&select)field.select();
        target.scrollIntoView({block:"nearest"});
      });
    }
    propertyWidget(table,{kind:"action",label:add,glyph:"plus",className:"button mi-column-add",
      disabled:columns.length>=MAX_MIND_TABLE_COLUMNS,run:()=>{
        if(!live.current())return;
        const next=changeTreeTableColumn(get(editor.doc),rootId,"add");
        commit(next,add,columnsOf(next).at(-1)?.id,true);
      }});

    let pending:{id:Id;button:HTMLElement;before:MindMap;next:MindMap;focusId?:Id}|undefined;
    const ask=document.createElement("div"),message=document.createElement("span"),actions=document.createElement("div");
    ask.className="mi-column-confirm";ask.hidden=true;ask.setAttribute("role","group");
    actions.className="mi-pair";ask.append(message,actions);table.append(ask);
    function close(focus:boolean){
      const trigger=pending?.button;
      pending=undefined;ask.hidden=true;
      trigger?.setAttribute("aria-expanded","false");
      if(focus)trigger?.focus({preventScroll:true});
    }
    const cancel=propertyWidget(actions,{kind:"action",label:tr("取消"),run:()=>close(true)});
    propertyWidget(actions,{kind:"action",label:remove,className:"button mi-column-delete",run:()=>{
      if(!pending||!live.current())return;
      const {before,next,focusId}=pending;
      if(get(editor.doc)!==before){close(true);return;}
      close(false);commit(next,remove,focusId);
    }});
    ask.addEventListener("keydown",event=>{
      if(event.key==="Escape"&&!event.isComposing){event.preventDefault();event.stopPropagation();close(true);}
    });
    live.watch(()=>{if(pending&&pending.before!==get(editor.doc))close(false);});

    columns.forEach(({id},i)=>{
      const item=document.createElement("div"),index=document.createElement("span");
      item.className="mi-column";index.className="mi-column-num";index.textContent=String(i+1);index.setAttribute("aria-hidden","true");
      item.append(index);table.append(item);
      const label=language()==="en"?"Column "+(i+1)+" name":"第 "+(i+1)+" 列名称";
      const input=propertyWidget(item,{kind:"input",name:"treeColumn-"+id,label,className:"mi-column-name"}) as HTMLInputElement;
      input.maxLength=MAX_MIND_DIMENSION_TITLE;
      const name=(m:MindMap)=>columnsOf(m).find(col=>col.id===id)?.title??"";
      live.input(input,"修改树型表格列名",d=>name(get(d)),d=>validDimensionTitle(input.value)?
        changeTreeTableColumn(get(d),rootId,"rename",id,input.value.trim()):undefined);
      function command(action:"left"|"right"|"delete",caption:string,run:()=>void,disabled=false){
        const button=propertyWidget(item,{kind:"action",label:"",glyph:action==="delete"?"delete":"chevron",title:caption,
          className:"button mi-column-command mi-column-"+action,disabled,run});
        live.watch(()=>{
          const hint=caption+" · "+name(get(editor.doc));
          button.title=hint;button.setAttribute("aria-label",hint);
        });
        return button;
      }
      for(const move of ["left","right"] as const){
        const title=move==="left"?tr("左移列"):tr("右移列");
        command(move,title,()=>{
          if(live.current())commit(changeTreeTableColumn(get(editor.doc),rootId,move,id),title,id);
        },move==="left"?i===0:i===columns.length-1);
      }
      const trigger=command("delete",remove,()=>{
        if(!live.current())return;
        if(pending?.id===id){close(true);return;}
        close(false);
        const before=get(editor.doc),next=changeTreeTableColumn(before,rootId,"remove",id);
        const focusId=(columns[i+1]??columns[i-1])?.id;
        // Compare the actual delete plan so a nested table using the same
        // local key never contributes to the confirmation count.
        let count=0;
        for(const topic of Object.values(before.topics)){
          if(topic.structureData?.cells?.[id]&&!next.topics[topic.id].structureData?.cells?.[id])count++;
        }
        if(!count){commit(next,remove,focusId);return;}
        pending={id,button:trigger,before,next,focusId};
        const question=tr("删除「{name}」列及其中 {n} 个有内容的单元格？").replace("{n}",String(count)).replace("{name}",()=>name(before));
        ask.setAttribute("aria-label",question);message.textContent=question;
        trigger.setAttribute("aria-expanded","true");item.after(ask);ask.hidden=false;
        cancel.focus({preventScroll:true});ask.scrollIntoView({block:"nearest"});
      });
      trigger.setAttribute("aria-expanded","false");
    });
  }
}
