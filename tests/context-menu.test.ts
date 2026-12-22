import assert from "node:assert/strict";
import {test} from "node:test";
import {menuBranch,menuGroups,selectionMenu} from "../app/context-menu.ts";
import {geometryArrangeGroups,layerArrangeGroup,type ArrangeMenuCommand} from "../app/desktop-menus.ts";
import type {MenuEntry} from "../app/react/workspace-ui.ts";
import {arrangeCommands,canArrange} from "../features/arrange.ts";
import {EditorSession} from "../session/editor.ts";
import {mixed} from "./fixtures/mixed.ts";

const clipboard={copy:{key:"copy"},cut:{key:"cut"},paste:{key:"paste"},duplicate:{key:"duplicate"}};
const keys=(items:MenuEntry[])=>items.filter(row=>!row.separator).map(row=>row.key);

test("selection menus keep the same slots when individual editing commands change",()=>{
  for(const edit of ["text","image","table","ink","topic","component"]){
    const run=()=>{};
    const items=selectionMenu({...clipboard,output:menuBranch("output","复制与导出",[{key:"png"},{key:"svg"}]),
      layers:[{key:"front"},{key:"back"}],actions:[{key:edit,run}],locks:[{key:"lock"}],remove:{key:"delete"}});
    assert.deepEqual(keys(items),["copy","cut","paste","lock",edit,"duplicate","layer-order-actions","output","delete"]);
    assert.deepEqual(items.filter(item=>item.quick).map(item=>item.quick),["copy","cut","paste","lock"]);
    assert.equal(items.find(item=>item.key===edit)?.run,run);
    assert.equal(items.at(-1)?.danger,true);
    assert(!items.some(row=>row.children?.some(child=>child.children)));
  }
});

test("empty categories, disabled sets and their separators vanish while a valid peer keeps its position",()=>{
  const off={key:"front",disabled:true},back={key:"back"};
  const items=menuGroups([undefined],[{key:"a"}],[menuBranch("none","空",[off])],
    [{key:"hidden",hidden:true}],[off,back],[{key:"disabled",disabled:true}]);
  assert.deepEqual(items,[{key:"a"},{key:"before-front",separator:true},off,back]);
  assert.deepEqual(keys(selectionMenu({copy:clipboard.copy,cut:{...clipboard.cut,disabled:true},
    layers:[off],actions:[{key:"group",hidden:true}],locks:[{key:"unlock"}]})),["copy","cut","unlock"]);
  assert.equal(selectionMenu({...clipboard,locks:[{key:"unlock"}]})[3].quick,"unlock");
});

test("all legal layer, alignment, distribution and size operations remain reachable in one submenu",()=>{
  const editor=new EditorSession(mixed,{offset:{x:0,y:0},zoom:1});
  const commands=(rows:readonly ArrangeMenuCommand[])=>rows.map(([key,label])=>({key,label,disabled:!canArrange(editor,key)}));
  function inspect(){
    const menu=selectionMenu({...clipboard,layers:commands(layerArrangeGroup),geometry:geometryArrangeGroups.map(commands)});
    const entries=menu.flatMap(row=>row.children??[]).filter(row=>!row.disabled&&!row.separator);
    assert.deepEqual(keys(entries).sort(),arrangeCommands.filter(command=>canArrange(editor,command)).sort());
    assert(menu.every(item=>!item.children||item.children.length<=9));
    return menu;
  }
  editor.selectObjects(["shape-start","shape-choice"]);
  assert.equal(inspect().find(row=>row.key==="geometry-actions")?.children?.length,6);
  editor.select("picture",true);
  assert.equal(inspect().find(row=>row.key==="geometry-actions")?.children?.length,9);
  assert(editor.groupSelection());
  assert(!inspect().some(row=>row.key==="geometry-actions"||row.key==="size-actions"));
  editor.setLayerLocks(editor.selectedIds,true);
  assert.deepEqual(keys(inspect()),Object.keys(clipboard));
});

test("reserve categories and promote leaf commands within the eight-row limit, without losing an action",()=>{
  const pair=[{key:"a"},{key:"b"}];
  for(let n=1;n<=12;n++){
    const actions=Array.from({length:n},(_,index)=>({key:"action-"+index}));
    const items=selectionMenu({...clipboard,actions,layers:pair,geometry:[pair,pair,pair,pair],
      output:{key:"export"},remove:{key:"delete"},locks:[{key:"lock"},{key:"unlock"}]});
    const text=items.filter(row=>!row.separator&&!row.quick);
    assert.equal(text.length,8);
    assert.equal(text[0].key,"action-0");
    assert.equal(text[1].key,n===1?"unlock":"duplicate");
    const leaves=text.flatMap(row=>row.children??[row]);
    assert.deepEqual(keys(leaves).filter(key=>key.startsWith("action-")||key==="unlock"),[...keys(actions),"unlock"]);
    assert(!leaves.some(row=>row.children));
  }
  assert.deepEqual(keys(selectionMenu({copy:clipboard.copy,layers:[{key:"front",disabled:true}],visibility:{key:"hide"}})),["copy","hide"]);
});
