import type {Rect} from "../core/geometry.ts";
import {allocateId} from "../core/id.ts";
import {gridDimensions} from "../core/grid-metrics.ts";
import {DEFAULT_SECTION_TITLE,SECTION_MAX_SIZE,SECTION_MIN} from "../core/section.ts";
import type {SectionObject} from "../core/section.ts";

export const initialSectionBox=gridDimensions(16,11);
export const SECTION_HEADER_HEIGHT=36;
const expandedHeaderHeight=54;
type SectionGeometry=Pick<SectionObject,"at"|"width"|"height">;

export function createSection(geometry:SectionGeometry):SectionObject{
  return {...geometry,kind:"section",id:allocateId("section"),rotation:0,title:DEFAULT_SECTION_TITLE,description:"",color:"blue"};
}

export function sectionAround(bounds:Rect):SectionGeometry|undefined{
  const padding=24;
  const at={x:Math.floor(bounds.min.x-padding),y:Math.floor(bounds.min.y-padding-expandedHeaderHeight)};
  const width=Math.max(SECTION_MIN.width,Math.ceil(bounds.max.x+padding-at.x));
  const height=Math.max(SECTION_MIN.height,Math.ceil(bounds.max.y+padding-at.y));
  if(Number.isFinite(width)&&Number.isFinite(height)&&width<=SECTION_MAX_SIZE&&height<=SECTION_MAX_SIZE)return {at,width,height};
}

export function sectionHeaderHeight(section:SectionObject):number{
  return section.description.trim()?expandedHeaderHeight:SECTION_HEADER_HEIGHT;
}

export function sectionContent(section:SectionObject):Rect{
  return {min:{x:section.at.x,y:section.at.y+sectionHeaderHeight(section)},
    max:{x:section.at.x+section.width,y:section.at.y+section.height}};
}

export function sectionContains(area:Rect,bounds:Rect):boolean{
  return area.min.x<=bounds.min.x&&area.min.y<=bounds.min.y&&bounds.max.x<=area.max.x&&bounds.max.y<=area.max.y;
}
