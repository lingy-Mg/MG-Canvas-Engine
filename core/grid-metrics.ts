/** Design dimensions use the base grid, independently of zoom and pointer snapping. */
export const GRID_STEP=22;
export const gridDimensions=(columns:number,rows:number)=>Object.freeze({width:columns*GRID_STEP,height:rows*GRID_STEP});
export const gridCeiling=(size:number)=>Math.ceil(size/GRID_STEP)*GRID_STEP;

const halfStep=GRID_STEP/2;
export const halfGridGap=(gap:number)=>Math.max(1,Math.round(gap/halfStep))*halfStep;
