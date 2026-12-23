import {calendarDay} from "./calendar-date.ts";
import type {Box} from "./geometry.ts";
import type {Id} from "./document.ts";
import type {TaskMember} from "./task-links.ts";

/** Each day holds plain text. Only nonempty days are stored, including months off screen. */
export type CalendarObject=Box & Readonly<{
  kind:"calendar";fontFamily?:import("./text-style.ts").TextFamily;id:Id;month:string;weekStart:0|1;weekends:boolean;lines:number;
  accent:string;background?:string;color?:string;entries:Readonly<Record<string,string>>;
  /** User-entered date labels. Keep the v12 field name and accept legacy empty values. */
  holidays?:Readonly<Record<string,string>>;
  taskLinks?:readonly TaskMember[];
}>;
export const MAX_DAY_TEXT=4000;
export const MAX_HOLIDAY_NAME=32;
export const validHolidayName=(value:unknown):value is string=>typeof value==="string"&&
  value.length<=MAX_HOLIDAY_NAME&&value===value.trim()&&!/[\u0000-\u001f\u007f\u2028\u2029]/u.test(value);
export const validMonth=(value:unknown):value is string=>
  typeof value==="string"&&value.length===7&&calendarDay(value+"-01")!==undefined;
const paint=(value:unknown)=>typeof value==="string"&&/^#[0-9a-f]{6}$/i.test(value);
export function validCalendar(row:Record<string,unknown>){
  const {entries,lines,holidays}=row;
  return validMonth(row.month)&&(row.weekStart===0||row.weekStart===1)&&typeof row.weekends==="boolean"&&
    typeof lines==="number"&&Number.isInteger(lines)&&lines>=1&&lines<=6&&paint(row.accent)&&
    (!("background" in row)||paint(row.background))&&(!("color" in row)||paint(row.color))&&
    (!("holidays" in row)||holidays!==null&&typeof holidays==="object"&&!Array.isArray(holidays)&&
      Object.entries(holidays).every(([date,name])=>calendarDay(date)!==undefined&&validHolidayName(name)))&&
    entries!==null&&typeof entries==="object"&&!Array.isArray(entries)&&
    Object.entries(entries).every(([day,text])=>calendarDay(day)!==undefined&&typeof text==="string"&&
      text.length>0&&text.length<=MAX_DAY_TEXT&&!text.includes("\r")&&text.split("\n").every(line=>line.trim()===line&&line.length));
}
