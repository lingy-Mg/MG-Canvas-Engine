export type ComponentDock={
  dock:"bottom"|"left";
  page:"assets"|"controls";
  pinned:boolean;
};

const key="mg-canvas:component-dock";
// The editor owns this state and passes the same object to the lazy workbench.
// Search, drafts and board data stay out of the saved preference.
export function readComponentDock():ComponentDock{
  let raw="";
  try{raw=localStorage.getItem(key)??"";}catch{/* session only */}
  const [dock,page,visible]=raw.split("/");
  return {dock:dock==="left"?"left":"bottom",page:page==="assets"?"assets":"controls",
    pinned:dock==="left"&&visible==="open"};
}
export function rememberDock(state:ComponentDock,visible:boolean){
  state.pinned=visible&&state.dock==="left";
  try{localStorage.setItem(key,[state.dock,state.page,state.pinned?"open":"closed"].join("/"));}catch{/* session only */}
}
