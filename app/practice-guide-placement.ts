import {placeNoteBubble} from "./element-note-bubbles.ts";
import {overlapsArea} from "./topic-quick-add.ts";

const targets:Record<string,string>={
  select:"#practice-target",add:"#topic-quick-child",write:"textarea.inline-text",
  save:".desktop-toolbar-tools [data-workbench-command=save]",
};

/** Anchor to the actual screen bounds after the canvas and its floating controls move. */
export function placePracticeGuide(root:ParentNode){
  const card=root.querySelector<HTMLElement>(".practice-guide");
  if(!card)return;
  const step=card.dataset.practiceStep??"",selector=targets[step];
  const anchor=selector&&root.querySelector<HTMLElement>(selector)?.getClientRects()[0];
  const viewport=root.querySelector<HTMLElement>("#viewport");
  if(!anchor||!viewport||getComputedStyle(card).position!=="fixed"){
    delete card.dataset.tail;return;
  }
  const frame=viewport.getBoundingClientRect();
  const bounds={left:frame.left+10,top:frame.top+8,right:frame.right-10,bottom:frame.bottom-10};
  if(step!=="save"&&!overlapsArea(anchor,bounds)){delete card.dataset.tail;return;}
  const obstacles=Array.from(viewport.querySelectorAll<HTMLElement>(
    ".tool-strip,[data-canvas-top],[data-canvas-bottom],#text-format-bar,#mind-quick-panel,.topic-quick-add"
  )).flatMap(el=>Array.from(el.getClientRects()));
  const spot=placeNoteBubble(anchor,bounds,[{width:card.offsetWidth,height:card.offsetHeight,text:""}],
    area=>obstacles.some(box=>overlapsArea(area,box))||
      step==="save"&&(area.left>anchor.left+anchor.width/2||area.right<anchor.left+anchor.width/2));
  if(!spot){delete card.dataset.tail;return;}
  const {area,tail,to}=spot;
  card.style.setProperty("--guide-x",Math.round(area.left)+"px");
  card.style.setProperty("--guide-y",Math.round(area.top)+"px");
  card.style.setProperty("--guide-tip",(tail==="left"||tail==="right"?to.y-area.top:to.x-area.left)+"px");
  card.dataset.tail=tail;
}
