import assert from "node:assert/strict";
import {test} from "node:test";
import {BackgroundPainter} from "../renderers/canvas2d/background.ts";
import {canvasGrid,gridTarget} from "../scene/canvas-grid.ts";
import {worldToScreen,type Rect} from "../core/geometry.ts";

type Dot={x:number;y:number;r:number};
class RecordingPath {
  dots:Dot[]=[];
  lines:number[][]=[];
  cursor:number[]=[];
  moveTo(x:number,y:number){this.cursor=[x,y];}
  lineTo(x:number,y:number){this.lines.push([...this.cursor,x,y]);}
  arc(x:number,y:number,r:number){this.dots.push({x,y,r});}
}
class Drawing extends RecordingPath {
  paths:RecordingPath[]=[];
  batchSizes:number[]=[];
  moves=0;
  centers:Dot[]=[];
  segments:number[][]=[];
  matrix=[1,1,0,0];
  lineWidth=0;
  strokeWidths:number[]=[];
  save(){}
  restore(){}
  setTransform(a:number,_b:number,_c:number,d:number,e:number,f:number){this.matrix=[a,d,e,f];}
  beginPath(){this.dots=[];this.lines=[];}
  moveTo(x:number,y:number){this.moves++;super.moveTo(x,y);}
  stroke(path?:RecordingPath){
    this.strokeWidths.push(this.matrix[0]*this.lineWidth);
    if(path)this.paths.push(path);
    const [a,d,e,f]=this.matrix;
    for(const [x,y,u,v] of (path??this).lines)this.segments.push([a*x+e,d*y+f,a*u+e,d*v+f]);
  }
  fill(path?:RecordingPath){
    this.batchSizes.push((path??this).dots.length);
    if(path)this.paths.push(path);
    const [a,d,e,f]=this.matrix;
    for(const {x,y,r} of (path??this).dots)this.centers.push({x:a*x+e,y:d*y+f,r:a*r});
  }
}
function painter(cached:boolean){
  const old=Object.getOwnPropertyDescriptor(globalThis,"Path2D");
  Object.defineProperty(globalThis,"Path2D",{configurable:true,value:cached?RecordingPath:undefined});
  try{return new BackgroundPainter();}finally{
    if(old)Object.defineProperty(globalThis,"Path2D",old);else Reflect.deleteProperty(globalThis,"Path2D");
  }
}
function paint(grid:BackgroundPainter,w:number,h:number,z:number,dpr:number,x=0,y=0,pattern:"dots"|"cross"="dots",damage?:Rect){
  const c=new Drawing();c.setTransform(dpr,0,0,dpr,0,0);
  grid.draw(c as unknown as CanvasRenderingContext2D,w,h,dpr,z,{x,y},pattern,"#aaa",damage);
  return c;
}
function expected(w:number,h:number,z:number,r:number,dx:number,dy:number){
  const step=22*z*2**Math.max(0,Math.ceil(Math.log2(14/(22*z))));
  const phase=(v:number)=>((v%step)+step)%step, dots:Dot[]=[];
  for(let x=phase(dx);x<w;x+=step)for(let y=phase(dy);y<h;y+=step)dots.push({x:r*x,y:r*y,r:.85*r});
  return dots;
}
const ordered=(dots:Dot[])=>dots.sort((a,b)=>a.x-b.x||a.y-b.y);
function close(actual:Dot[],wanted:Dot[]){
  assert.equal(actual.length,wanted.length);ordered(actual);ordered(wanted);
  for(const [i,p] of actual.entries()){
    assert(Math.abs(p.x-wanted[i].x)<1e-8&&Math.abs(p.y-wanted[i].y)<1e-8);
    assert.equal(p.r,wanted[i].r);
  }
}

