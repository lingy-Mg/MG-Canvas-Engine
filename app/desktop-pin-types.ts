import type {Point} from "../core/geometry.ts";

export type PinMode="top"|"desk"|"edge";
export type PinSide="left"|"right"|"top"|"bottom";
export const defaultPinSide:PinSide="right";
export type PinDisplay={id:string;name:string;primary:boolean;current?:boolean;x:number;y:number;width:number;height:number};
export type PinSample=Point&{pressure:number;time:number};
export type PinRegion={x:number;y:number;width:number;height:number};
// Region uses board coordinates. Window geometry is native physical pixels.
export type PinSpec={id:string;mode:PinMode;region:PinRegion;x:number;y:number;width:number;height:number;
  side?:PinSide;display?:string;anchor?:[number,number];collapsed:boolean;transparent:boolean;passThrough:boolean};
export type PinRequest=
  |{action:"ready"|"resize";width:number;height:number;ratio:number}
  |{action:"focus"|"remove"|"fold"|"cancel"|"geometry"|"undo"|"redo"}
  |{action:"mode";mode:PinMode}
  |{action:"displays"}
  |{action:"previewDrag";point:[number,number];grip:[number,number];request:number}
  |{action:"dropDrag";point:[number,number];grip:[number,number]}
  |{action:"cancelDrag"}
  |{action:"place";side:PinSide;display?:string}
  |{action:"edit"|"tap"|"note";point:Point;frame:number}
  |{action:"locate";point:Point;frame:number;request:number}
  |{action:"draw";sequence:number;tool:"ink"|"erase"|"rect"|"line";samples:PinSample[];device:"mouse"|"pen"|"touch"}
  |{action:"move";point:Point;to:Point;frame:number}
  |{action:"save";text:string};
export type PinResponse=
  |{kind:"config";pin:PinSpec;title:string;dark:boolean;english:boolean;color:string;baseWidth:number}
  |{kind:"displays";items:PinDisplay[]}
  |{kind:"dragPreview";side:PinSide|null;request:number}
  |{kind:"frame";image:Blob;frame:number;drawn:number}
  |{kind:"edit";text:string}
  |{kind:"outline";rect:PinRegion;request:number}
  |{kind:"saved"}
  |{kind:"error";message:string;rejected?:number};
