export const DEFAULT_TEXT_COLOR="#243854";
// Missing and "system" follow the workspace preference. "system-sans" stays fixed.
export const textFamilies=["system","system-sans","simhei","kaiti","arial","roboto","yahei","pingfang","noto-sans","serif","georgia","times","songti","simsun","noto-serif"] as const;
export type BuiltinFamily=typeof textFamilies[number];
export type TextFamily=BuiltinFamily|`local:${string}`;
export const isLocalFontName=(name:string)=>name.length<=128&&name.trim()===name&&!!name&&
  !/^@|[\x00-\x1f\x7f"\\;{}]/u.test(name);
export const isTextFamily=(value:unknown):value is TextFamily=>typeof value==="string"&&
  (value.startsWith("local:")?isLocalFontName(value.slice(6)):textFamilies.some(f=>f===value));
export const textWeights=[400,500,600,700] as const;
export type TextWeight=typeof textWeights[number];
export const isTextWeight=(value:unknown):value is TextWeight=>textWeights.some(weight=>weight===value);
export type TextFace=Readonly<{fontFamily?:TextFamily;fontWeight?:TextWeight;italic?:boolean}>;
export type TextPaint=Readonly<{color:string;colorMode?:"auto"|"custom";background?:string}>;

/** Older projects only stored a color. An explicit choice matching the old default needs a marker. */
export function automaticTextColor(paint:TextPaint & {id?:string}):boolean{
  if(paint.colorMode)return paint.colorMode==="auto";
  return paint.color===DEFAULT_TEXT_COLOR||paint.color==="#52647e"&&(paint.id==="flow-heading"||paint.id==="mind-heading");
}
