// Low priority first. Commands pinned by the user keep their relative order
// and stay until the less important default tools have moved into More.
const first=["customize","tool-image","tool-element-notes","tool-path","tool-section","tool-interactions","tool-document"];
const last=["tool-ink","tool-table","tool-sticky","tool-hand","tool-multi","tool-connect","tool-shapes","tool-mind","tool-select"];
function priority(id:string){
  const index=first.indexOf(id);
  if(index>=0)return index;
  const keep=last.indexOf(id);
  return first.length+keep+1;
}

export function foldedDockItems(items:readonly {id:string;width:number}[],limit:number,more:number){
  const folded=new Set<string>();
  let used=items.reduce((sum,item)=>sum+item.width,0);
  if(used<=limit)return folded;
  used+=more;
  const candidates=items.filter(item=>item.id!=="settings").reverse().sort((a,b)=>priority(a.id)-priority(b.id));
  for(const {id,width} of candidates){
    folded.add(id);
    used-=width;
    if(used<=limit)break;
  }
  return folded;
}
