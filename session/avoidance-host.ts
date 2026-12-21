import {discardGeometryCopy,prepareGeometryCopy,type BoardDocument} from "../core/document.ts";
import {prepareConnections} from "../core/connection-index.ts";
import {isValidatedHistoryDocument,prepareShapeMoves} from "../core/history.ts";
import {groupUnit,selectionGroupOf} from "../core/flow-groups.ts";
import {projectGeometry,mergeBounds} from "../scene/board.ts";
import {boxBounds,shapeOutlinePoints} from "../core/geometry.ts";
import {moveObjects,movePatches,objectOrigin} from "./transform.ts";

function* prepare(doc:BoardDocument){
  if(!isValidatedHistoryDocument(doc))return;
  yield* prepareConnections(doc);
  yield* prepareGeometryCopy(doc);
}
// A deferred module must use the live editor's existing caches and history.
// Create this bridge only on activation. Never bundle a second document engine.
export function avoidanceHost(){
  return {prepare,prepareShapeMoves,discardGeometryCopy,moveObjects,movePatches,objectOrigin,groupUnit,selectionGroupOf,
    projectGeometry,mergeBounds,boxBounds,shapeOutlinePoints};
}
export type AvoidanceHost=ReturnType<typeof avoidanceHost>;
