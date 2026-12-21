// Fictional, time-compressed exhibit. Every view reads the same frame, even after seeking.
export const stop = 48, launch = 6, split = 15, landed = 40, down = 47;
export const clamp = v => Math.max(0, Math.min(1, v));
export const mix = (a,b,u) => a+(b-a)*u;
export function smooth(a,b,x) {
  const t = clamp((x-a)/(b-a));
  return t*t*(3-2*t);
}
export const phases = [
  [0,"发射准备"], [6,"点火升空"], [15,"两级分离"], [19,"二级爬升"],
  [25,"返航下降"], [33,"开伞回收"], [40,"一级着陆"], [47,"全部回收"]
];
export const pad = n=>String(n).padStart(2,"0");
export function clock(t, digits=false){
  const ds=Math.round((t-launch)*10), n=Math.abs(ds);
  return "T"+(ds<0?"−":"+")+pad(Math.floor(n/600))+":"+pad(Math.floor(n/10)%60)+(digits?"."+n%10:"");
}
const track1 = [[6,0,0],[9,270,240],[15,4840,1080],[20,7400,0],[28,3310,-606],[35,292,-133],[38,24,-30],[40,0,0]];
const track2 = [[15,4840,1080],[19,10800,1570],[25,16200,0],[30,8650,-1920],[33,2570,-1590],[35,490,-332],[37,219,-44],[44,18,-12],[47,0,0]];
// Hermite keyframes keep the velocity readout continuous at the cinematic cuts.
function sample(track,t){
  const at=track.findIndex(([time])=>time>t);
  if(at<=0)return [0,0];
  const [a,y,u]=track[at-1], [b,z,v]=track[at], d=b-a, f=(t-a)/d;
  const c=d*u, q=3*(z-y)-2*c-v*d, r=2*(y-z)+c+v*d;
  return [y+f*(c+f*(q+f*r)),(c+f*(2*q+3*f*r))/d];
}
function fuel(t,a,b,n) {return n*clamp((t-a)/(b-a));}
export function telemetry(t, scenario="standard"){
  const [h,v]=sample(track1,t);
  const [y,w]=t<split?[h,v]:sample(track2,t);
  const low=scenario==="reserve";
  const rate=low?.74:1;
  const first=(low?83:100)-fuel(t,5.4,15,64)-fuel(t,20,22,6)-fuel(t,33,40,low?11:18);
  const second=100-fuel(t,15.8,24.5,81)-fuel(t,26,27,4);
  const part=(height,speed,left,thrust,status,temp)=>({
    h:Math.max(0,height*rate), v:speed*rate, fuel:left, thrust, status, temp:Math.round(temp)
  });
  return [
    part(h,v,first, (smooth(5.35,5.98,t)*(1-smooth(14.65,15,t))+
        .56*smooth(20,20.4,t)*(1-smooth(21.7,22,t))+
        smooth(33,35,t)*(1-smooth(39.7,40,t))),
      t<5.4?"待机":t<15?"点火":t<20?"滑行":t<33?"返航":t<40?"减速":"着陆",
      21+110*smooth(5,15,t)+102*smooth(22,29,t)-185*smooth(29,42,t)),
    part(y,w,second, smooth(15.8,16.3,t)*(1-smooth(23.4,24.5,t))+.15*smooth(26,26.2,t)*(1-smooth(26.8,27,t)),
      t<15?"待机":t<15.8?"分离":t<25?"爬升":t<33?"返航":t<47?"伞降":"着陆",
      21+64*smooth(6,15,t)+126*smooth(16,24,t)+180*smooth(26,31,t)-353*smooth(31,47,t))
  ];
}
export function mission(t,scenario="standard",follow="auto"){
  t=Math.max(0,Math.min(t,stop));
  const parts=telemetry(t,scenario);
  const stage= t<split?0:follow==="auto"?(t>=35.5&&t<40.8?0:1):Number(follow);
  const index=phases.findLastIndex(([at])=>at<=t);
  const low=scenario==="reserve", lost=scenario==="outage"&&t>=21&&t<24;
  const events=[
    [0,low?"一级余量偏低，启用低空演示":"发射台就绪，等待启动"],
    [.1,"自检开始，正在校验两级连接"],[1.5,"遥测在线，回收系统自检通过"],
    [3,"支撑臂已撤离，进入倒计时"], [5.4,"点火，尾焰建立"],[6,"离开发射台，一级上升"],
    [9,"穿过低空云层，镜头切换至跟拍"],[14.65,"一级关机，准备分离"],
    [15,"两级分离，开始独立跟踪"],[15.8,"二级点火，一级滑行"],
    [20,"一级进入返航段"],[25,"二级到达最高点，开始返回"],
    [28,"二级进入稠密云层"],[33,"二级开伞，一级开始着陆减速"],
    [35.5,"一级展开支腿，进入着陆视角"],[40,"一级已回收，二级继续伞降"],
    [42,"二级接近地面，缓冲支架展开"],[47,"两级均已着陆，回收完成"]
  ];
  if(scenario==="outage")events.push([21,"遥测中断，画面继续跟踪"],[24,"遥测恢复，补传完成"]);
  if(low)events.push([34,"一级燃料偏低，进入余量提示"]);
  events.sort((a,b)=>a[0]-b[0]);
  return {t,parts,stage,focus:parts[stage],index,lost,low,
    events, event:events.findLast(([at])=>at<=t),
    title:t>0&&t<3?"系统自检":t>=3&&t<5.4?"发射倒计时":t>=5.4&&t<6?"点火":phases[index][1]};
}
