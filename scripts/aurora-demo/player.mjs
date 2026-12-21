import {mission,telemetry,stop,split,landed,down,clock,pad,phases} from "./timeline.mjs";
import {createRenderer,renderFrame} from "./flight.mjs";
const $=id=>document.getElementById(id);
const icons={
  check:"M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M7 12l3 3 7-7",
  settings:"M4 7h4m4 0h8M4 17h8m4 0h4 M12 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M16 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  down:"M6 9l6 6 6-6",moon:"M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z",
  mute:"M11 4 5 9H2v6h3l6 5zM16 9l6 6m0-6-6 6", volume:"M11 4 5 9H2v6h3l6 5zM16 8q4 4 0 8M19 4q7 8 0 16",
  expand:"M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5",clock:"M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 6v6l4 2",
  signal:"M2 12h5l3-8 4 16 3-8h5",drop:"M12 2S5 10 5 14a7 7 0 0 0 14 0c0-4-7-12-7-12ZM9 14q0 3 3 3",
  reset:"M3 4v6h6M3 10a9 9 0 1 1 2 8",zoom:"M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M16 16l6 6M6 10h8M10 6v8",
  loop:"M16 2l4 4-4 4m4-4H8q-5 0-5 5M8 22l-4-4 4-4m-4 4h12q5 0 5-5",
  track:"M3 17V7m6 12V5m6 12V7m6 8V9",list:"M8 6h13M8 12h13M8 18h13M3 6h.5M3 12h.5M3 18h.5",
  swap:"M3 7h17l-4-4M21 17H4l4 4",close:"M5 5l14 14M19 5 5 19",save:"M12 3v12m-5-5 5 5 5-5M3 16v5h18v-5",
  launch:"M8 15l-5-1 4-4 3 .1M9 16l-1 4-4 1 1-4Zm1-4Q15 2 22 2q0 7-10 12ZM14 14v3l-4 4-1-5",
  play:"M6 4l13 8-13 8z",pause:"M6 4h4v16H6zM14 4h4v16h-4z"
};
function icon(id){return '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[id]+'"/></svg>';}
document.querySelectorAll("[data-icon]").forEach(el=>el.innerHTML=icon(el.dataset.icon));
const scene=createRenderer();
let t=0, playing=false, rate=1, follow="auto", scenario="standard";
let night=false, zoom=false, sound=false, loop=false, frame=0, dirty=true, interval=0, wind=0;
let audio,rumble;
function enableSound(){
  if(!audio){
    audio=new AudioContext();
    const buffer=audio.createBuffer(1,audio.sampleRate*2,audio.sampleRate);
    const data=buffer.getChannelData(0);
    for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;
    const src=audio.createBufferSource();src.buffer=buffer;src.loop=true;
    const low=audio.createBiquadFilter();low.type="lowpass";low.frequency.value=220;
    rumble=audio.createGain();rumble.gain.value=0;
    src.connect(low).connect(rumble).connect(audio.destination);src.start();
  }
  audio.resume();
}
function beep(hz=620,len=.13,gain=.08){
  if(!sound||!audio)return;
  const o=audio.createOscillator(), g=audio.createGain(),at=audio.currentTime;
  o.frequency.value=hz;g.gain.setValueAtTime(gain,at);
  g.gain.exponentialRampToValueAtTime(.0001,at+len);
  o.connect(g).connect(audio.destination);o.start();o.stop(at+len);
}
function engine(m){
  if(!rumble)return;
  const drive=sound&&playing&&!document.hidden ? .08+.86*m.focus.thrust:0;
  rumble.gain.setTargetAtTime(drive,audio.currentTime,.055);
}
const x=t=>t/stop*300,y=h=>83-78*h/16200;
let plot;
function plotPaths(){
  plot=[0,1].map(i=>Array.from({length:stop*5+1},(_,k)=>{
    const tx=k/5;
    return (k===0?"M":"L")+x(tx).toFixed(2)+" "+y(telemetry(tx,scenario)[i].h).toFixed(2);
  }));
  for(let i=0;i<2;i++)$("plan"+i).setAttribute("d",plot[i].join(" "));
  if(scenario==="outage")for(const points of plot)points[120]="M"+points[120].slice(1);
}
function chart(m){
  $("needle").setAttribute("d","M"+x(t)+" 1v83");
  for(let i=0;i<2;i++){
    const end=Math.floor(t*5)+1;
    const actual=scenario==="outage"?plot[i].slice(0,Math.min(105,end)).concat(plot[i].slice(120,end)):plot[i].slice(0,end);
    $("done"+i).setAttribute("d",actual.join(" "));
    $("point"+i).setAttribute("cx",x(t));
    $("point"+i).setAttribute("cy",y(m.parts[i].h));
    $("point"+i).setAttribute("opacity",m.lost||i===1&&t<split?0:1);
  }
}
const labels=["准备","升空","分离","爬升","返航","开伞","一级着陆","回收"];
const ticks=phases.map(([at,name],i)=>{
  const b=document.createElement("button");b.style.left=at/stop*100+"%";
  b.textContent=labels[i];b.title=clock(at)+"  "+name;
  b.onclick=()=>seek(at);$("milestones").append(b);return b;
});
function record(m){
  const active=m.event[0];
  $("entries").replaceChildren(...m.events.map(([at,desc])=>{
    const b=document.createElement("button"),time=document.createElement("span");
    time.textContent=clock(at,true);b.append(time,desc);
    b.className=at>t?"future":at===active?"current":"";
    b.onclick=()=>{$("logbook").close();seek(at);};return b;
  }));
}
function exportCSV(){
  const lines=["演示时刻(s),级段,模拟高度(m),模拟垂直速度(m/s),燃料(%),外壳温度(°C),状态"];
  for(let k=0;k<=t*5;k++){
    const m=mission(k/5,scenario);
    m.parts.forEach((p,i)=>lines.push([m.t,i+1,...(m.lost?["","","","","遥测中断"]:
      [p.h.toFixed(1),p.v.toFixed(1),p.fuel.toFixed(1),p.temp,p.status])].join(",")));
  }
  const blob=new Blob(["\uFEFF"+lines.join("\r\n")],{type:"text/csv;charset=utf-8"});
  const a=document.createElement("a");a.href=URL.createObjectURL(blob);
  a.download="凌霄一号-"+$("scenario").selectedOptions[0].text+"-遥测.csv";
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
function fit(canvas){
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!h)return;
  const dpr=Math.min(window.devicePixelRatio||1,1.7,1750/w,1130/h);
  const width=Math.round(w*dpr),height=Math.round(h*dpr);
  if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;dirty=true;}
}
const observer=new ResizeObserver(()=>{fit($("view"));fit($("pipview"));dirty=true;});
observer.observe($("scene"));observer.observe($("pip"));
function setText(id,text){if($(id).textContent!==text)$(id).textContent=text;}
function update(m){
  const {stage,focus,parts,lost,index,title}=m;
  const stamp=clock(t,true);
  if($("clock").textContent!==stamp)$("clock").innerHTML=stamp.slice(0,-2)+"<small>"+stamp.slice(-2)+"</small>";
  setText("phase",!playing&&t>0&&t<stop?"已暂停 · "+title:title);
  $("phase").classList.toggle("running",playing&&t<47);
  setText("elapsed","00:"+pad(Math.floor(t)));
  setText("link",lost?"信号中断":t<15?"组合体 · 在线":(stage?"二级":"一级")+" · 在线");
  $("link").classList.toggle("warn",lost);
  const metres=focus.h<1000;
  setText("alt",lost?"—":metres?focus.h.toFixed(1):(focus.h/1000).toFixed(2));
  setText("altUnit",metres?"m":"km");
  setText("vel",lost?"—":String(Math.round(focus.v)));
  setText("temp",lost?"—":focus.temp+" °C");
  setText("power",lost?"—":Math.round(100-13*t/stop)+"%");
  for(const [i,p] of parts.entries()){
    setText("fuel"+i,lost?"—":p.fuel.toFixed(1)+"%");
    $("bar"+i).style.width=lost?"0":p.fuel+"%";
    setText("mode"+i,lost?"离线":p.status);
  }
  const cam=t<8?0:t<15?1:t<19?2:focus.h>300?3:4;
  setText("cam","CAM 0"+(cam+1));
  setText("location",["发射台","空中追踪","分离特写","高空追踪","回收场"][cam]);
  $("countdown").hidden=t<3||t>=6;
  setText("countdown",String(Math.ceil(6-t)));
  $("checklist").hidden=t<.1||t>=5.4;
  if(!$("checklist").hidden){
    $("checklist").querySelectorAll("span").forEach((s,i)=>s.classList.toggle("ok",t>=[.7,1.25,1.5][i]));
  }
  $("report").hidden=t<down;
  if(t>=down){
    setText("peak",(telemetry(25,scenario)[1].h/1000).toFixed(2)+" km");
    setText("landed",clock(landed));setText("down",clock(down));
  }
  $("pip").hidden=t<15;
  setText("piptext",(stage?"一级":"二级")+"  /  "+(lost?"离线":parts[1-stage].status));
  const alert=lost?"遥测中断 · 保持视频跟踪":m.low&&parts[0].fuel<12&&t<40?"一级燃料偏低":"";
  $("alert").hidden=!alert;setText("alert",alert);
  setText("eventTime",clock(m.event[0],true));setText("event",m.event[1]);
  $("progress").style.width=100*t/stop+"%";
  $("seek").value=t;
  ticks.forEach((b,i)=>{b.classList.toggle("done",i<=index);b.classList.toggle("active",i===index);});
  const label=playing?"暂停演示":t===0?"启动发射":t>=stop?"重新发射":"继续演示";
  if($("run").textContent!==label)$("run").innerHTML=icon(playing?"pause":t>=stop?"reset":t>0?"play":"launch")+label;
  chart(m);engine(m);
}
function paint(){
  const m=mission(t,scenario,follow);
  if(dirty||interval!==Math.floor(t*20)){
    update(m);interval=Math.floor(t*20);
  }
  renderFrame($("view"),scene,m,wind,{night,lens:zoom?1.47:1});
  if(t>=split){
    fit($("pipview"));
    renderFrame($("pipview"),scene,mission(t,scenario,String(1-m.stage)),wind,{night,inset:true});
  }
  dirty=false;
}
function seek(time){
  t=Math.min(stop,Math.max(0,time));wind=t;
  if(t>=stop)playing=false;
  dirty=true;paint();
}
function toggle(){
  if(t===stop)seek(0);
  playing=!playing;dirty=true;frame=performance.now();
  if(playing)beep();paint();
}
function tick(now){
  const dt=Math.min(.25,Math.max(0,(now-frame)/1000));
  if(playing){
    const prev=t;
    t=Math.min(stop,t+dt*rate);
    if(t>=stop){if(loop)t=0;else playing=false;dirty=true;}
    for(const at of [3,4,5,6,15,21,24,33,40,47]){
      if(prev<at&&t>=at&&(!(at===21||at===24)||scenario==="outage"))beep(at===21?220:at===6||at===47?1050:730,at>=6?.44:.26);
    }
    frame=now;wind=t;paint();
  }else if(dirty||t===0&&dt>=.05){
    frame=now;
    if(t===0)wind+=dt;
    paint();
  }
  requestAnimationFrame(tick);
}
function select(id,value){
  for(const b of $(id).children)b.setAttribute("aria-pressed",b.dataset.id===value);
  if(id==="speed")rate=Number(value);else follow=value;
  dirty=true;
}
function reset(){
  playing=false;select("follow","auto");seek(0);
}
for(const id of ["speed","follow"]){
  for(const b of $(id).children)b.onclick=()=>select(id,b.dataset.id);
}
function setting(id,cb){
  $(id).onclick=()=>{
    const value=$(id).getAttribute("aria-pressed")!=="true";
    $(id).setAttribute("aria-pressed",value);
    cb(value);dirty=true;
  };
}
setting("night",v=>night=v);
setting("lens",v=>zoom=v);
setting("loop",v=>loop=v);
setting("sound",v=>{
  sound=v;
  if(v){enableSound();beep();}
  $("sound").innerHTML=icon(v?"volume":"mute");
});
$("pip").onclick=()=>select("follow",String(1-mission(t,scenario,follow).stage));
$("run").onclick=toggle;
$("reset").onclick=reset;
$("seek").oninput=e=>seek(+e.target.value);
let resume=false;
$("seek").onpointerdown=e=>{
  resume=playing;playing=false;dirty=true;
  e.target.setPointerCapture(e.pointerId);
};
$("seek").onlostpointercapture=()=>{if(resume&&t<stop)toggle();resume=false;};
$("scenario").onchange=e=>{scenario=e.target.value;plotPaths();reset();$("run").focus();};
$("full").onclick=async()=>{
  try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}
  catch{$("full").title="请按 F11 进入全屏";}
};
$("logs").onclick=()=>{
  playing=false;dirty=true;record(mission(t,scenario,follow));
  $("logbook").showModal();$("entries").querySelector(".current")?.scrollIntoView({block:"center"});
};
$("close").onclick=()=>$("logbook").close();
$("download").onclick=exportCSV;
$("saveflight").onclick=exportCSV;
document.addEventListener("visibilitychange",()=>{frame=performance.now();engine(mission(t,scenario,follow));});
window.addEventListener("keydown",e=>{
  if(e.altKey||e.metaKey||e.ctrlKey||e.repeat||$("logbook").open||e.target.tagName==="SELECT")return;
  switch(e.code){
    case "Space":if(e.target.tagName==="BUTTON"&&e.target.matches(":focus-visible"))return;toggle();break;
    case "KeyR":reset();break;
    case "KeyF":$("full").click();break;
    case "ArrowLeft":seek(t-1);break;
    case "ArrowRight":seek(t+1);break;
    default:return;
  }
  e.preventDefault();
});
plotPaths();fit($("view"));paint();requestAnimationFrame(tick);
