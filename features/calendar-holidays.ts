import {calendarDay} from "../core/calendar-date.ts";
import {type CalendarObject,validHolidayName} from "../core/calendar.ts";

// Mainland Chinese civil dates. A festival marks one day, independent of leave.
const fixed=new Map([["01-01","元旦"],["05-01","劳动节"],["10-01","国庆节"]]);
const dated=new Map<string,string>();
function festivals(year:number,spring:string,qingming:string,dragonBoat:string,midAutumn:string){
  dated.set(year+"-"+spring,"春节");
  dated.set(year+"-"+qingming,"清明节");
  dated.set(year+"-"+dragonBoat,"端午节");
  dated.set(year+"-"+midAutumn,"中秋节");
}
// 紫金山天文台《日历资料》 (GB/T 33661-2017), in Beijing time.
// 正月初一、清明交节日、五月初五、八月十五。闰月不重复标注。
// https://pmo.cas.cn/xwdt2019/kpdt2019/202203/t20220309_6386774.html
festivals(2022,"02-01","04-05","06-03","09-10");
festivals(2023,"01-22","04-05","06-22","09-29");
festivals(2024,"02-10","04-04","06-10","09-17");
festivals(2025,"01-29","04-04","05-31","10-06");
festivals(2026,"02-17","04-05","06-19","09-25");
festivals(2027,"02-06","04-05","06-09","09-15");

// Provisional mainland almanac dates. Recheck against each new annual issue
// before moving it above this line. Sources are listed in docs/Editing.md.
festivals(2028,"01-26","04-04","05-28","10-03");
festivals(2029,"02-13","04-04","06-16","09-22");
festivals(2030,"02-03","04-05","06-05","09-12");

export function calendarHoliday(day:string,item?:CalendarObject):string{
  return item?.holidays?.[day]??dated.get(day)??fixed.get(day.slice(5))??"";
}

/** Merge only named dates. An explicit null restores the built-in name. */
export function editHolidays(item:CalendarObject,changes:Readonly<Record<string,unknown>>):CalendarObject{
  let updated:Record<string,string>|undefined;
  for(const [day,value] of Object.entries(changes)){
    if(calendarDay(day)===undefined||value!==null&&!validHolidayName(value))
      throw new Error("节日日期或名称无效，请使用有效日期和不超过 32 字的单行名称。");
    const name=value===null||value===calendarHoliday(day)?undefined:value;
    if(item.holidays?.[day]===name)continue;
    updated??={...item.holidays};
    if(name===undefined)delete updated[day];else updated[day]=name;
  }
  if(!updated)return item;
  if(Object.keys(updated).length)return {...item,holidays:updated};
  const {holidays,...plain}=item;
  return plain;
}
