import {useLayoutEffect,useRef,useState} from "react";
import {contrastInk} from "../../platform/theme.ts";
import {BackgroundPainter} from "../../renderers/canvas2d/background.ts";
import {textureKinds,textureTile,type CanvasTexture} from "../../renderers/canvas2d/texture.ts";
import {hexColor,type SurfaceState} from "../canvas-surface.ts";
import {tr} from "../i18n.ts";
import {useView,useWorkspace} from "./Controls.tsx";
import {HeaderGlyph} from "./GlyphLibrary.tsx";

export function SurfaceSample({tile,scale,opacity}:Pick<CanvasTexture,"tile"|"scale"|"opacity">){
  const ref=useRef<HTMLCanvasElement>(null);
  useLayoutEffect(()=>{
    const canvas=ref.current!,ctx=canvas.getContext("2d");
    if(!ctx)return;
    ctx.clearRect(0,0,canvas.width,canvas.height);
    new BackgroundPainter().textureFill(ctx,canvas.width,canvas.height,1,{x:0,y:0},{id:"preview",tile,scale,opacity});
  },[tile,scale,opacity]);
  return <canvas ref={ref} className="surface-sample" width="96" height="48" aria-hidden="true"/>;
}

type Props=SurfaceState&{color:string};
function ColorChoices({settings,change,color}:Props){
  const [draft,setDraft]=useState<string>();
  const invalid=draft!==undefined&&!hexColor(draft);
  const colors=[
    ["#ffffff",tr("白色")],["#fff6e2",tr("暖白")],["#e8cfaa",tr("牛皮纸")],["#fbe8ed",tr("浅粉")],
    ["#e2f3e9",tr("薄荷绿")],["#e1eefb",tr("雾蓝")],["#172945",tr("夜蓝")],["#153b35",tr("墨绿")],
    ["#292b32",tr("石墨灰")],["#000000",tr("黑色")],
  ] as const;
  function setCustom(value:string){
    const custom=hexColor(value);
    if(custom)change({color:"custom",custom});
  }
  return <>
    <div className="surface-heading">
      <strong>{tr("背景色")}</strong>
      <div className="surface-picker">
        <label title={tr("选择自定义背景色")}>
          <i style={{backgroundColor:color}}/>
          <input type="color" aria-label={tr("选择自定义背景色")} value={color} onChange={e=>setCustom(e.target.value)}/>
        </label>
        <input id="canvas-color-hex" type="text" spellCheck={false} autoComplete="off" maxLength={7}
          aria-label={tr("背景色值")} aria-invalid={invalid} value={draft??color.toUpperCase()}
          onChange={e=>{setDraft(e.target.value);setCustom(e.target.value);}}
          onBlur={()=>setDraft(undefined)} onFocus={e=>e.currentTarget.select()}
          onKeyDown={e=>{if(e.key==="Enter"&&!e.nativeEvent.isComposing){e.preventDefault();e.currentTarget.blur();}}}/>
      </div>
    </div>
    <div className="surface-colors" role="radiogroup" aria-label={tr("背景色")} aria-describedby="canvas-color-note">
      <div className="surface-modes">
        {([["auto",tr("自动")],["theme",tr("跟随主题")],["custom",tr("自选")]] as const).map(([key,name])=>
          <label key={key}><input id={"canvas-color-"+key} type="radio" name="surface-color" value={key}
            checked={settings.color===key} onChange={()=>change({color:key})}/>
            {key==="custom"&&<i style={{backgroundColor:settings.custom}}/>}{name}
          </label>)}
      </div>
      <div className="surface-swatches">
        {colors.map(([value,name])=><label key={value} title={name+" · "+value.toUpperCase()}
          style={{backgroundColor:value,color:contrastInk(value)}}>
          <input type="radio" name="surface-color" value={value} aria-label={name}
            checked={settings.color===value} onChange={()=>change({color:value})}/>
          <HeaderGlyph name="check"/>
        </label>)}
      </div>
    </div>
    {invalid?<small role="alert">{tr("请输入六位色值，例如 #FFFFFF。")}</small>:
      <small id="canvas-color-note">{tr("「自动」优先使用绘图风格的纸色。「跟随主题」随界面切换明暗。")}</small>}
  </>;
}

function TextureChoices({settings,change,image,choose,remove,loading,invalid,color}:Props){
  const picker=useRef<HTMLInputElement>(null);
  const names={none:tr("无纹理"),paper:tr("纸纤维"),watercolor:tr("水彩纸"),kraft:tr("牛皮纸"),
    linen:tr("亚麻"),sand:tr("细砂"),image:tr("自选")};
  const options=["none",...textureKinds,...(image?["image" as const]:[])] as const;
  const current=settings.texture==="image"&&!image?"none":settings.texture;
  return <>
    <div className="surface-heading">
      <strong>{tr("背景纹理")}</strong>
      <input type="file" hidden ref={picker} id="canvas-texture-file" accept="image/png,image/jpeg,image/webp"
        onChange={e=>{
          const file=e.target.files?.[0];
          e.target.value="";
          if(file)choose(file);
        }}/>
      <button type="button" className="surface-import" onClick={()=>picker.current?.click()}>
        <HeaderGlyph name="image"/>{image?tr("替换图片"):tr("选择纹理图片")}
      </button>
      {image&&<button className="icon-button" type="button" aria-label={tr("移除纹理图片")} title={tr("移除纹理图片")}
        onClick={remove}><HeaderGlyph name="delete"/></button>}
    </div>
    <div className="settings-themes surface-textures" role="radiogroup" aria-label={tr("背景纹理")}>
      {options.map(key=>{
        const selected=current===key,tile=key==="none"?undefined:key==="image"?image?.tile:textureTile(key);
        const scale=key==="image"&&tile?Math.min(96/tile.width,48/tile.height,1):selected?settings.size/100:1;
        return <label key={key}>
          <input id={"canvas-texture-"+key} type="radio" name="surface-texture" value={key} checked={selected}
            onChange={()=>change({texture:key})}/>
          <span className="background-preview" aria-hidden="true" style={{backgroundColor:color}}>
            {tile&&<SurfaceSample tile={tile} opacity={selected?settings.strength/100:1} scale={scale}/>}
            <span className="theme-check"><HeaderGlyph name="check"/></span>
          </span>
          <span className="theme-label">{names[key]}</span>
        </label>;
      })}
    </div>
    {current!=="none"&&<div className="surface-sliders">
      {([["strength",tr("纹理强度"),0,100,1],["size",tr("纹理大小"),25,400,5]] as const).map(([key,label,min,max,step])=>
        <label key={key}>
          {label}<input id={"canvas-texture-"+key} type="range" min={min} max={max} step={step}
            value={settings[key]} aria-label={label} aria-valuetext={settings[key]+"%"}
            onChange={e=>change({[key]:e.currentTarget.valueAsNumber})}/>
          <span>{settings[key]}%</span>
        </label>)}
    </div>}
    {invalid?<small role="alert">{tr("无法读取纹理。请选择 8 MiB、2400 万像素以内的 PNG、JPEG 或 WebP 静态图片。")}</small>:
      <small role="status">{loading?tr("正在读取图片…"):tr("图片会无限平铺，建议选择边缘能衔接的 PNG、JPEG 或 WebP。")}</small>}
  </>;
}

export function SurfaceSettingsField(){
  const state=useView(useWorkspace().canvasSurface);
  return state&&<>
    <ColorChoices {...state}/>
    <TextureChoices {...state}/>
    {state.temporary&&<small role="alert">{tr("无法保存到本机，设置仅在当前窗口有效。")}</small>}
  </>;
}
