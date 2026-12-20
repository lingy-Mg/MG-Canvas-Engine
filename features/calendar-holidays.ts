import {offsetCalendarDate} from "../core/calendar-date.ts";

// State Council annual notices linked in docs/Editing.md. No extrapolation.
type Holiday={name:string;work:boolean};
const dates=new Map<string,Holiday>();
function schedule(year:number,breaks:readonly [string,number][],work:string[]){
  const names=["元旦","春节","清明","劳动节","端午","中秋","国庆"];
  for(const [index,[start,length]] of breaks.entries()){
    for(let i=0;i<length;i++){
      const day=offsetCalendarDate(year+"-"+start,i)!;
      dates.set(day,{name:year===2025&&index===6?"国庆中秋":names[index],work:false});
    }
  }
  for(const day of work)dates.set(year+"-"+day,{name:"调休上班",work:true});
}
schedule(2024,[["01-01",1],["02-10",8],["04-04",3],["05-01",5],["06-08",3],["09-15",3],["10-01",7]],
  ["02-04","02-18","04-07","04-28","05-11","09-14","09-29","10-12"]);
schedule(2025,[["01-01",1],["01-28",8],["04-04",3],["05-01",5],["05-31",3],["10-01",0],["10-01",8]],
  ["01-26","02-08","04-27","09-28","10-11"]);
schedule(2026,[["01-01",3],["02-15",9],["04-04",3],["05-01",5],["06-19",3],["09-25",3],["10-01",7]],
  ["01-04","02-14","02-28","05-09","09-20","10-10"]);
schedule(2027,[["01-01",3],["02-05",9],["04-03",3],["05-01",5],["06-09",1],["09-15",1],["10-01",7]],
  ["01-31","02-14","05-08","09-26","10-09"]);

export const calendarHoliday=(day:string):Readonly<Holiday>|undefined=>dates.get(day);
