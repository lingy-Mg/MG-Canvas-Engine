import {calendarDay} from "../core/calendar-date.ts";
import {type CalendarObject,validHolidayName} from "../core/calendar.ts";

// The v12 holidays field stores user-entered date labels only.
export function calendarHoliday(day:string,item?:CalendarObject):string{
  return item?.holidays?.[day]??"";
}

/** Merge named dates only. Empty strings and null both clear the label. */
export function editHolidays(item:CalendarObject,changes:Readonly<Record<string,unknown>>):CalendarObject{
  let updated:Record<string,string>|undefined;
  for(const [day,value] of Object.entries(changes)){
    if(calendarDay(day)===undefined||value!==null&&!validHolidayName(value))
      throw new Error("日期标注无效，请使用有效日期和不超过 32 字的单行标注。");
    const name=value===null||value===""?undefined:value;
    if(item.holidays?.[day]===name)continue;
    updated??={...item.holidays};
    if(name===undefined)delete updated[day];else updated[day]=name;
  }
  if(!updated)return item;
  // Legacy empty entries alone need no v12 field once the last label is cleared.
  if(Object.values(updated).some(Boolean))return {...item,holidays:updated};
  const {holidays,...plain}=item;
  return plain;
}