test("dot lattice retains world phase, radius and density over DPR, zoom and signed subpixel cameras",()=>{
  for(const cached of [true,false]){
    const grid=painter(cached);
    for(const z of [.05,.25,14/22-1e-8,14/22,1,2.3,16])for(const dpr of [1,1.25,2,3]){
      for(const [dx,dy] of [[0,0],[37,-51],[10.375,-7.25],[2**40+.125,-(2**40)-.875]]){
        close(paint(grid,458,318,z,dpr,dx,dy).centers,expected(458,318,z,dpr,dx,dy));
      }
    }
  }
});
test("subpixel panning tracks the same world dots through a modulo wrap and whole-period translations",()=>{
  const grid=painter(true),z=.05,r=1.5,period=17.6;
  for(let n=-16;n<=16;n++){
    const dx=period+n/8,dy=-period+n/8;
    close(paint(grid,356,248,z,r,dx,dy).centers,expected(356,248,z,r,dx,dy));
    close(paint(grid,356,248,z,r,dx+period*16,dy-period*16).centers,expected(356,248,z,r,dx,dy));
  }
});
test("reversing a fractional pan preserves the first row and column at a whole grid period",()=>{
  const x=387.2;
  let returned=x;
  for(const direction of [-1,1])for(let i=0;i<12;i++)returned+=direction*95.25;
  for(const cached of [false,true]){
    const grid=painter(cached);
    for(const [zoom,offset] of [[.05,x],[.05,returned],[1,22-1e-12],[.64,14.08+1e-12]]){
      const origin=paint(grid,356,248,zoom,1.25);
      const shifted=paint(grid,356,248,zoom,1.25,offset,-offset);
      assert.deepEqual(shifted.centers,origin.centers);
    }
  }
});
test("a full-HD lattice reuses native tiles across frames, fractional pan and DPR",()=>{
  const grid=painter(true),a=paint(grid,1920,1080,.05,1);
  assert.equal(a.centers.length,6820);assert.equal(a.paths.length,112);assert.equal(a.moves,0);
  assert.equal(new Set(a.paths).size,4);assert.deepEqual([...new Set(a.paths)].map(p=>p.dots.length),[64,48,48,36]);
  for(const next of [paint(grid,1920,1080,.05,1),paint(grid,1920,1080,.05,2,.25,-17.5)])
    assert(next.paths.length===a.paths.length&&next.paths.every((p,i)=>p===a.paths[i]));
});
test("large preview lattices repeat a subpixel dot at the world phase and still use paths when settled",t=>{
  const prior=Object.getOwnPropertyDescriptor(globalThis,"OffscreenCanvas");
  const arcs:number[][]=[],matrices:DOMMatrix2DInit[]=[];
  class Tile{
    getContext(){return {beginPath(){},arc:(...values:number[])=>arcs.push(values),fill(){}};}
  }
  Object.defineProperty(globalThis,"OffscreenCanvas",{configurable:true,value:Tile});
  t.after(()=>{
    if(prior)Object.defineProperty(globalThis,"OffscreenCanvas",prior);
    else Reflect.deleteProperty(globalThis,"OffscreenCanvas");
  });
  const grid=painter(true),ctx=Object.assign(new Drawing(),{
    createPattern:()=>({setTransform:(m:DOMMatrix2DInit)=>matrices.push(m)}),fillRect(){}
  });
  const step=17.6,ratio=.38;
  const draw=(x:number,y:number,preview:boolean)=>grid.draw(ctx as unknown as CanvasRenderingContext2D,
    5200,2800,ratio,.05,{x,y},"dots","#abc",undefined,preview);
  for(const [x,y] of [[1.25,-.25],[-33.5,93]]){
    draw(x,y,true);
    const {a,d,e,f}=matrices.at(-1)!;
    const [cx,cy,r]=arcs[0];
    assert(Math.abs(cx*2*a!-step)<1e-8&&Math.abs(cy*2*d!-step)<1e-8);
    assert(Math.abs(r*a!-.85)<1e-8);
    assert(Math.abs(e!+cx*a!-((x%step+step)%step))<1e-8);
    assert(Math.abs(f!+cy*d!-((y%step+step)%step))<1e-8);
  }
  assert.equal(arcs.length,1);assert.equal(ctx.paths.length,0);
  draw(1.25,-.25,false);
  assert(ctx.paths.length>0);assert.equal(matrices.length,2);
});
test("damage submits nearby dot and cross tiles with the same device geometry as a full frame",()=>{
  for(const cached of [true,false])for(const pattern of ["dots","cross"] as const){
    const grid=painter(cached);
    for(const [w,h,z,dpr,dx,dy] of [[3840,2160,1,1.25,10.375,-7.25],[831,590,.64,2,2**40+.125,-(2**40)-.875]]){
      const render=(damage?:Rect)=>paint(grid,w,h,z,dpr,dx,dy,pattern,damage);
      const full=render(),step=canvasGrid(pattern,z)!.step*z;
      const pad=pattern==="cross"?3:0;
      const last=(v:number)=>(((v+pad)%step)+step)%step-pad+7*step;
      const x=last(dx),y=last(dy);
      for(const damage of [
        // Marks on both sides of a tile seam reach into the clip from outside.
        {min:{x:x+.25,y:y-1},max:{x:x+step-.25,y:y+1}},
        {min:{x:x-1,y:y+.25},max:{x:x+1,y:y+step-.25}},
        {min:{x:0,y:0},max:{x:30,y:30}},
        {min:{x:w-30,y:h-30},max:{x:w+3,y:h+2}},
      ]){
        const part=render(damage),{min,max}=damage;
        const overlaps=(x:number,y:number,u:number,v:number,r:number)=>
          u+r>=min.x*dpr&&v+r>=min.y*dpr&&x-r<=max.x*dpr&&y-r<=max.y*dpr;
        const visible=(c:Drawing)=>pattern==="dots"?c.centers.filter(({x,y,r})=>overlaps(x,y,x,y,r)):
          c.segments.filter(([x,y,u,v])=>overlaps(x,y,u,v,.5));
        const target=visible(full);
        assert(target.length>0);
        assert.deepEqual(visible(part),target);
        assert(part.batchSizes.length+part.strokeWidths.length<=4);
        if(cached)assert(part.paths.length>0&&part.paths.every(p=>full.paths.includes(p)));
      }
    }
  }
});
test("sparse damage retains clipped marks at the viewport edge and skips empty rectangles",()=>{
  for(const pattern of ["dots","cross"] as const){
    const grid=painter(true);
    const render=(damage:Rect)=>paint(grid,900,500,16,2,pattern==="cross"?-2:.5,4,pattern,damage);
    const edge=render({min:{x:0,y:0},max:{x:1,y:8}});
    assert.equal(edge.paths.length,0);
    if(pattern==="dots")assert.deepEqual(edge.centers,[{x:1,y:8,r:1.7}]);
    else assert.deepEqual(edge.segments,[[-10,8,2,8],[-4,2,-4,14]]);
    for(const damage of [{min:{x:1,y:0},max:{x:1,y:40}},{min:{x:900,y:5},max:{x:920,y:40}}]){
      const empty=render(damage);
      assert.equal(empty.batchSizes.length+empty.strokeWidths.length,0);
    }
  }
});
test("the full tile survives resizes, edge and corner slots are replaced, and a new spacing clears all four",()=>{
  const grid=painter(true);
  const tall=paint(grid,400,1550,1,1);
  const full=tall.paths.find(p=>p.dots.length===64)!,tail=tall.paths.at(-1)!;
  assert(full&&tail!==full);assert.equal(tail.dots.length,21);
  const resized=paint(grid,400,1600,1,1).paths;
  assert(resized.includes(full));assert(!resized.includes(tail));
  const back=paint(grid,400,1550,1,1).paths;assert(back.includes(full)&&!back.includes(tail));
  const changed=paint(grid,400,1550,.95,1).paths;
  assert(!changed.includes(full)&&!changed.includes(back.at(-1)!));
});
test("without Path2D each fill contains at most 64 circles and matches the cached geometry including clipped edges",()=>{
  const c=paint(painter(false),831,2191,.05,1.25,-.25,17.5),p=paint(painter(true),831,2191,.05,1.25,-.25,17.5);
  assert.equal(c.paths.length,0);assert.equal(c.moves,c.centers.length);
  assert.equal(c.dots.length,p.paths.at(-1)?.dots.length);
  assert(c.batchSizes.every(n=>n<=64));assert.deepEqual(c.batchSizes,p.batchSizes);
  close(c.centers,p.centers);
});
test("sparse high-zoom and sub-dot surfaces do not allocate a retained tile or paint beyond the last center",()=>{
  const grid=painter(true);
  const sparse=paint(grid,1920,1080,16,2);
  assert.equal(sparse.paths.length,0);assert.equal(sparse.moves,24);
  assert.deepEqual(paint(grid,.5,.5,1,1,1,1).centers,[]);
  for(const z of [0,Infinity,NaN])assert.deepEqual(paint(grid,100,100,z,1).centers,[]);
});

