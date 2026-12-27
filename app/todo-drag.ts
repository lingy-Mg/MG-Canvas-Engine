/** Preview only. Keep DOM order and focus intact until a single drop is committed. */
export function bindTodoDrag(list:HTMLElement,rotation:number,move:(from:number,to:number)=>void){
  let held=false;
  list.addEventListener("contextmenu",event=>{
    if(held||(event.target as Element).closest(".mc-todo-grip")){
      event.preventDefault();event.stopPropagation();
    }
  });
  list.addEventListener("pointerdown",start=>{
    const grip=(start.target as Element).closest(".mc-todo-grip");
    if(!grip||!start.isPrimary||start.button!==0)return;
    start.preventDefault();start.stopPropagation();
    if(held)return;
    const rows=Array.from(list.children,(node,index)=>({row:node as HTMLElement,index})).filter(x=>!x.row.hidden);
    const from=rows.findIndex(x=>x.row.contains(grip));
    if(from<0||rows.length<2)return;
    const source=rows[from],id=start.pointerId,cos=Math.cos(rotation),sin=Math.sin(rotation);
    try{list.setPointerCapture(id);}catch{return;}
    held=true;
    const controller=new AbortController(),{signal}=controller;
    let point=start,frame=0,moving=false,target=source;
    function clear(){
      held=false;controller.abort();cancelAnimationFrame(frame);
      source.row.classList.remove("mc-todo-moving");
      target.row.classList.remove("mc-todo-before","mc-todo-after");
      if(list.hasPointerCapture(id))list.releasePointerCapture(id);
    }
    function preview(){
      // Project onto the list's local Y axis. The bounding width includes
      // both rotated sides, while row offsets are in unscaled layout pixels.
      const rect=list.getBoundingClientRect(),h=list.offsetHeight;
      const scale=rect.width/(Math.abs(cos)*list.offsetWidth+Math.abs(sin)*h);
      if(!scale||!h)return 0;
      const dx=point.clientX-rect.left-rect.width/2,dy=point.clientY-rect.top-rect.height/2;
      const y=h/2+(dy*cos-dx*sin)/scale;
      const at=rows[0].row.offsetTop+list.scrollTop+Math.max(0,Math.min(h-1,y));
      let low=0,high=rows.length;
      while(low+1<high){
        const mid=(low+high)>>1;
        if(rows[mid].row.offsetTop<=at)low=mid;else high=mid;
      }
      if(target!==rows[low]){
        target.row.classList.remove("mc-todo-before","mc-todo-after");
        target=rows[low];
        if(target!==source)target.row.classList.add(target.index<source.index?"mc-todo-before":"mc-todo-after");
      }
      const edge=Math.min(16,h/4);
      return Math.max(-10,Math.min(10,y<edge?y-edge:y>h-edge?y-h+edge:0));
    }
    function tick(){
      // A face replacement can detach the capture target before it receives
      // lostpointercapture. Release the temporary window listeners as well.
      if(!list.isConnected||!list.hasPointerCapture(id)||list.closest("[inert]"))return clear();
      if(moving){
        const speed=preview();
        if(speed)list.scrollTop+=speed;
      }
      frame=requestAnimationFrame(tick);
    }
    function track(event:PointerEvent){
      point=event;
      if(!moving&&Math.hypot(point.clientX-start.clientX,point.clientY-start.clientY)>=(start.pointerType==="touch"?8:5)){
        moving=true;source.row.classList.add("mc-todo-moving");
      }
    }
    list.addEventListener("pointermove",event=>{if(event.pointerId===id)track(event);},{signal});
    list.addEventListener("pointerup",event=>{
      if(event.pointerId!==id)return;
      track(event);
      if(moving)preview();
      clear();
      if(target!==source&&list.isConnected&&!list.closest("[inert]"))move(source.index,target.index);
    },{signal});
    for(const type of ["pointercancel","lostpointercapture"] as const)
      list.addEventListener(type,event=>{if(event.pointerId===id&&event.target===list)clear();},{signal});
    window.addEventListener("blur",clear,{signal});
    window.addEventListener("keydown",event=>{
      if(event.key==="Escape"){event.preventDefault();event.stopPropagation();clear();}
    },{capture:true,signal});
    frame=requestAnimationFrame(tick);
  });
}
