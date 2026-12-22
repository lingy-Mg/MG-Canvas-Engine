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

export function menuBranch(key:string,label:string,glyph:string,...sections:Section[]):MenuEntry{
  return {key,label,glyph,children:menuGroups(...sections)};
}

type SelectionMenu={
  copy:MenuEntry;cut?:MenuEntry;paste?:MenuEntry;duplicate?:MenuEntry;
  output?:Section;
  layers?:Section;visibility?:MenuEntry;
  geometry?:readonly Section[];layout?:Section;
  groups?:Section;regions?:Section;
  structure?:Section;
  editing?:Section[];details?:Section;
  locks?:Section;remove?:MenuEntry;
};

/** Shared command order for canvas objects, multi-selections, topics and outline rows.
 * Add object-specific commands to editing, not to the root. Only two levels are rendered. */
export function selectionMenu(menu:SelectionMenu):MenuEntry[]{
  const [align,distribute,size,stack]=menu.geometry??[[],[],[],[]];
  const quick=(item:MenuEntry|undefined,glyph:string)=>item&&{...item,quick:true,glyph};
  return menuGroups(
    [quick(menu.copy,"copy"),quick(menu.cut,"cut"),quick(menu.paste,"paste"),quick(menu.duplicate,"duplicate")],
    menu.output??[],
    [
      menuBranch("layer-order-actions",tr("图层"),"layers",menu.layers??[],[menu.visibility]),
      menuBranch("geometry-actions",tr("对齐与分布"),"left",align,distribute),
      menuBranch("size-actions",tr("尺寸与排布"),"same-size",size,stack,menu.layout??[]),
      menuBranch("group-actions",tr("分组与区域"),"group",menu.groups??[],menu.regions??[]),
      ...(menu.structure??[]),
    ],
    [menuBranch("object-actions",tr("编辑与属性"),"sliders",...(menu.editing??[])),...(menu.details??[])],
    [...(menu.locks??[]),menu.remove&&{...menu.remove,glyph:"delete",danger:true}],
  );
}
