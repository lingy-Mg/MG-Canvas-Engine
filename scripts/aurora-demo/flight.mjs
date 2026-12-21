import {mix,smooth,split,clock} from "./timeline.mjs";
import {pi,rect,line,fade,glow,oval,poly,createScenery,seeded,layer} from "./scenery.mjs";

function paintHull(c,upper){
  const height=upper?304:326;
  const tube=fade(c.createLinearGradient(-39,0,39,0),
    "#45566c","#8c9cac","#c2cdd1","#f9f6e9","#fff4da","#e4cbb4","#e6b493");
  const black=fade(c.createLinearGradient(-40,0,40,0),"#060e1b","#1e3041","#394c5b","#1d293c","#17202d","#b7825d");
  const orange=fade(c.createLinearGradient(-39,0,39,0),"#aa2f16","#e6450d","#ff712a","#ffb55b");
  // Bell, joints, ribbed skirt and external conduits.
  for(const x of (upper?[0]:[-16,16])){
    const w=upper?18:14;
    poly(c,[x-w+6,-29,x+w-6,-29,x+w,-4,x-w,-4],black);
    oval(c,x,-4,w,3.5,"#805c45");oval(c,x,-4,w-2,2,"#0a1018");
  }
  rect(c,-39,upper?-185:-height,78,upper?163:height-22,tube);
  if(upper){
    c.beginPath(); c.moveTo(-39,-184);c.bezierCurveTo(-39,-225,-13,-287,0,-height);
    c.bezierCurveTo(13,-287,39,-225,39,-184);c.fillStyle=tube;c.fill();
    c.save();c.clip();rect(c,-39,-height,78,54,black);
    rect(c,-39,-250,78,6,orange);
    rect(c,-39,-187,78,6,black);
    c.restore();
  }
  rect(c,-39,-45,78,23,black);
  rect(c,-39,-52,78,7,orange);
  for(let x=-38;x<39;x+=3.2)line(c,x,-40,x,-22,"#090f1d7a",1.6);
  for(const y of upper?[-184,-139,-60]:[-305,-286,-249,-167,-136,-70]){
    rect(c,-39,y,78,1.3,"#3140548f");
    rect(c,-39,y+1.4,78,1,"#ffead5ad");
    for(let j=0;j<18;j++)rect(c,38*Math.sin(j*.36),y-3,1,1.4,"#38404c90");
  }
  if(!upper){
    rect(c,-39,-343,78,43,black);
    rect(c,-39,-341,78,4,tube);
    rect(c,-39,-318,78,4,orange);
    for(let j=0;j<8;j++)rect(c,-39+j*10,-310,6,5,"#0a1321");
    rect(c,-39,-292,78,4,orange);
    for(const sign of [-1,1]){
      c.save(); c.scale(sign,1);
      poly(c,[35,-124,42,-122,80,-50,80,-16,35,-37],black);
      poly(c,[39,-121,42,-113,71,-51,40,-47],tube);
      poly(c,[76,-54,80,-47,80,-18,76,-20],orange);
      line(c,34,-286,34,-67,"#434957",6);
      line(c,36,-286,36,-71,"#cfcfd2",2);
      for(let y=-280;y<-77;y+=33)rect(c,29,y,10,4,"#354158");
      c.restore();
    }
  }else{
    for(const d of [-1,1]){
      c.save();c.scale(d,1);
      poly(c,[36,-100,57,-57,57,-27,36,-41],black);
      rect(c,54,-56,3,23,"#ff7725");
      c.restore();
    }
  }
  c.save();
  c.fillStyle="#172638"; c.font="bold 14px Arial"; c.textAlign="center";
  c.fillText(upper?"02":"01",0,upper?-158:-264);
  if(upper){
    poly(c,[-17,-99,1,-134,3,-112,-5,-99],"#fc5416");
    poly(c,[-1,-99,8,-118,17,-99],"#122439");
    c.fillText("LX",0,-79);
  }else{
    c.translate(0,-203);c.rotate(-pi/2);c.font="900 25px Arial";c.fillText("LX–01",0,9);
  }
  c.restore();
  for(const sign of [-1,1]){
    rect(c,sign*29-2,-129,4,34,"#828888");
    rect(c,sign*29-2,-127,1,31,"#e0e9ec");
    rect(c,sign*27-3,-89,7,12,"#495761");
    rect(c,sign*27-2,-88,5,8,"#d5dcdf");
  }
}
function legs(c,p){
  for(const d of [-1,1]){
    c.save();c.scale(d,1);
    const x=mix(47,114,p),y=mix(-29,0,p);
    line(c,33,-115,x,y,"#172638",10); line(c,36,-114,x+3,y,"#9eabb6",3);
    line(c,30,-58,x,y-2,"#0b1722",6);line(c,30,-59,x,y-3,"#fed195",2);
    rect(c,x-10,y-1,24,5,"#101d2c");
    c.restore();
  }
}
function chute(c,t,wind){
  const open=smooth(33,35,t), sag=smooth(46.9,48,t);
  c.save();
  c.translate(sag*245,-209+210*sag);c.scale(open*(1-.5*sag),open*(1-.9*sag));
  c.rotate(.055*Math.cos(wind*.59)+sag*.55);
  for(const [x,y,r] of [[-152,-241,86],[152,-241,86],[0,-282,107]]){
    for(let i=-5;i<=5;i++)line(c,x+i*r/5,y,0,0,"#ebeeefb9",1.45);
    for(let i=-5;i<5;i++){
      const w=i*r/5,z=(i+1)*r/5;
      const y1=y-48*Math.sqrt(1-(i/5)**2),y2=y-48*Math.sqrt(1-((i+1)/5)**2);
      c.beginPath();c.moveTo(x+w,y1);
      c.quadraticCurveTo(x+(w+z)/2,y1-14,x+z,y2);
      c.lineTo(x+z,y);c.quadraticCurveTo(x+(w+z)/2,y-12,x+w,y);
      c.fillStyle=i%2===0?"#f4431a":"#ffead1";c.fill();
    }
    c.beginPath();c.moveTo(x-r,y);c.bezierCurveTo(x-r,y-1.13*r,x+r,y-1.13*r,x+r,y);
    c.quadraticCurveTo(x,y-99,x-r,y);
    c.fillStyle="#ff6332";c.fill();
    for(let k=-4;k<=4;k++){
      c.beginPath();c.moveTo(x,y-.85*r);
      c.quadraticCurveTo(x+k*r*.174,y-.85*r,x+k*r/5,y-4);
      c.strokeStyle="#ab452653";c.lineWidth=1.8;c.stroke();
    }
  }
  c.restore();
}
function jet(c,time,p,upper){
  if(p<.01)return;
  c.save();c.globalCompositeOperation="lighter";
  const n=time*70;
  c.scale(1,p*(.95+.07*Math.cos(n)));
  glow(c,0,26,120,"#ff5511bc");
  for(const k of (upper?[0]:[-16,16])){
    for(let j=0;j<7;j++){
      const l=190+60*Math.sin(n+j*5)-j*12;
      const w=22-j*2;
      const g=fade(c.createLinearGradient(0,-5,0,l),j>3?"#80d5ff":"#656afa36","#ffac4055","#ff581512","#fc6f0200");
      c.fillStyle=g;c.beginPath();c.moveTo(k-w*.54,-8);
      c.bezierCurveTo(k-w*1.7,45,k-w*.5,87,k+Math.sin(n+j)*9,l);
      c.bezierCurveTo(k+w*.52,87,k+w*1.7,45,k+w*.54,-8);
      c.fill();
    }
  }
  glow(c,0,12,58,"#ffdfa6");c.restore();
}
function puffLayer(){
  const rng=seeded(18);
  return layer(224,224,c=>{
    for(let j=0;j<130;j++){
      const angle=pi*2*rng(),d=60*Math.sqrt(rng());
      const x=110+d*Math.cos(angle),y=110+d*Math.sin(angle);
      const tone=Math.floor(168+(112-y)*.83+rng()*36);
      glow(c,x,y,20+34*rng(),"rgba("+tone+","+(tone+6)+","+(tone+15)+",.44)");
    }
  });
}
export function createRenderer(){
  const {atmosphere,site,cloudsLayer}=createScenery(), puff=puffLayer();
  const hulls=[0,1].map(part=>layer(352,700,c=>{c.scale(2,2);c.translate(88,340);paintHull(c,part);}));
  const rng=seeded(565), particles=Array.from({length:88},()=>[rng(),rng(),rng(),rng()]);
  function spray(c,x,y,wind,power,steam=false){
    c.save();
    for(const [a,b,d,f] of particles){
      const q=(a+wind*(steam?.41:.57))%1,sign=d<.5?-1:1;
      const radius=(steam?40:93)*(q*1.4+.27)*(.57+f);
      const dx=steam?-q*(120+d*50):q*sign*(540+f*235);
      const dy=steam?q*(b-.78)*134:(b-.42)*q*220-q*q*132;
      c.globalAlpha=power*(1-q*q)*(steam?.2:.75);
      c.drawImage(puff,x+dx-radius,y+dy-radius,radius*2,radius*2);
    }
    c.restore();
  }
  function vehicle(c,part,m,x,y,scale,roll,wind,exhaust=true){
    const {t,parts}=m;
    c.save(); c.translate(x,y);c.rotate(roll);c.scale(scale,scale);
    if(part===1&&t>33)chute(c,t,wind);
    if(part===1&&t>=27&&t<33){
      const heat=smooth(27,30,t)*(1-smooth(31,33,t));
      c.save();c.globalCompositeOperation="screen";c.globalAlpha=heat;
      glow(c,0,-30,148,"#ff6226e6");
      for(const [a,b,d,f] of particles){
        const i=(a+wind*1.53)%1,dx=(b>.5?1:-1)*(31+f*41+i*38);
        line(c,dx,-20-i*272,dx+dx*.1,-20-i*272-63*d,"rgba(255,174,79,"+(.68-i*.68)+")",3-2*i);
      }
      c.restore();
    }
    if(exhaust)jet(c,wind,parts[part].thrust,part);
    c.drawImage(hulls[part],-88,-340,176,350);
    if((!part&&t>=35.5)||(part&&t>42))legs(c,part?smooth(42,44,t):smooth(35.5,37.3,t));
    if(!part&&t<6)spray(c,-37,-253,wind,1-smooth(4,6,t),true);
    c.restore();
  }
  // Camera coordinates use a virtual 1000-unit height. Both viewport and inset use this renderer.
  function draw(c,w,m,wind,{night=false,lens=1,inset=false}={}){
    const {stage,t,focus}=m, h=focus.h;
    const returning=t>=23;
    const sep=smooth(15,20,t);
    const shake=(smooth(5.38,6.5,t)-smooth(6.5,9,t))+(smooth(14.95,15.1,t)-smooth(15.1,15.65,t))*.4;
    const shift=Math.min(1400,h*.97);
    const tilt=(stage===1?.14:-.15)*Math.sin((t-15)*.27);
    c.save();c.translate((w/2),0);
    c.translate(3.5*shake*Math.sin(t*74),3*shake*Math.cos(t*58));
    c.scale(1.012,1.012);
    c.translate(-w/2,0);
    atmosphere(c,w,t,h,night,wind);
    c.translate(w/2,0);
    const z=(inset?1.05:lens)*Math.min(1,w/730);
    const zoom=mix(1,z,.65)*(1-.09*smooth(32,35,t)*stage);
    c.save(); c.translate(0,510);c.scale(zoom,zoom);c.translate(0,-510);
    if(shift<880){
      c.save();
      if(shift>90)c.globalAlpha=1-smooth(130,480,shift);
      site(c,shift,returning,t,wind,night);c.restore();
    }
    if(t<9&&t>=5.32){
      const power=smooth(5.32,6.3,t)*(1-smooth(6.9,9,t));
      spray(c,0,827+shift,wind,power);
      glow(c,0,803+shift,370,"rgba(255,123,40,"+power+")");
    }
    const approach=returning?1-smooth(0,300,h):0;
    const base=returning?mix(641,818,approach):mix(808,699,smooth(0,120,h));
    const landedHeight=818-Math.min(300,h)*.59;
    const scale=returning?mix(.99,1.18,approach):mix(1,.73,smooth(6.6,12,t))+sep*.31;
    const bend=returning?tilt*(1-approach):.18*smooth(7,14,t)-.12*sep;
    const launchBase=base+57*smooth(12,15,t)-130*sep;
    const roll=bend*(1-smooth(30,34,t));
    if(t<23){
      const travel=(t-15)*Math.max(0,t-15)*27*sep;
      const x1=stage?(-200*sep-travel*.32):0;
      const y1=stage?launchBase+132*sep+travel:launchBase;
      const dx=Math.sin(roll)*320*scale,dy=-Math.cos(roll)*320*scale;
      const x2= stage?dx*(1-sep):dx+200*sep+travel*.32;
      const y2= stage?launchBase+dy*(1-sep)-104*Math.sin(sep*pi):launchBase+dy-160*sep-travel;
      const track=smooth(20,23,t);
      if(y1<1450)vehicle(c,0,m,x1,stage?y1:mix(y1,641,track),mix(scale,.99,track),mix(roll-sep*.25,tilt,track),wind);
      if(y2>0)vehicle(c,1,m,x2,stage?mix(y2,641,track):y2,mix(scale,.99,track),mix(roll+.1*sep,tilt,track),wind,t>=split);
      if(t>=15&&t<15.78){
        const flash=1-smooth(15,15.78,t);
        glow(c,dx,launchBase+dy,102,"rgba(255,216,116,"+flash+")");
        for(const [a,b,d] of particles){
          const q=1-flash;
          rect(c,dx+(a-.5)*q*329,launchBase+dy+(b-.46)*q*225,3,1+d*6,"rgba(255,215,137,"+flash+")");
        }
      }
    }else{
      const sway=(stage?24:7)*Math.sin(wind*1.1)*(1-approach);
      const y=(h<300?landedHeight:641)+(stage?104*smooth(32,35,t)*(1-approach):0);
      vehicle(c,stage,m,sway,y,scale,roll,wind);
      if(!stage&&t>37&&t<42){
        const power=smooth(37,39,t)*(1-smooth(39.5,42,t));
        spray(c,0,825+shift,wind,power*.89);
        glow(c,0,818+shift,176,"rgba(255,179,70,"+power+")");
      }
    }
    c.restore();
    const mist=(smooth(310,650,h)-smooth(650,2700,h))*.57;
    if(mist>0){
      c.save();c.globalAlpha=mist;
      c.drawImage(cloudsLayer,-w,.11*h-160,w*1.81,1040);c.restore();
    }
    c.restore();
    const edge=c.createRadialGradient(w*.5,465,147,w*.5,465,Math.max(w*.77,676));
    rect(c,0,0,w,1000,fade(edge,"#00122500","#05122525","#000a1f95"));
  }
  return draw;
}
export function renderFrame(canvas,draw,m,wind,settings){
  const c=canvas.getContext("2d");
  const k=canvas.height/1000,w=canvas.width/k;
  c.setTransform(k,0,0,k,0,0);
  draw(c,w,m,wind,settings);
  if(settings.record){
    rect(c,0,0,w,125,fade(c.createLinearGradient(0,0,0,125),"#041021d9","#04102100"));
    rect(c,0,839,w,161,fade(c.createLinearGradient(0,839,0,1000),"#04102100","#041021ed"));
    c.fillStyle="#ffffff";c.font="bold 39px Consolas, monospace";c.fillText(clock(m.t,true),45,75);
    c.font="bold 35px Microsoft YaHei";c.textAlign="right";c.fillText(m.title,w-47,75);c.textAlign="left";
    c.font="32px Microsoft YaHei";
    c.fillText("高度  "+m.focus.h.toFixed(0)+" m       一级燃料  "+m.parts[0].fuel.toFixed(0)+"%       二级燃料  "+m.parts[1].fuel.toFixed(0)+"%",110,956);
  }
}
