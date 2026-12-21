import {componentVariants,type ControlKind,type Interaction} from "../core/interactions.ts";

const labels:Record<string,string>={
  outline:"描边",soft:"浅色",text:"文字",raised:"浮起",pills:"胶囊",buttons:"按钮组",cards:"选项卡片",
  circle:"圆形",button:"切换按钮",card:"卡片",slim:"细轨",square:"方形",words:"显示开关文字",
  line:"下划线",filled:"填充",stacked:"标题在上",stepper:"加减按钮",
  compact:"精简",thin:"细线",segments:"分段",ring:"圆环",tag:"标签",metric:"大数字",notice:"提示条"
};

export function variantsFor(kind:ControlKind):Record<string,string>{
  return {default:"标准",...Object.fromEntries(componentVariants[kind].map(key=>[key,labels[key]]))};
}

export function layoutsFor(kind:ControlKind):Record<string,string>{
  return kind==="radio"||kind==="multi"?{row:"横排",column:"竖排",grid:"两列网格"}:{};
}

/** Grow a newly switched layout in world units. Large groups scroll inside their frame. */
export function variantHeight(c:Interaction,width:number):number{
  const {variant,layout,hideLabel,labels}=c.settings??{};
  if(c.kind==="radio"||c.kind==="multi"){
    const options=labels??c.options??[];
    const widthLeft=width-(hideLabel?27:97);
    let rows=1;
    if(layout==="column")rows=options.length;
    else if(layout==="grid")rows=Math.ceil(options.length/2);
    else{
      const gutter=variant==="cards"?45:24;
      let used=0;
      for(const text of options){
        let room=gutter;
        for(const ch of text)room+=ch.charCodeAt(0)<128?8:14;
        if(used&&used+room>widthLeft){rows++;used=0;}
        used+=room+10;
      }
    }
    return Math.max(48,Math.min(12,rows)*(variant==="cards"?44:38)+16);
  }
  if(variant==="stacked"&&!hideLabel)return c.kind==="textarea"?124:78;
  if(variant==="ring"||variant==="metric")return 64;
  return 48;
}
