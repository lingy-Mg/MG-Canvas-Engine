// Playwright-only comparison. The editor still computes the camera, culls
// objects and paints its real offscreen pixels. Replace only the last blit.
// Isolated, unselected static boards at DPR 1. Never loaded by a product build.
(mode => {
  const screen=document.querySelector("#canvas");
  const overlay=document.createElement("canvas");
  overlay.style.cssText="position:absolute;top:0;left:0;transform-origin:0 0;pointer-events:none;display:none";
  overlay.setAttribute("aria-hidden","true");
  screen.after(overlay);
  const mod=(v,n)=>((v%n)+n)%n;
  const ids=new WeakMap();
  let ordinal=0;
  const context=screen.getContext("2d");
  const sourceProto=OffscreenCanvasRenderingContext2D.prototype;
  const blit=context.drawImage;
  let source,dirty=true,ox=0,oy=0,stats,active=false,frame,check;
  const css=mode==="layer"?overlay.getContext("2d"):null;
  const gl=mode==="webgl2"?overlay.getContext("webgl2",{alpha:false,antialias:false,depth:false,stencil:false}):null;
  let rect,uv;
  if(mode==="webgl2"&&!gl)throw new Error("WebGL2 unavailable");
  if(gl){
    const program=gl.createProgram();
    const compile=(type,body)=>{
      const s=gl.createShader(type);
      gl.shaderSource(s,"#version 300 es\n"+body);
      gl.compileShader(s);
      if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(program,s);
      gl.deleteShader(s);
    };
    compile(gl.VERTEX_SHADER,`uniform vec4 rect,uv;
      out vec2 tex;
      void main(){
        vec2 v=vec2(gl_VertexID & 1,gl_VertexID >> 1);
        tex=uv.xy+v*uv.zw;
        gl_Position=vec4((rect.xy+rect.zw*v)*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
      }`);
    compile(gl.FRAGMENT_SHADER,`precision highp float;
      uniform sampler2D image;
      in vec2 tex;
      out vec4 color;
      void main(){color=texture(image,tex);}`);
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    rect=gl.getUniformLocation(program,"rect");
    uv=gl.getUniformLocation(program,"uv");
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
  }
  // A single texture per run. Update just the changed subrectangles if
  // the existing renderer submitted scratch tiles to the resident ring.
  function uploadTile(tile,[x,y,w,h,dx,dy]){
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS,x);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS,y);
    gl.texSubImage2D(gl.TEXTURE_2D,0,dx,dy,w,h,gl.RGBA,gl.UNSIGNED_BYTE,tile);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS,0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS,0);
    stats.patchPixels+=w*h;
  }
  for(const proto of [sourceProto,CanvasRenderingContext2D.prototype]){
    const measure=proto.measureText;
    proto.measureText=function(value){
      if(active)stats.measures++;
      return measure.call(this,value);
    };
  }
  for(const name of ["drawImage","fillRect","clearRect","fillText","stroke","fill"]){
    const original=sourceProto[name];
    sourceProto[name]=function(...args){
      if(active){
        const t=this.canvas;
        if(name==="drawImage"){
          const [image,...a]=args;
          if(image instanceof OffscreenCanvas&&image.width===1024&&image.height===1024&&a.length===8&&t.width*t.height>=8e6){
            stats.tiles++;
            if(source===t&&!dirty&&gl)uploadTile(image,a);
            else if(source===t)dirty=true;
          }else{
            if(image instanceof ImageBitmap||image instanceof HTMLImageElement)stats.images++;
            if(source===t)dirty=true;
          }
        }else{
          if(source===t)dirty=true;
          if(name==="fillText"){stats.glyphRuns++;stats.chars+=args[0].length;}
          if(name==="stroke"||name==="fill")stats.paths++;
        }
      }
      return original.apply(this,args);
    };
  }
  function layer(src,x,y,sw,sh,dx,dy,w,h){
    const a=w/sw,b=h/sh;
    const native=src.width>=screen.width&&src.height>=screen.height&&a===1&&b===1;
    if(dirty){
      // The ring can wrap in X and Y. Flatten it once per extension, then
      // move the independent element without copying for each input sample.
      ox=native?mod(x-(src.width-screen.width)/2,src.width):0;
      oy=native?mod(y-(src.height-screen.height)/2,src.height):0;
      if(overlay.width!==src.width)overlay.width=src.width;
      if(overlay.height!==src.height)overlay.height=src.height;
      for(let j=-oy;j<src.height;j+=src.height)
        for(let i=-ox;i<src.width;i+=src.width)blit.call(css,src,i,j);
    }
    const px=dx-a*(native?mod(x-ox,src.width):x),py=dy-b*(native?mod(y-oy,src.height):y);
    overlay.style.transform="translate3d("+px+"px,"+py+"px,0) scale("+a+","+b+")";
  }
  function webgl(src,x,y,sw,sh,dx,dy,w,h){
    if(overlay.width!==screen.width||overlay.height!==screen.height){
      overlay.width=screen.width;overlay.height=screen.height;
      gl.viewport(0,0,overlay.width,overlay.height);
    }
    if(dirty)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,src);
    gl.uniform4f(rect,dx/overlay.width,dy/overlay.height,w/overlay.width,h/overlay.height);
    gl.uniform4f(uv,x/src.width,y/src.height,sw/src.width,sh/src.height);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
  }
  context.drawImage=function(src,...a){
    if(!active||!(src instanceof OffscreenCanvas)||a.length!==8)return blit.call(this,src,...a);
    const m=this.getTransform();
    const [x,y,sw,sh,left,top,width,height]=a,dx=left*m.a+m.e,dy=top*m.d+m.f,w=width*m.a,h=height*m.d;
    if(!frame.blits++){
      if(source!==src){
        dirty=true;source=src;
        if(!ids.has(src))ids.set(src,++ordinal);
        if(stats.sources.length<16)stats.sources.push([frame.index,ids.get(src),+(w/sw).toFixed(3)]);
      }
      if(dirty&&mode!=="canvas"){
        stats.uploads++;stats.sourcePixels+=src.width*src.height;
      }
      stats.maxSource=Math.max(stats.maxSource,src.width*src.height);
      stats.cached++;
      if(css)layer(src,x,y,sw,sh,dx,dy,w,h);
      if(mode!=="canvas"&&overlay.style.display==="none")overlay.style.display="block";
    }
    if(gl)webgl(src,x,y,sw,sh,dx,dy,w,h);
    dirty=false;
    frame.area+=w*h;
    if(mode==="canvas"||check)blit.call(this,src,...a);
  };
  for(const name of ["fillRect","fillText","stroke","fill"]){
    const f=context[name];
    context[name]=function(...a){
      if(active){
        if(name==="fillRect"&&a[0]===0&&a[1]===0&&a[2]>=screen.width-1){
          stats.full++;overlay.style.display="none";
        }
        if(name==="fillText"){stats.glyphRuns++;stats.chars+=a[0].length;}
        if(name==="stroke"||name==="fill")stats.paths++;
      }
      return f.apply(this,a);
    };
  }
  const raf=window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame=fn=>raf(at=>{
    if(!active)return fn(at);
    const t=performance.now();
    fn(at);
    frame.cpu+=performance.now()-t;
  });
  window.drive=async(kind,count,validate=false)=>{
    const counters=()=>({cached:0,full:0,uploads:0,tiles:0,sourcePixels:0,patchPixels:0,maxSource:0,
      paths:0,images:0,glyphRuns:0,invalid:0,measures:0,chars:0,textFrames:0,sources:[],peakRuns:0});
    stats=counters();
    const tick=()=>new Promise(raf),b=screen.getBoundingClientRect();
    let t=await tick(),px=0,py=0;
    const gaps=[],cpu=[];
    active=true;dirty=true;check=validate;
    for(let i=1;i<=count;i++){
      frame={index:i,area:0,blits:0,cpu:0};
      const before=stats.glyphRuns,deep=kind==="burst"||kind==="in",zoom=deep||kind==="zoom",wide=kind==="sweep";
      const step=kind==="in"?-9:14;
      const x=Math.round(Math.sin(i/38)*(wide?870:154));
      const y=Math.round(Math.sin(i*1.6/38)*(wide?480:93));
      screen.dispatchEvent(new WheelEvent("wheel",{bubbles:true,cancelable:true,ctrlKey:zoom,
        clientX:b.left+b.width*.51,clientY:b.top+b.height*.46,
        deltaX:zoom?0:px-x,deltaY:deep?((i-1)%72<36?1:-1)*step:zoom?((i-1)%48<24?1:-1)*6:py-y}));
      px=x;py=y;
      const next=await tick();
      if(frame.blits&&Math.abs(frame.area-screen.width*screen.height)>2)stats.invalid++;
      if(stats.glyphRuns>before){stats.textFrames++;stats.peakRuns=Math.max(stats.peakRuns,stats.glyphRuns-before);}
      gaps.push(next-t);cpu.push(frame.cpu);t=next;
    }
    const motion=stats;
    stats=counters();
    if(!validate)await new Promise(resolve=>setTimeout(resolve,240));
    active=false;
    if(gl&&(gl.getError()!==gl.NO_ERROR||gl.isContextLost()))throw new Error("WebGL2 upload or context failed");
    if(validate){
      if(!frame.blits)throw new Error("Expected cache transfer at check frame");
      const ref=document.createElement("canvas");ref.width=screen.width;ref.height=screen.height;
      ref.getContext("2d").drawImage(screen,0,0);
      const stage=document.createElement("div");
      stage.style.cssText="position:fixed;inset:0;overflow:hidden;z-index:2147483647;background:#fff";
      document.body.append(stage);
      stage.append(overlay,ref);
      ref.style.cssText="position:absolute;inset:0;visibility:hidden";
      window.reference=()=>{ref.style.visibility="visible";};
    }else overlay.style.display="none";
    source=null;
    return {stats:{...motion,settleRuns:stats.glyphRuns,settleMeasures:stats.measures},gaps,cpu};
  };
})