test("switching between crosses and dots replaces only the mark tiles and blank skips painting",()=>{
  const grid=painter(true),dots=paint(grid,600,440,1,1);
  const crosses=paint(grid,600,440,1,1,4,4,"cross");
  assert.equal(crosses.centers.length,0);
  assert.equal(crosses.paths[0].lines.length,128);
  assert.deepEqual(crosses.paths[0].lines.slice(0,2),[[-3,0,3,0],[0,-3,0,3]]);
  const retina=paint(grid,600,440,1,2,5,6,"cross");
  assert.equal(retina.paths[0],crosses.paths[0]);
  assert.deepEqual(new Set(retina.strokeWidths),new Set([1]));
  assert.deepEqual(paint(grid,600,440,1,1).centers,dots.centers);
  grid.draw({} as CanvasRenderingContext2D,600,440,2,1,{x:0,y:0},"none","#aaa");
});

test("crosses use hairline strokes without Path2D and on sparse boards",()=>{
  for(const [grid,w] of [[painter(false),600],[painter(true),80]] as const){
    const output=paint(grid,w,w,1,3,5,6,"cross");
    assert.equal(output.paths.length,0);
    assert.equal(output.batchSizes.length,0);
    assert.deepEqual(new Set(output.strokeWidths),new Set([1]));
    assert.ok(output.lines.length>0&&output.lines.length<=128);
  }
});

