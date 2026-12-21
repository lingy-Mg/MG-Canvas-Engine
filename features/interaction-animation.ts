import type {BoardDocument,BoardObject} from "../core/document.ts";
import type {Interaction} from "../core/interactions.ts";
import {flowGroupOf,groupUnit} from "../core/flow-groups.ts";
import {contextFor} from "./interaction-programs.ts";
import {runProgram,type Program,type Scalar} from "./interaction-script.ts";
import {lookup} from "./interaction-edits.ts";

export type AnimationFrame={
  objects:Map<string,BoardObject>;
  hidden:Set<string>;
  values:Map<string,number>;
};
export const timelineScript=(c?:Interaction)=>c?.version===2&&c.kind==="button"&&c.command==="script"&&
  !!c.script&&/^(?:\s|\/\/[^\n]*\n)*timeline\s*\(/.test(c.script);

function finite(value:Scalar,limit=100000){
  if(typeof value!=="number"||!Number.isFinite(value)||Math.abs(value)>limit)throw new Error("画面参数超出范围");
  return value;
}
type Point={x:number;y:number};
function transformed(o:BoardObject,pivot:Point,dx:number,dy:number,scale:number,angle:number):BoardObject{
  if(o.interaction||!(o.kind==="shape"||o.kind==="text"||o.kind==="path"||o.kind==="image"))
    throw new Error("动画变换仅支持形状、文字、路径和图片");
  if(!angle&&scale===1)return {...o,at:{x:o.at.x+dx,y:o.at.y+dy}};
  const cos=Math.cos(angle)*scale,sin=Math.sin(angle)*scale;
  const vector=({x,y}:Point)=>({x:cos*x-sin*y,y:sin*x+cos*y});
  const position=({x,y}:Point)=>{
    const p=vector({x:x-pivot.x,y:y-pivot.y});
    return {x:pivot.x+dx+p.x,y:pivot.y+dy+p.y};
  };
  if(o.kind==="path"){
    const curves=o.curves&&Object.fromEntries(Object.entries(o.curves).map(([k,h])=>[k,{in:vector(h.in),out:vector(h.out)}]));
    return {...o,at:position(o.at),vertices:o.vertices.map(vector),curves,strokeWidth:o.strokeWidth*scale};
  }
  const center=position({x:o.at.x+o.width/2,y:o.at.y+o.height/2});
  const width=o.width*scale,height=o.height*scale;
  return {...o,at:{x:center.x-width/2,y:center.y-height/2},width,height,rotation:o.rotation+angle,
    ...(o.kind==="text"?{fontSize:Math.max(1,Math.min(360,o.fontSize*scale))}:{}),
    ...(o.kind==="shape"?{cornerRadius:o.cornerRadius*scale}:{})};
}

/** Compile once per revision. Every sample starts from the immutable design, never the last frame. */
export function prepareTimeline(doc:BoardDocument,c:Interaction,program:Program,available:(id:string)=>boolean){
  const spec=program.timeline;
  if(!spec||!timelineScript(c)||c.trigger||c.effects?.length||c.target||c.retain||c.outputs)
    throw new Error("时间轴只用于独立按钮，不可混合绑定、动作或自动脚本");
  const get=lookup(doc),inputs=contextFor(c,get);
  const item=(alias:string)=>{
    const ref=c.aliases?.[alias];
    if(!ref||ref.lost||ref.topicId||ref.row!==undefined||!get(ref.id)||!available(ref.id))
      throw new Error("动画目标不可用 · "+alias);
    return doc.objects[ref.id];
  };
  const control=(name:string|undefined,kinds:string[])=>{
    if(!name)return;
    const obj=item(name),config=obj.interaction;
    if(!config||!kinds.includes(config.kind)||config.script||config.target||config.effects?.length||config.command||
       config.disabled||config.settings?.readOnly||config.settings?.confirm)
      throw new Error("请使用可用且未绑定动作的"+kinds.join("/")+"组件 · "+name);
    return obj.id;
  };
  const seek=control(spec.seek,["range"]),reset=control(spec.reset,["button"]);
  const rate=control(spec.rate,["select","radio","number"]),loop=control(spec.loop,["switch","checkbox"]);
  const speed=rate?Number(get(rate)?.interaction?.value):1;
  if(!Number.isFinite(speed)||speed<.1||speed>8)throw new Error("播放倍速请选择 0.1 到 8 的数字");
  const repeat=loop?get(loop)?.interaction?.value==="true":false;
  const groups=new Map<string,readonly string[]>();
  const duration=spec.duration;
  function sample(seconds:number,playing=false):AnimationFrame{
    const objects=new Map<string,BoardObject>(),hidden=new Set<string>(),values=new Map<string,number>();
    const time=Math.min(duration,Math.max(0,finite(seconds)));
    const poses=new Map<string,{pivot:Point;dx:number;dy:number;scale:number;angle:number}>();
    let count=0,vertices=0;
    inputs.event={time,duration,playing};
    runProgram(program,inputs,{
      call(){throw new Error("时间轴不支持结构操作");},
      write(){throw new Error("时间轴不写入文档");},
      frame(method,alias,[a,b,s=1,r=0],parent){
        const source=item(alias),{id}=source;
        const o=objects.get(id)??source;
        if(method==="value"){
          if(o.interaction?.kind!=="progress")throw new Error("frame.value 需要进度条");
          values.set(id,Math.max(0,Math.min(100,finite(a))));
          return;
        }
        if(!("at" in o)||o.interaction)throw new Error("请指定非控件的画板图形");
        if(method==="text"){
          const text=String(a??"");
          if(text.length>512)throw new Error("动画文字不能超过 512 个字符");
          if(o.kind==="text")objects.set(id,{...o,text});
          else if(o.kind==="shape"&&!o.content)objects.set(id,{...o,label:text});
          else throw new Error("需要文字或普通图形");
        }else if(method==="fill"){
          if(typeof a!=="string"||!/^#[\da-fA-F]{6}$/.test(a))throw new Error("请使用六位颜色");
          if(o.kind==="text")objects.set(id,{...o,color:a,colorMode:"custom"});
          else if(o.kind==="shape"||o.kind==="path")objects.set(id,{...o,fill:a});
          else throw new Error("需要文字、图形或路径");
        }else if(method==="size"){
          if(o.kind!=="shape")throw new Error("调整宽高需要普通图形");
          const width=finite(a,10000),height=finite(b,10000);
          if(width<=0||height<=0)throw new Error("动画尺寸必须为正");
          objects.set(id,{...o,width,height});
        }else{
          let ids:readonly string[]=[id];
          if(method==="group"||method==="follow"||method==="visible"){
            if(!groups.has(id)){
              const group=flowGroupOf(doc,id);
              if(!group&&method==="group")throw new Error("此对象没有所在的组");
              groups.set(id,group?groupUnit(doc,group):[id]);
            }
            ids=groups.get(id)!;
          }
          if((count+=ids.length)>256)throw new Error("每帧最多变换 256 个对象");
          if(method==="visible"){
            if(typeof a!=="boolean")throw new Error("显隐条件应为 true 或 false");
            for(const key of ids){
              const target=doc.objects[key];
              if(!available(key)||target.interaction||!["text","shape","image","path"].includes(target.kind))
                throw new Error("显隐仅支持可用的画板图形或图形组");
              if(!a){hidden.add(key);if(!objects.has(key))objects.set(key,target);}
            }
            return;
          }
          let dx=finite(a===undefined?0:a),dy=finite(b===undefined?0:b),scale=finite(s,10),angle=finite(r,36000)*Math.PI/180;
          if(scale<0)throw new Error("比例不能为负");
          if(parent){
            const key=item(parent).id,pose=poses.get(key);
            if(!pose)throw new Error("请先变换跟随目标 · "+parent);
            // Inherit the parent's local axes. The child's authored displacement is preserved.
            const x=o.at.x-pose.pivot.x,y=o.at.y-pose.pivot.y;
            const cos=Math.cos(pose.angle)*pose.scale,sin=Math.sin(pose.angle)*pose.scale;
            const vx=x+dx,vy=y+dy;
            dx=finite(pose.dx+vx*cos-vy*sin-x);dy=finite(pose.dy+vx*sin+vy*cos-y);
            angle+=pose.angle;scale=hidden.has(key)?0:finite(scale*pose.scale,10);
          }
          const pose={pivot:o.at,dx,dy,scale,angle};
          for(const key of ids){
            if(poses.has(key))throw new Error("同一对象每帧只能变换一次，请合并为一条 pose 或 group 命令");
            poses.set(key,pose);
            if(!available(key))throw new Error("动画组包含隐藏或锁定的成员");
            const target=objects.get(key)??doc.objects[key];
            if(target.kind==="path"&&(vertices+=target.vertices.length)>8192)throw new Error("每帧路径顶点过多");
            const next=transformed(target,o.at,dx,dy,scale||1,angle);
            if(!scale)hidden.add(key);
            objects.set(key,next);
          }
        }
      }
    });
    // One projected value for overview, snapshot and the live face. Never edit the stored control.
    for(const [id,value] of values){
      const o=doc.objects[id];
      objects.set(id,{...o,interaction:{...o.interaction!,value:String(Math.round(value))}});
    }
    if(seek){
      const o=doc.objects[seek],config=o.interaction!;
      const min=config.min??0,max=config.max??100;
      objects.set(seek,{...o,interaction:{...config,value:String(Number((min+(max-min)*time/duration).toFixed(2)))}});
    }
    return {objects,hidden,values};
  }
  return {duration,seek,reset,speed,repeat,sample};
}
