export type ComponentDock={
  dock:"bottom"|"left";
  page:"assets"|"controls";
  pinned:boolean;
  /** Windows stores the actual side with its workspace. Keep the old key for the page and open state only. */
  desktop?:{
    select:(panel:"components"|"properties")=>void;
    close:(panel:"components"|"properties")=>void;
    visible:(panel:"components"|"properties")=>boolean;
    insets:(width:number)=>{left:number;right:number};
  };
};

const key="mg-canvas:component-dock";
// The editor owns this state and passes the same object to the lazy workbench.
// Search, drafts and board data stay out of the saved preference.
export function readComponentDock(desktop?:ComponentDock["desktop"]):ComponentDock{
  let raw="";
  try{raw=localStorage.getItem(key)??"";}catch{/* session only */}
  const [dock,page,visible]=raw.split("/");
  const sidebar=!!desktop||dock==="left";
  return {...desktop&&{desktop},dock:sidebar?"left":"bottom",page:page==="assets"?"assets":"controls",
    pinned:dock==="left"&&visible==="open"};
}
export function rememberDock(state:ComponentDock,visible:boolean){
  state.pinned=visible&&state.dock==="left";
  try{localStorage.setItem(key,[state.dock,state.page,state.pinned?"open":"closed"].join("/"));}catch{/* session only */}
}
