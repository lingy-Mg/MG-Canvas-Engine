import type {Primitive} from "../scene/board.ts";

type Branch=Extract<Primitive,{kind:"path"}>;

/** Conceal the change in width where a curved branch joins a topic underline. */
export function topicBranchProfile(item:Branch,alignX:(x:number)=>number=x=>x){
  const [a,,,b]=item.points,{start,end}=item.junction!,width=item.width;
  const x1=start===undefined?a.x:alignX(a.x),x2=alignX(b.x),sign=Math.sign(x2-x1);
  const shoulder=Math.min(Math.abs(x2-x1)/4,Math.max(8,3*Math.max(start??width,end,width)));
  const xStart=start===undefined||start===width?x1:alignX(x1+sign*shoulder);
  const xEnd=end===width?x2:alignX(x2-sign*shoulder);
  return {x1,xStart,mid:(xStart+xEnd)/2,xEnd,x2};
}

type Path=Pick<CanvasPath,"moveTo"|"bezierCurveTo"|"lineTo"|"closePath">;
export function traceBranchTaper(path:Path,from:number,to:number,y:number,fromWidth:number,toWidth:number){
  const mid=(from+to)/2,h1=fromWidth/2,h2=toWidth/2;
  path.moveTo(from,y-h1);path.bezierCurveTo(mid,y-h1,mid,y-h2,to,y-h2);
  path.lineTo(to,y+h2);path.bezierCurveTo(mid,y+h2,mid,y+h1,from,y+h1);path.closePath();
}
