import {readings} from "./晨星读数"

// Bindings supplied by the program host, local to this example.
type Part={x:number;y:number;fill:string;stroke:string}
type Group={visible:boolean;children:Part[];transform(dx:number,dy:number,scale:number,angle:number,x:number,y:number):void}
type Display={text:string;color:string}
declare const canvas:{
  get(id:`group-${string}`):Group
  get(id:"speed"|"scenario"|"repeat"):{value:string}
  get(id:"cursor"|"markerA"|"markerB"):{move(x:number,y:number):void}
  get(id:string):Display
}
declare const self:{data:{lift:number;missions:number;opened:number}}
declare const event:{type:"press"|"frame";playing:boolean;time:number}
declare const state:{phase:string}
declare const timeline:{pause():void;resume():void;play(seconds:number,speed:number,repeat:boolean):void}

if(event.type==="press"){
  if(event.playing)timeline.pause()
  else if(event.time>0&&event.time<60)timeline.resume()
  else {
    self.data.missions++
    self.data.opened=-1
    timeline.play(60,Number(canvas.get("speed").value),canvas.get("repeat").value==="true")
  }
}

if(event.type==="frame"){
  const t:number=event.time
  const m=readings(t,canvas.get("scenario").value,self.data.opened)
  const ease=(from:number,to:number)=>{
    const k=Math.max(0,Math.min(1,(t-from)/(to-from)))
    return k*k*(3-2*k)
  }

  // Derive each pivot from its own first path. Copies can live anywhere on the board.
  function place(group:Group,dx:number,dy:number,angle=0,scale=1){
    const origin=group.children[0]
    if(scale<0.01)group.visible=false
    else group.transform(dx,dy,scale,angle,origin.x,origin.y)
    return (child:Group,y:number,size:number,anchor=0)=>{
      const pivot=child.children[0], r=angle*Math.PI/180, offset=y-anchor*size
      const x1=origin.x+dx-Math.sin(r)*offset
      const y1=origin.y+dy+Math.cos(r)*offset
      if(size<0.01)child.visible=false
      else child.transform(x1-pivot.x,y1-pivot.y,size,angle,pivot.x,pivot.y)
    }
  }
  const lift=Math.max(160,Math.min(198,self.data.lift))*m.gain
  const leftY=-lift*(ease(6,22)-ease(22,49))-4*ease(44,49)
  const rightY=-lift*ease(6,22)-26*m.gain*ease(17,30)+(136+lift+26*m.gain)*ease(30,58)
  const bank=Math.sin(Math.PI*ease(17,34))
  place(canvas.get("group-arm"),0,0,0,1-0.72*ease(1,7))
  const stage=place(canvas.get("group-stage"),-360*ease(17,36),leftY,-24*bank)
  const pod=place(canvas.get("group-pod"),360*ease(17,39),rightY,20*bank)

  // Shared local anchors keep the moving parts aligned while each body banks.
  const pulse=6.3+0.7*Math.sin(47*t)+0.6*Math.sin(32*t)
  const flame=ease(6,9)*(1-ease(15,17))+0.54*ease(33,36)*(1-ease(42,47))
  stage(canvas.get("group-plume"),68,Math.min(Math.max(0,-leftY)/18.5,pulse*flame),-3)
  stage(canvas.get("group-feet"),40,4*ease(38,44))
  pod(canvas.get("group-jet"),58,pulse*ease(21,23)*(1-ease(28,30)),-3)
  const span=Math.max(0,Math.min(7.5,(336+rightY-109)/21.5))*ease(m.start,m.start+2)*(1-ease(56,58))
  pod(canvas.get("group-chute"),-88,span,9)
  place(canvas.get("group-mist"),0,-18*ease(5,12),0,6*ease(5,8)*(1-ease(9,13)))
  canvas.get("countdown").text=t>=3&&t<6?String(6-Math.floor(t)):""

  function tank(display:Display,bar:Group,amount:number,tint:string){
    display.text=amount+"%"
    display.color=amount<15?"#FF7661":tint
    bar.children.forEach((segment,i)=>{
      const color=i<Math.ceil(amount/5)?display.color:"#344D66"
      segment.fill=color
      segment.stroke=color
    })
  }
  tank(canvas.get("fuelA"),canvas.get("group-tankA"),m.first,"#FFA061")
  tank(canvas.get("fuelB"),canvas.get("group-tankB"),m.second,"#7EE0CE")
  canvas.get("elapsed").text=t.toFixed(1)+" / 60 s"
  canvas.get("callSign").text="DAWN   /   10     •     "+(t>=60?"已结束":event.playing?"任务中":"已暂停")
  canvas.get("clockFace").text=m.clock
  canvas.get("phaseLabel").text=m.phase
  canvas.get("phaseLabel").color=m.lost||m.waiting?"#FFB960":"#7EE0CE"
  canvas.get("heightA").text=m.lost?"—":Math.round(m.a)+" m"
  canvas.get("heightB").text=m.lost?"—":Math.round(m.b)+" m"
  canvas.get("summary").text=m.lost?"等待信号恢复":"电量  "+m.battery+"%      舱温  "+m.temp+" °C"
  canvas.get("prompt").text=m.tip

  canvas.get("group-standard").visible=m.gain===1
  canvas.get("group-reduced").visible=m.gain!==1
  canvas.get("cursor").move(16*t,0)
  canvas.get("markerA").move(16*t,-m.a/240)
  canvas.get("markerB").move(16*t,-m.b/240)
  state.phase=m.phase
}
