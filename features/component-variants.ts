import {componentVariants,type ControlKind,type Interaction} from "../core/interactions.ts";

const labels:Record<string,string>={
  dashed:"虚线",link:"链接",round:"胶囊",leading:"图标与文字",icon:"图标按钮",tile:"块状",chip:"勾选标签",check:"对勾开关",ios:"圆轨",
  search:"搜索框",email:"邮箱",url:"网址",tel:"电话",time:"时间",datetime:"日期时间",month:"月份",week:"周选择",
  color:"取色器",otp:"分格码",tags:"标签输入",count:"字数统计",code:"代码编辑",todo:"待办清单",
  combobox:"可搜索下拉",listbox:"列表框",tabs:"标签页",steps:"步骤条",breadcrumb:"面包屑",tree:"树形选择",cascader:"级联选择",
  segmented:"分段选择",dropdown:"下拉多选",transfer:"穿梭框",rating:"星级评分",hearts:"爱心评分",pagination:"分页",pager:"简易翻页",
  ticks:"刻度滑块",vertical:"竖向滑块",dashboard:"仪表盘",striped:"条纹进度",badge:"徽标",alert:"提醒",avatar:"文字头像",
  skeleton:"骨架屏",spinner:"加载指示",collapse:"折叠面板",statistic:"统计卡",empty:"空状态",timeline:"时间线",divider:"分隔线",
  today:"快捷日期",periods:"快捷范围",
  outline:"描边",soft:"浅色",text:"文字",raised:"浮起",pills:"胶囊",buttons:"按钮组",cards:"选项卡片",
  circle:"圆形",button:"切换按钮",card:"卡片",slim:"细轨",square:"方形",words:"显示开关文字",
  line:"下划线",filled:"填充",stacked:"标题在上",stepper:"加减按钮",
  compact:"精简",thin:"细线",segments:"分段",ring:"圆环",tag:"标签",metric:"大数字",notice:"提示条"
};

export function variantsFor(kind:ControlKind):Record<string,string>{
  return {default:"标准",...Object.fromEntries(componentVariants[kind].filter(key=>key!=="todo").map(key=>[key,labels[key]]))};
}

export function layoutsFor(kind:ControlKind,variant?:string):Record<string,string>{
  if(kind==="multi"&&(variant==="dropdown"||variant==="transfer"))return {};
  return kind==="radio"||kind==="multi"?{row:"横排",column:"竖排",grid:"两列网格"}:{};
}

// The initial footprint is shared by drag placement, the inspector and AI-created controls.
const footprints:Record<string,[number,number]>={
  search:[300,54],email:[310,54],url:[340,54],tel:[280,54],time:[254,54],datetime:[338,56],month:[256,54],week:[280,54],
  color:[274,54],otp:[336,56],tags:[356,80],count:[340,114],code:[356,136],todo:[320,220],
  combobox:[320,56],listbox:[320,144],tabs:[376,56],steps:[450,68],breadcrumb:[380,56],tree:[320,210],cascader:[450,66],
  segmented:[362,58],dropdown:[380,62],transfer:[448,192],rating:[282,56],hearts:[282,56],pagination:[385,58],
  pager:[270,56],ticks:[330,74],vertical:[138,220],dashboard:[252,122],striped:[274,56],badge:[200,52],alert:[314,72],
  avatar:[224,66],skeleton:[300,78],spinner:[252,56],collapse:[324,130],statistic:[268,106],
  empty:[280,124],timeline:[316,168],divider:[296,48],today:[332,56],periods:[420,100],
  icon:[66,52],leading:[190,52],tile:[220,58],chip:[188,50],check:[182,50],ios:[182,50]
};
export function footprint(variant?:string){
  return variant&&Object.hasOwn(footprints,variant)?footprints[variant]:undefined;
}

/** Grow a newly switched layout in world units. Large groups scroll inside their frame. */
export function variantHeight(c:Interaction,width:number):number{
  return faceHeight(c,width)+(c.settings?.feedback?24:0)+(c.settings?.size==="large"?12:0);
}
function faceHeight(c:Interaction,width:number):number{
  const {variant,layout,hideLabel,labels}=c.settings??{};
  const preset=footprint(variant);
  if(preset&&variant!=="segmented")return preset[1]+(c.settings?.fieldStyle==="stacked"&&!hideLabel?26:0);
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
    return Math.max(preset?.[1]??48,Math.min(12,rows)*(variant==="cards"?44:38)+16);
  }
  if(variant==="stacked"&&!hideLabel)return c.kind==="textarea"?124:78;
  if(variant==="ring"||variant==="metric")return 64;
  return 48;
}
