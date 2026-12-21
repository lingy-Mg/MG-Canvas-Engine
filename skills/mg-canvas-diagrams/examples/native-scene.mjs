// Prepare JSON operations for the workbench. No DOM, runtime or document writes.
// Draw parts in their own coordinates. The first path carries the stable ID and pivot.
export function sceneBuilder(){
  const operations=[],ids=new Set();
  let group;
  function create(value){
    if(!value.id||ids.has(value.id))throw Error("Missing or repeated object ID: "+value.id);
    ids.add(value.id);group?.members.push(value.id);
    operations.push({op:"create",value});
    return value.id;
  }
  function part(id,x,y,draw){
    if(group)throw Error("Parts cannot be nested");
    group={id,x,y,members:[]};
    try{
      draw();
      if(group.members[0]!==id)throw Error("Start each part with a path: "+id);
      if(group.members.length>1)operations.push({op:"groupObjects",groupId:"group-"+id,members:group.members});
    }finally{group=undefined;}
    return id;
  }
  function path(points,color,strokeWidth=.5,closed=true){
    if(!group||points.length%2)throw Error("Expected a part and x,y pairs");
    const {id,x,y,members}=group,vertices=[];
    for(let j=0;j<points.length;j+=2){
      const a=Math.round(points[j]),b=Math.round(points[j+1]);
      if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b))throw Error("Invalid coordinates in "+id);
      if(vertices.at(-1)?.x!==a||vertices.at(-1)?.y!==b)vertices.push({x:a,y:b});
    }
    if(closed&&vertices.at(-1)?.x===vertices[0]?.x&&vertices.at(-1)?.y===vertices[0]?.y)vertices.pop();
    if(vertices.length<(closed?3:2))throw Error("Degenerate path in "+id);
    return create({kind:"path",id:members.length?id+"-"+members.length:id,at:{x,y},closed,vertices,
      stroke:color,strokeWidth,...(closed?{fill:color}:{})});
  }
  const line=(x,y,a,b,c,t=1)=>path([x,y,a,b],c,t,false);
  const box=(x,y,w,h,c)=>path([x,y,x+w,y,x+w,y+h,x,y+h],c);
  function ellipse(x,y,rx,ry,color){
    const points=[],count=Math.min(64,Math.max(12,Math.ceil(Math.max(rx,ry)*.9)));
    for(let i=0;i<count;i++){
      const a=2*Math.PI*i/count;
      points.push(x+rx*Math.cos(a),y+ry*Math.sin(a));
    }
    return path(points,color);
  }
  function label(id,x,y,width,text,size=18,color="#FFFFFF",weight=500,align="left"){
    if(group){x+=group.x;y+=group.y;}
    return create({kind:"text",id,text,at:{x,y},width,height:Math.ceil(size*1.55),heightMode:"fixed",
      rotation:0,colorMode:"custom",color,fontSize:size,fontWeight:weight,align});
  }
  function control(id,x,y,width,height,label,kind,config={},tone){
    if(group||ids.has(id))throw Error("Controls must be independent with unique IDs: "+id);
    ids.add(id);
    operations.push({op:"control",id,x,y,width,height,label,config:{version:2,kind,...config}});
    if(tone)operations.push({op:"update",id,fields:{fill:tone,stroke:tone}});
    return id;
  }
  function aliases(...names){
    if(names.length>32)throw Error("At most 32 aliases per controller");
    return Object.fromEntries(names.map(name=>{
      if(!ids.has(name))throw Error("Missing member: "+name);
      return [name,{id:name}];
    }));
  }
  return {operations,part,path,box,line,ellipse,label,control,aliases};
}
