import type {EditorSession} from "../session/editor.ts";
import type {AssetVault} from "./image-assets.ts";
import type {DrawingViewport} from "./flow-placement.ts";
import {planCanvasFlow} from "./canvas-flow-plan.ts";
import {applyCanvasBatch} from "./canvas-tool-edits.ts";

export function drawCanvasFlow(editor:EditorSession,vault:AssetVault,args:Record<string,unknown>,view:DrawingViewport){
  const {operations,report}=planCanvasFlow(editor.doc,args,view);
  return {...applyCanvasBatch(editor,vault,operations,"AI 创建流程图"),...report};
}