test("horizontal rules batch one-device-pixel rows in one fill and keep subpixel phase",()=>{
  const grid=painter(false);
  for(const dpr of [1,1.25,1.5,2,3]){
    const rows:number[][]=[];
    let fills=0;
    const ctx={save(){},restore(){},beginPath(){rows.length=0;},rect(...box:number[]){rows.push(box);},fill(){fills++;}};
    grid.draw(ctx as unknown as CanvasRenderingContext2D,100,80,dpr,1,{x:17.5,y:-12.75},"lines","#aaa");
    assert.equal(fills,1);
    assert.deepEqual(rows,[9.25,31.25,53.25,75.25].map(y=>[0,y-.5/dpr,100,1/dpr]));
  }
});

test("background strokes ignore round connector caps and joins left by a previous frame",()=>{
  for(const mode of ["grid","cross","isometric"] as const){
    const ctx=Object.assign(new Drawing(),{lineCap:"round",lineJoin:"round"});
    const strokes:string[][]=[];
    ctx.stroke=()=>strokes.push([ctx.lineCap,ctx.lineJoin]);
    painter(false).draw(ctx as unknown as CanvasRenderingContext2D,320,240,2,.64,{x:15,y:3},mode,"#aaa");
    assert(strokes.length>0);
    for(const state of strokes)assert.deepEqual(state,["butt","miter"]);
  }
});

test("dense high-DPI grids stay at one device pixel with identical column spacing",()=>{
  for(const pattern of ["grid","isometric"] as const)for(const dpr of [1,1.25,1.5,2,3]){
    const output=new Drawing();
    output.setTransform(dpr,0,0,dpr,0,0);
    painter(false).draw(output as unknown as CanvasRenderingContext2D,1920,1080,dpr,.64,{x:0,y:0},pattern,"#aaa");
    assert.deepEqual(output.strokeWidths,[1]);
    const verticals=output.lines.filter(([x,,x2])=>x===x2);
    assert.equal(verticals.length,Math.ceil(1920/(22*.64)));
  }
});

