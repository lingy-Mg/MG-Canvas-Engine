import {clamp,mix,smooth} from "./timeline.mjs";
export const pi=Math.PI;
export function seeded(s){
  return ()=>((s=(1664525*s+1013904223)>>>0)/4294967296);
}
export function layer(w,h,fn){
  const el=document.createElement("canvas");
  el.width=w; el.height=h;
  const pen=el.getContext("2d");
  fn(pen);
  return el;
}
export function fade(g,...colors) {
  colors.forEach((c,i)=>Array.isArray(c)?g.addColorStop(...c):g.addColorStop(i/(colors.length-1),c));
  return g;
}
export function rect(c,x,y,w,h,fill){
  c.fillStyle=fill; c.fillRect(x,y,w,h);
}
export function line(c,x,y,a,b,color,width=1){
  c.beginPath(); c.moveTo(x,y); c.lineTo(a,b);
  c.strokeStyle=color; c.lineWidth=width; c.stroke();
}
export function oval(c,x,y,a,b,color){
  c.fillStyle=color;
  c.beginPath(); c.ellipse(x,y,a,b,0,0,2*pi); c.fill();
}
export function poly(c,pts,color){
  c.fillStyle=color; c.beginPath();
  for(let i=0;i<pts.length;i+=2)c.lineTo(pts[i],pts[i+1]);
  c.closePath(); c.fill();
}
export function glow(c,x,y,r,color) {
  rect(c,x-r,y-r,r*2,r*2,fade(c.createRadialGradient(x,y,0,x,y,r),color,"rgba(0,0,0,0)"));
}
const rand=seeded(706);
const noiseMap=Float32Array.from({length:65536},rand);
function noise(x,y){
  const sx=Math.floor(x),sy=Math.floor(y);
  const px=x-sx, py=y-sy, a=(sx&255), b=(sx+1)&255, u=(sy&255)<<8, v=((sy+1)&255)<<8;
  const rx=px*px*(3-2*px),ry=py*py*(3-2*py);
  return mix(mix(noiseMap[u+a],noiseMap[u+b],rx),mix(noiseMap[v+a],noiseMap[v+b],rx),ry);
}
function fbm(x,y){
  let n=0, weight=.52;
  for(let i=0;i<6;i++){
    n+=weight*noise(x,y);
    x=x*2.12+21.21; y=y*2.062+69.5; weight*=.51;
  }
  return n;
}
// Shaded density field. Draw once, then pan the layers at different rates.
function clouds(){
  return layer(1300,375,c=>{
    const image=c.createImageData(1300,375);
    for(let j=0;j<375;j++){
      for(let i=0;i<1300;i++){
        const p=(j*1300+i)*4,u=i/166,v=j/62;
        const height=fbm(u,v)+.12*Math.sin(u*2)+j/740;
        const m=smooth(.68,.93,height);
        if(!m)continue;
        const f=smooth(.75,1.14,height)*.78+.22*noise(u*4,v*9);
        image.data[p]=mix(255,40,f); image.data[p+1]=mix(205,68,f); image.data[p+2]=mix(154,102,f);
        image.data[p+3]=m*210*smooth(375,290,j)*smooth(0,55,j);
      }
    }
    c.putImageData(image,0,0);
  });
}
function mountain(c,y,max,color,s){
  c.beginPath();c.moveTo(0,820);
  for(let x=0;x<=2400;x+=1.5){
    const edge=.28+Math.abs(Math.sin((x-1670)/510));
    const h=max*edge*(.3+fbm(x/185,s)+.05*noise(x*1.5,s));
    c.lineTo(x,y-h);
  }
  c.lineTo(2400,820);c.fillStyle=color;c.fill();
}
function landscape(){
  const rng=seeded(2026);
  return layer(2400,1060,c=>{
    mountain(c,698,110,"#8d777aba",5);
    mountain(c,710,83,"#575670c9",13);
    mountain(c,720,59,"#363f58",96);
    const water=fade(c.createLinearGradient(0,695,0,850),"#c4a299","#767f91","#384560","#172943");
    rect(c,0,696,2400,205,water);
    for(let i=0;i<10600;i++){
      const y=696+rng()*141,x=rng()*2400;
      rect(c,x,y,rng()*45+1,rng()*1.6,rng()<.5?"#f6ddd537":"#232b492d");
    }
    for(let i=0;i<1650;i++){
      const y=696+128*rng(),x=1660+(rng()+rng()+rng()-1.5)*(62+(y-696)*1.3);
      rect(c,x,y,rng()*30,1+rng(),rng()<.3?"#fff4c19c":"#ffb17573");
    }
    poly(c,[0,720,400,740,760,775,1830,808,2140,750,2400,740,2400,1060,0,1060],"#192940");
    for(let i=0;i<250;i++){
      const x=rng()<.6?rng()*1070:1820+rng()*580, y=x<1080?730+x*.062:798-(x-1820)*.085;
      const h=6+rng()**3*72;
      rect(c,x,y-h,9+rng()*38,h+18,"#27374a");
      rect(c,x+3,y-h,2,h,"#566070");
      for(let k=4;k<h;k+=7)rect(c,x+7,y-k,3,2,rng()>.58?"#ffd391":"#4c5c68");
      if(i%4===0){
        rect(c,x,y-h-19,1.8,23,"#212e43"); glow(c,x,y-h-19,5,"#ff753c");
      }
    }
    // Near apron and inset guide lights.
    rect(c,0,806,2400,254,fade(c.createLinearGradient(0,806,0,1030),"#53606c","#212d3d","#0d1727"));
    for(let x=-4800;x<7000;x+=350)line(c,1200+(x-1200)*.12,806,x,1060,"#101e2e",2);
    for(let j=1;j<13;j++)rect(c,0,806+j*j*1.62,2400,1+j*.15,"#07172a9b");
    for(let j=0;j<2200;j++)rect(c,rng()*2400,806+rng()*254,rng()*47,1.5,"#dcedff0d");
    for(let x=0;x<2400;x+=60){
      rect(c,x,802,9,3,"#ffcb85");glow(c,x+4,805,10,"#ff935bc0");
      rect(c,x,852,20,3,"#8595a6");
    }
    for(const x of [650,877,1484,1980]){
      const top=x===877?560:x===1484?602:473;
      line(c,x,top,x-13,821,"#202c41",6);line(c,x,top,x+13,821,"#415165",5);
      line(c,x,top-59,x,top+12,"#1e293e",2);
      for(let j=top;j<805;j+=13){
        const r=13*(j-top)/(821-top);
        line(c,x-r,j,x+r,j+13,"#364254",2);line(c,x+r,j,x-r,j+13,"#1d2a41",2);
      }
      rect(c,x-18,top,36,8,"#18243d");
      for(let j=-13;j<=15;j+=7){
        rect(c,x+j,top+2,5,4,"#ffefc4");glow(c,x+j,top+4,17,"#fff5c2aa");
      }
      glow(c,x,top-59,10,"#ff5935");
    }
  });
}
function gantry(){
  return layer(380,850,c=>{
    const rng=seeded(12);
    const steel=fade(c.createLinearGradient(54,0,179,0),"#0e1625","#28374b","#475265","#172236","#56606b");
    for(const x of [73,104,163]){
      line(c,x,20,x,150,"#31394b",2);
      rect(c,x-2,97,4,43,"#182a3e");
    }
    rect(c,80,142,77,685,steel);
    for(let y=146;y<804;y+=26){
      rect(c,106,y,46,21,"#121f32"); rect(c,108,y+2,2,13,"#596679");
      rect(c,147,y+3,2,18,"#a09892");
      if(rng()<.6)rect(c,112,y+4,23,3,"#efa762");
    }
    for(let x=40;x<182;x+=8){
      const start=121+rng()*61;
      if(x>67&&x<159)continue;
      rect(c,x,start,6,825-start,fade(c.createLinearGradient(x,0,x+6,0),"#0e1a2a","#6a798a","#121d33"));
      for(let y=start;y<810;y+=32)rect(c,x-1,y,8,3,"#111a2d");
    }
    for(const x of [32,93,173]){
      rect(c,x,137,11,685,"#131f34");rect(c,x+8,137,3,682,"#80736b");
    }
    for(let i=0;i<10;i++){
      const y=145+67*i;
      for(const x of [39,100]){
        line(c,x,y,x+66,y+66,"#1b283b",8);line(c,x,y-3,x+66,y+63,"#46536a",1.4);
        line(c,x+66,y,x,y+66,"#27364c",6);
      }
      const w=i%3===0?201:179;
      rect(c,17,y,w,11,"#0c192e");rect(c,18,y,w,2,"#737785");
      rect(c,15,y-14,w,2,"#373d48");
      for(let x=18;x<w+17;x+=11)rect(c,x,y-14,1.6,15,"#263548");
      for(let x=23;x<w+10;x+=37){
        rect(c,x,y+8,11,3,"#ffdc99");glow(c,x,y+11,15,"#ff932588");
      }
      for(let x=174;x<=w+11;x+=9){
        line(c,x,y+2,x-4,y+7,"#efa72c",4);
      }
      if(i%2===1)line(c,186,y+38,w+9,y+9,"#253047",5);
    }
    for(const x of [15,172]){
      for(let y=154;y<814;y+=8)rect(c,x,y,12,1.6,"#596680");
      for(const dx of [0,11])rect(c,x+dx,150,2,667,"#17263a");
    }
  });
}
export function createScenery(){
  const cloudsLayer=clouds(), land=landscape(),tower=gantry();
  const rng=seeded(92);
  const stars=Array.from({length:620},()=>[rng(),rng(),rng()*1.6+.4]);
  const sky=layer(2,1100,c=>rect(c,0,0,2,1100,fade(c.createLinearGradient(0,0,0,1100),
    "#0a213e",[.21,"#2c5276"],[.42,"#7394ab"],[.53,"#f1af85"],[.62,"#ffcc96"],"#f7eadd")));
  function atmosphere(c,w,t,h,night,wind) {
    const high=smooth(0,14300,h), top=smooth(0,2200,h);
    c.drawImage(sky,0,0,w,1100+440*top);
    c.save(); c.globalAlpha=night?.78:high*.98;
    rect(c,0,0,w,1000,fade(c.createLinearGradient(0,0,0,1020),"#020817","#071937","#123c67","#588db4"));
    c.restore();
    c.save();c.globalAlpha=night?.96:.12+.86*high;
    for(const [sx,sy,r] of stars)rect(c,w*sx,(sy*1380+top*210+high*140)%1380,r,r,"#ceefff");
    c.restore();
    const x=w/2+Math.min(w*.345,460),y=618+top*416;
    c.save();c.globalCompositeOperation="lighter";
    glow(c,x,y,403,night?"#26579066":"#fb7e36aa");
    glow(c,x,y,139,night?"#4070a699":"#ffbb62ee");
    oval(c,x,y,night?39:32,night?39:32,night?"#a2bad8":"#ffdfae");
    c.restore();
    c.save(); c.globalAlpha=(night?.33:.81)*(1-high*.6);
    c.drawImage(cloudsLayer,-w*.28+wind%200,26+top*445+high*150,w*1.38,645);
    c.drawImage(cloudsLayer,-w*.23-wind%180,292+top*540,w*1.7,384);
    c.restore();
    c.save();c.globalCompositeOperation="screen";c.globalAlpha=1-top;
    glow(c,x,y,298,night?"#3279aa47":"#ff6a12df");
    glow(c,x,y,78,night?"#bfe2ffa1":"#ffae49ee");
    oval(c,x,y,night?38:31,night?38:31,night?"#cee3ff":"#fff8d4");
    c.restore();
    if(h>1800){
      c.save();c.globalAlpha=smooth(1800,7500,h);
      const cy=760+(1-high)*110;
      const g=fade(c.createLinearGradient(0,cy-100,0,cy+300),"#7ecaff00","#87dcff","#2463a0","#193c68");
      c.beginPath();c.moveTo(-20,cy+100);c.quadraticCurveTo(w*.54,cy-181,w+20,cy+58);c.lineTo(w+20,1290);c.lineTo(-20,1290);
      c.shadowColor="#52beff";c.shadowBlur=28;c.strokeStyle="#bdeeff";c.lineWidth=4;c.stroke();
      c.shadowBlur=0;c.fillStyle=g;c.fill();c.clip();
      c.globalAlpha*=.7;
      for(let k=0;k<4;k++)c.drawImage(cloudsLayer,(k%2?-.42:-.29)*w+wind*.5,cy-125+69*k,w*1.65,212);
      c.restore();
    }
  }
  function site(c,shift,isReturn,t,wind,night){
    c.save();c.translate(0,shift);
    c.drawImage(land,-1200,0);
    if(night)rect(c,-1200,0,2400,1060,"#04163373");
    if(!isReturn){
      c.drawImage(tower,-315,0);
      const u=smooth(.55,3,t);
      for(const y of [286,472,675]){
        const end=-29-94*u;
        poly(c,[-151,y,-151,y+52,end,y+11,end,y],"#111f32");
        rect(c,-153,y-4,end+153,12,"#465064");
        for(let x=-143;x<end-4;x+=12)line(c,x,y-4,x-7,y+6,"#f3a224",5);
        rect(c,end-5,y-8,7,24,"#273145");
        glow(c,end-4,y,15,u<.8?"#fa972e":"#59ffcc");
      }
      for(const x of [-242,-152]){
        rect(c,x-2,17,4,5,"#ff6033");glow(c,x,19,14+8*Math.sin(wind*1.9),"#ff4727fa");
      }
    }
    const platform=isReturn?328:207;
    oval(c,0,887,platform+95,31,"#0c1627");
    rect(c,-platform,805,platform*2,65,"#101829");
    for(let x=-platform;x<platform;x+=36){
      rect(c,x,823,28,42,"#253349");rect(c,x,829,28,3,"#4a5361");
      line(c,x,824,x+26,864,"#0d182b",4);
      rect(c,x,869,21,3,"#f4bd79");
    }
    oval(c,0,821,platform,40,"#111c2c");
    oval(c,0,808,platform,40,"#73787d");
    oval(c,0,806,platform-6,37,"#354453");
    oval(c,0,818,platform*.79,24,"#d2e4ec");
    oval(c,0,818,platform*.76,21,"#354453");
    if(isReturn){
      rect(c,-72,813,144,6,"#e4edf5");
      for(const x of [-72,54])rect(c,x,801,18,28,"#e4edf5");
    }else{
      oval(c,0,815,85,20,"#0a1422");
      for(const x of [-93,56]){
        rect(c,x,775,37,43,"#102031");rect(c,x,776,37,5,"#a0a7a7");
        for(let i=5;i<=34;i+=10)line(c,x+i,787,x+i-4,797,"#ffae41",4);
      }
    }
    for(let i=0;i<=18;i++){
      const x=platform*Math.cos(i*pi/18),y=806+38*Math.sin(i*pi/18);
      rect(c,x-5,y,10,4,isReturn?"#72ffdc":"#ffb85a");
      glow(c,x,y,14,isReturn?"#52ffd589":"#ff782abb");
    }
    c.restore();
  }
  return {atmosphere,site,cloudsLayer};
}
