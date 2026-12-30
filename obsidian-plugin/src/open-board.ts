import type {App,TFile,WorkspaceLeaf} from "obsidian";
import type {BoardView} from "./host-view.ts";

export const BOARD_VIEW="mgcanvas-board";

type Jump={subpath?:string;done:Promise<void>};
const opening=new WeakMap<TFile,Jump>();

function checkFile(app:App,file:TFile) {
  if (file.extension!=="mgcanvas" || app.vault.getFileByPath(file.path)!==file)
    throw new Error("画板已被删除或替换，请重新查找。");
}

function matches(leaf:WorkspaceLeaf,file:TFile) {
  const view=leaf.view as BoardView;
  return view.file===file && view.canReveal?.(file);
}

function existingBoard(app:App,file:TFile) {
  const {workspace}=app;
  const leaves=workspace.getLeavesOfType(BOARD_VIEW);
  const active=workspace.activeLeaf;
  if (active && leaves.includes(active) && matches(active,file)) return active;
  // A restored background tab only has a path until Obsidian loads it.
  // Prefer an actual editor and check the live file again after revealLeaf.
  return leaves.find(leaf=>matches(leaf,file)) ??
    leaves.find(leaf=>leaf.isDeferred && leaf.getViewState().state?.file===file.path);
}

async function showBoard(app:App,file:TFile,jump:{subpath?:string},newTab:boolean) {
  try {
    checkFile(app,file);
    const {workspace}=app;
    const existing=newTab?undefined:existingBoard(app,file);
    const leaf=existing ?? workspace.getLeaf("tab");
    if (existing) {
      if (leaf!==workspace.activeLeaf || leaf.isDeferred) await workspace.revealLeaf(leaf);
    } else {
      const initial=jump.subpath;
      await leaf.openFile(file,initial?{eState:{subpath:initial}}:undefined);
      if (!jump.subpath || jump.subpath===initial) return;
    }
    checkFile(app,file);
    if (!workspace.getLeavesOfType(BOARD_VIEW).includes(leaf) || !matches(leaf,file))
      throw new Error("画板标签已变化，请重新打开。");
    if (workspace.activeLeaf!==leaf) workspace.setActiveLeaf(leaf,{focus:true});
    if (jump.subpath) leaf.setEphemeralState({subpath:jump.subpath});
  } finally {
    if (!newTab) opening.delete(file);
  }
}

/** Concurrent links to one board share the open, with the last requested
 * object taking precedence. An explicit new tab always has its own editor. */
export function openBoard(app:App,file:TFile,subpath?:string,newTab=false):Promise<void> {
  if (newTab) return showBoard(app,file,{subpath},true);
  const pending=opening.get(file);
  if (pending) {
    if (subpath) pending.subpath=subpath;
    return pending.done;
  }
  const jump:Jump={subpath,done:Promise.resolve().then(()=>showBoard(app,file,jump,false))};
  opening.set(file,jump);
  return jump.done;
}