test("square and isometric grids follow the camera through one batched stroke",()=>{
  const grid=painter(false);
  for(const pattern of ["grid","isometric"] as const){
    const segments:number[][]=[];
    let strokes=0,start:number[]=[];
    const ctx={save(){},restore(){},beginPath(){},moveTo(...a:number[]){start=a;},
      lineTo(...b:number[]){segments.push([...start,...b]);},stroke(){strokes++;}};
    grid.draw(ctx as unknown as CanvasRenderingContext2D,100,80,2,1,{x:17.5,y:9.25},pattern,"#aaa");
    assert.equal(strokes,1);
    const vertical=segments.filter(([x,,x2])=>x===x2);
    assert.deepEqual(vertical.map(([x])=>x),[17.5,39.5,61.5,83.5]);
    const other=segments.filter(([x,,x2])=>x!==x2);
    if(pattern==="grid"){
      assert.deepEqual(other, [9.25,31.25,53.25,75.25].map(y=>[0,y,100,y]));
    }else{
      for(const sign of [-1,1]){
        const slope=sign*13/22;
        const family=other.filter(([,y,,y2])=>Math.abs((y2-y)/100-slope)<1e-10);
        assert.ok(family.some(([,y])=>Math.abs(y+17.5*slope-9.25)<1e-10));
        assert.ok(Math.abs(family[1][1]-family[0][1]-26)<1e-10);
      }
    }
  }
});

test("every snap projects onto painted marks across density changes, fractional pan and negative coordinates",()=>{
  assert.equal(canvasGrid("none",1),undefined);
  for(const z of [NaN,Infinity,0,-1])assert.equal(canvasGrid("grid",z),undefined);
  const near=(a:number,b:number)=>Math.abs(a-b)<1e-6;
  for(const [zoom,step] of [[.05,352],[.5,44],[.63,44],[.64,22],[1,22],[1.7,22],[16,22]]){
    const offset={x:731.625+1317*zoom,y:430.375-2178*zoom},camera={zoom,offset};
    for(const pattern of ["grid","dots","cross","lines","isometric"] as const){
      const grid=canvasGrid(pattern,zoom)!;
      assert.equal(grid.step,step);
      const point=gridTarget({x:-1317.3,y:2178.4},grid);
      if(pattern==="lines")assert.equal(point.x,-1317);
      const {x,y}=worldToScreen(point,camera);
      const lines:number[][]=[],dots:number[][]=[],rows:number[]=[];
      let start:number[]=[],dx=0,dy=0;
      const ctx={save(){},restore(){},beginPath(){},stroke(){},fill(){},
        setTransform(a:number,_b:number,_c:number,d:number,e:number,f:number){dx=e/a;dy=f/d;},
        moveTo(a:number,b:number){start=[dx+a,dy+b];},
        lineTo(a:number,b:number){lines.push([...start,dx+a,dy+b]);},
        arc(a:number,b:number){dots.push([dx+a,dy+b]);},
        rect(_x:number,top:number,_w:number,h:number){rows.push(top+h/2);}};
      painter(false).draw(ctx as unknown as CanvasRenderingContext2D,1400,900,2.5,zoom,offset,pattern,"#aaa");
      if(pattern==="lines")assert(rows.some(row=>near(y,row)));
      else if(pattern==="dots")assert(dots.some(([a,b])=>near(x,a)&&near(y,b)));
      else if(pattern==="cross"){
        assert.equal(lines.filter(([a,b,c,d])=>near(x,(a+c)/2)&&near(y,(b+d)/2)).length,2);
      }else{
        assert.equal(lines.filter(([a,b,c,d])=>a===c?near(x,a):near(y,b+(x-a)*(d-b)/(c-a))).length,
          pattern==="grid"?2:3,pattern+" at "+zoom);
      }
    }
  }
  assert.deepEqual(gridTarget({x:-10,y:13},canvasGrid("isometric",1)),{x:-22,y:13});
});
