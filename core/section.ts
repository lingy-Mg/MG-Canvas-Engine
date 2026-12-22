import type {Box} from "./geometry.ts";

export const SECTION_COLORS=["slate","blue","teal","amber","violet"] as const;
export const SECTION_MIN={width:96,height:80};
export const SECTION_MAX_SIZE=1_000_000;
export const SECTION_TITLE_LIMIT=120;
export const SECTION_DESCRIPTION_LIMIT=400;
export const DEFAULT_SECTION_TITLE="未命名区域";

export type SectionObject=Box&Readonly<{
  kind:"section";transparent?:boolean;fontFamily?:import("./text-style.ts").TextFamily; id:string; rotation:0; title:string; description:string; color:typeof SECTION_COLORS[number];
}>;
