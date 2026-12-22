// Fictional display values for a 60-second animation. No real flight model.
import {A,B} from "./高度曲线"

function sample(t:number, points:number[]){
  for(let i=2;i<points.length;i+=2){
    if(t>points[i])continue
    const u=Math.max(0,(t-points[i-2])/(points[i]-points[i-2]))
    return points[i-1]*(1-u)+points[i+1]*u
  }
  return points.at(-1)!
}

export function readings(t:number,mode:string,opened:number){
  const low=mode==="低燃料", gain=low?0.8:1
  const manual=mode==="手动回收"
  const start=manual?(opened<0?46:opened):40
  const lost=mode==="信号中断"&&t>=22&&t<27
  const waiting=manual&&t>=38&&t<start
  const phase=lost?"正在重连":waiting?"等待开伞":
    t<6?"发射准备":t<17?"点火升空":t<30?"两级分离":
    t<49?"分段回收":t<58?"一级着陆":"任务完成"
  const tip=lost?"遥测暂时中断，第 27 秒恢复。":
    waiting?"现在可开伞，46 秒将自动接管。":
    t<6?(low?"一级燃料偏低，最高高度降低 20%。":"发射台已就绪，抱臂正在撤离。"):
    t<17?"一级发动机工作中。":
    t<30?"两级分离，返回舱继续爬升。":
    t<start?"一级正在返航，准备展开降落伞。":
    t<49?(manual&&opened<0?"已自动开伞，一级即将着陆。":"已开伞，一级即将着陆。"):
    t<58?"一级着陆，等待返回舱回收。":
    low?"回收成功，最高 14.4 km。":"回收成功，最高 18 km。"
  return {
    gain,start,lost,waiting,phase,tip,
    clock:"T"+(t<6?"−":"+")+"00:"+Math.abs(t-6).toFixed(1).padStart(4,"0"),
    a:sample(t,A)*gain, b:sample(t,B)*gain,
    first:Math.round(sample(t,[0,100,6,100,17,46,33,46,42,24,48,16]))-(low?14:0),
    second:Math.round(sample(t,[0,100,18,100,30,34,35,34,40,26])),
    battery:Math.round(100-18*t/60),
    temp:Math.round(sample(t,[0,21,17,34,30,25,40,41,58,19]))
  }
}
