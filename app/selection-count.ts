import {localized,tr} from "./i18n.ts";
import type {Rect} from "../core/geometry.ts";
import type {ScreenArea} from "./text-format-bar.ts";

const countText=localized(()=>({prefix:tr("已选 "),suffix:tr(" 个元素")}));

/** Use the painted frame in CSS pixels, including its screen-space padding. */
export function placeSelectionCount(label:HTMLElement,frame:Rect,count:number,viewport:ScreenArea,origin:DOMRect,controls:readonly (HTMLElement|null)[],actions?:HTMLElement,knob?:{x:number;y:number}){
  if(count<2&&!actions||frame.max.x<viewport.left||frame.min.x>viewport.right||frame.max.y<viewport.top||frame.min.y>viewport.bottom){
    label.hidden=true;if(actions)actions.hidden=true;return;
  }
  const text=`${countText.prefix}${count}${countText.suffix}`;
  if(label.textContent!==text)label.textContent=text;
  label.hidden=count<2;
  const w=label.offsetWidth,h=label.offsetHeight,gap=3;
  const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(value,max));
  const fitX=(x:number)=>clamp(x,viewport.left+gap,viewport.right-w-gap);
  const fitY=(y:number)=>clamp(y,viewport.top+gap,viewport.bottom-h-gap);
  const left=fitX(frame.min.x),above=fitY(frame.min.y-h-(knob?10:gap));
  const obstacles:ScreenArea[]=knob?[{left:knob.x-18,top:knob.y-18,right:knob.x+18,bottom:knob.y+18}]:[];
  for(const el of controls){
    if(!el||el.hidden)continue;
    const box=el.getBoundingClientRect();
    if(box.width&&box.height)obstacles.push({left:box.left-origin.left,top:box.top-origin.top,right:box.right-origin.left,bottom:box.bottom-origin.top});
  }
  const clear=(x:number,y:number)=>obstacles.every(o=>x+w+gap<=o.left||x>=o.right+gap||y+h+gap<=o.top||y>=o.bottom+gap);
  function labelPosition(){
    let x=left,y=above;
    if(!clear(x,y)){
      // Keep the label on the same corner when the floating toolbar occupies the space above it.
      const beside=fitX(frame.min.x-w-gap),inside=fitY(frame.min.y+gap);
      if(beside+w<=frame.min.x-gap&&clear(beside,inside)){x=beside;y=inside;}
      else if(clear(x,inside))y=inside;
      else{
        const xs=[left,...obstacles.flatMap(o=>[fitX(o.left-w-gap),fitX(o.right+gap)])];
        const ys=[above,inside,...obstacles.flatMap(o=>[fitY(o.top-h-gap),fitY(o.bottom+gap)])];
        let nearest=Infinity;
        for(const px of xs)for(const py of ys){
          const distance=(px-left)**2+(py-above)**2;
          if(distance<nearest&&clear(px,py)){nearest=distance;x=px;y=py;}
        }
      }
    }
    return {x,y};
  }
  const {x,y}=labelPosition();
  label.style.left=Math.round(x)+"px";label.style.top=Math.round(y)+"px";
  if(!actions)return;
  actions.hidden=false;
  const aw=actions.offsetWidth,ah=actions.offsetHeight;
  if(!aw||aw+gap*2>viewport.right-viewport.left){actions.hidden=true;return;}
  if(count>=2)obstacles.push({left:x,top:y,right:x+w,bottom:y+h});
  // Interactive controls must never cover a member or a handle. Move to
  // another side or yield to the context menu on a crowded viewport.
  const align=clamp(frame.min.x,viewport.left+gap,viewport.right-aw-gap);
  const gapToFrame=knob?14:7,top=frame.min.y-ah-gapToFrame,bottom=frame.max.y+gapToFrame;
  const side=clamp(frame.min.y,viewport.top+gap,viewport.bottom-ah-gap);
  const points=[[count>=2?x+w+6:align,top],[align,bottom],[frame.max.x+7,side],[frame.min.x-aw-7,side],
    [align,top-(count>=2?h+gap:0)]];
  for(const [ax,ay] of points){
    if(ax<viewport.left||ay<viewport.top||ax+aw>viewport.right||ay+ah>viewport.bottom)continue;
    if(obstacles.some(o=>ax+aw+gap>o.left&&ax<o.right+gap&&ay+ah+gap>o.top&&ay<o.bottom+gap))continue;
    actions.style.left=Math.round(ax)+"px";actions.style.top=Math.round(ay)+"px";return;
  }
  actions.hidden=true;
}
