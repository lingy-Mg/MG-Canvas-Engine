import {fields} from "../core/interactions.ts";
import type {Interaction,Field,Reference} from "../core/interactions.ts";
import {readField} from "./interaction-values.ts";
import type {Lookup} from "./interaction-values.ts";
import {runProgram} from "./interaction-script.ts";
import type {Program,Inputs,Scalar,Intent} from "./interaction-script.ts";
import {isCreation,isQuery} from "./interaction-catalog.ts";
import type {Write} from "./interaction-edits.ts";

export const bindingsOf=(c:Interaction):Record<string,Reference>=>({...c.aliases,...(c.target?{target:c.target}:{})});
export const scalar=(field:string,value:string):Scalar=>["completed","strike","disabled"].includes(field)?value==="true":
  field==="progress"||field==="duration"||field==="strokeWidth"?value?Number(value):null:value;
export function scriptInputs(get:Lookup,bindings:Record<string,Reference>,extended=false):Inputs{
  const inputs:Inputs=Object.create(null);
  let size=0;
  for(const [name,ref] of Object.entries(bindings)){
    const row:Inputs[string]=inputs[name]=Object.create(null);
    if(extended){
      const obj=get(ref.id);
      if(!obj||ref.lost||ref.topicId&&!(obj.kind==="mindmap"&&obj.topics[ref.topicId]))throw new Error("引用失效 · "+name);
      if(ref.row===undefined&&!ref.columnId){
        row.kind=obj.kind;
        if("at" in obj){row.x=obj.at.x;row.y=obj.at.y;}
        if("width" in obj){row.width=obj.width;row.height=obj.height;}
        if("rotation" in obj)row.rotation=obj.rotation*180/Math.PI;
        if(obj.kind==="table"){row.rows=obj.cells.length;row.columns=obj.cells[0].length;}
      }
    }
    for(const field of fields){
      const value=readField(get,ref,field);
      if(value===undefined)continue;
      if((size+=value.length)>128000)throw new Error("脚本输入过大，请减少引用");
      row[field]=scalar(field,value);
      if(field==="count")[row.doneCount,row.leafCount]=value.split("/").map(Number);
    }
    if(!Object.keys(row).length)throw new Error("目标已失效 · "+name);
  }
  return inputs;
}
export function contextFor(c:Interaction,get:Lookup){
  const inputs=scriptInputs(get,bindingsOf(c),c.version===2);
  if(c.trigger)inputs.event={old:null,value:null,field:c.field??(c.target?"text":c.kind==="task"?"completed":"value")};
  if(c.parameters)inputs.param={...c.parameters};
  return inputs;
}
export function resolveWrites(items:Intent[],bindings:Record<string,Reference>,inputs?:Inputs):Write[]{
  if(!Array.isArray(items)||items.length>64)throw new Error("脚本返回数量无效");
  return items.map(({alias,field,value})=>{
    if(!Object.hasOwn(bindings,alias)||!fields.includes(field)||inputs&&!Object.hasOwn(inputs[alias],field)||
      typeof value!=="string"||value.length>12000)throw new Error("脚本写入未授权");
    return {target:bindings[alias],field,value};
  });
}
export function activateProgram(c:Interaction,program:Program){
  if(program.timeline)throw new Error("时间轴只能由按钮手动播放");
  const bindings=bindingsOf(c);
  if(c.version===2&&c.trigger){
    function verify(steps:Program["steps"]){
      for(const step of steps){
        if(step.op==="if"){verify(step.yes);verify(step.no);}
        if(step.op==="command"&&!isQuery(step.name)&&
          (!isCreation(step.name)||!step.out||c.retain!=="reuse"||step.name==="group.create"))
          throw new Error("自动结构命令必须命名且选择复用结果 · "+step.name);
      }
    }
    verify(program.steps);
  }
  const outputs=program.outputs.filter(o=>c.version!==2||Object.hasOwn(bindings,o.alias)).map(({alias,field})=>{
    if(!Object.hasOwn(bindings,alias)||!fields.includes(field))throw new Error("自动脚本输出目标无效");
    return {target:bindings[alias],field};
  });
  function evaluate(get:Lookup,available:(id:string)=>boolean,field:Field,old:string,next:string){
    const inputs:Inputs=Object.create(null);
    inputs.event={old:scalar(field,old),value:scalar(field,next),field};
    if(c.parameters)inputs.param={...c.parameters};
    for(const {alias,key} of program.reads){
      if(alias==="event"||alias==="param")continue;
      const ref=bindings[alias];
      if(!ref||ref.lost||!available(ref.id))throw new Error("自动脚本读取目标不可用 · "+alias);
      const row=inputs[alias]??=Object.create(null);
      if(Object.hasOwn(row,key))continue;
      const count=key==="doneCount"||key==="leafCount";
      const value=readField(get,ref,count?"count":key as Field);
      if(value===undefined)throw new Error("自动脚本输入已失效 · "+alias+"."+key);
      row[key]=count?Number(value.split("/")[key==="doneCount"?0:1]):scalar(key,value);
    }
    return resolveWrites(runProgram(program,inputs),bindings);
  }
  return {outputs,evaluate,cost:program.cost,config:c,extended:c.version===2?program:undefined};
}
export type Activation=ReturnType<typeof activateProgram>;
