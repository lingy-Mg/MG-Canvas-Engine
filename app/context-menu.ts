import {tr} from "./i18n.ts";
import type {MenuEntry} from "./react/workspace-ui.ts";

type Section=readonly (MenuEntry|undefined)[];

// A section is a set of related commands. Keep unavailable peers (e.g. at the
// top of the layer stack), but never render a whole section of disabled rows.
export function menuGroups(...sections:Section[]):MenuEntry[]{
  const items:MenuEntry[]=[];
  for(const section of sections){
    const visible=section.filter((item):item is MenuEntry=>!!item&&!item.hidden&&(!item.children||!!item.children.length));
    if(!visible.some(item=>!item.disabled&&!item.status&&!item.separator))continue;
    if(items.length)items.push({key:"before-"+visible[0].key,separator:true});
    items.push(...visible);
  }
  return items;
}

export function menuBranch(key:string,label:string,...sections:Section[]):MenuEntry{
  const children=menuGroups(...sections);
  return children.length===1?children[0]:{key,label,children};
}

type SelectionMenu={
  copy:MenuEntry;cut?:MenuEntry;paste?:MenuEntry;locks?:Section;
  actions?:Section;moreLabel?:string;duplicate?:MenuEntry;
  structure?:Section;layers?:Section;layerLabel?:string;layerTools?:Section;visibility?:MenuEntry;
  geometry?:readonly Section[];layout?:Section;
  output?:MenuEntry;remove?:MenuEntry;
};

/** One icon strip and at most eight text commands. Reserve space for whole
 * categories first, then promote object-specific actions in priority order.
 * Only leaf actions go into overflow, so a third level is never needed. */
export function selectionMenu(menu:SelectionMenu):MenuEntry[]{
  const [align,distribute,size,stack]=menu.geometry??[[],[],[],[]];
  const quick=(item:MenuEntry|undefined,icon:MenuEntry["quick"])=>item&&{...item,quick:icon};
  const [lock,...remainingLocks]=menu.locks??[];
  const actions=menuGroups([...(menu.actions??[]),...remainingLocks]);
  const categories=menuGroups([
    ...(menu.structure??[]),
    menuBranch("layer-order-actions",menu.layerLabel??tr("图层顺序"),menu.layers??[],menu.layerTools??[],[menu.visibility]),
    menuBranch("geometry-actions",tr("对齐与分布"),align,distribute),
    menuBranch("size-actions",tr("尺寸与排布"),size,stack,menu.layout??[]),
    menu.output,
  ]);
  const slots=8-categories.length-Number(!!menu.duplicate)-Number(!!menu.remove);
  const count=actions.length<=slots?actions.length:Math.max(0,slots-1);
  const overflow=menuBranch("object-actions",menu.moreLabel??tr("更多操作"),actions.slice(count));
  return menuGroups(
    [quick(menu.copy,"copy"),quick(menu.cut,"cut"),quick(menu.paste,"paste"),quick(lock,lock?.key==="unlock"?"unlock":"lock")],
    [...actions.slice(0,count),menu.duplicate],
    [overflow,...categories],
    [menu.remove&&{...menu.remove,danger:true}],
  );
}
