const dayLength=86_400_000;
export const MIN_CALENDAR_DATE="0001-01-01",MAX_CALENDAR_DATE="9999-12-31";

/** A calendar date is independent of the system time zone and daylight saving. */
export function calendarDay(value:unknown):number|undefined{
  if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/u.test(value)||value<MIN_CALENDAR_DATE||value>MAX_CALENDAR_DATE)return;
  const time=Date.parse(value+"T00:00:00.000Z");
  if(Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===value)return time/dayLength;
}

export const calendarDate=(day:number)=>new Date(day*dayLength);
export const dayFromCalendarDate=(date:Date)=>date.getTime()/dayLength;

export function validDateRange(date:unknown,endDate:unknown):boolean{
  if(date===undefined)return endDate===undefined;
  const start=calendarDay(date);
  return start!==undefined&&(endDate===undefined||(calendarDay(endDate)??-Infinity)>=start);
}

export function offsetCalendarDate(date:string,days:number):string|undefined{
  const start=calendarDay(date);
  if(start===undefined||!Number.isInteger(days))return;
  const day=start+days;
  if(day>=calendarDay(MIN_CALENDAR_DATE)!&&day<=calendarDay(MAX_CALENDAR_DATE)!)return calendarDate(day).toISOString().slice(0,10);
}
