import {localized,tr} from "./i18n.ts";
export const routes=localized(()=>([["straight",tr("直线")],["orthogonal",tr("折线")],["curve",tr("曲线")]] as const));
export const arrows=localized(()=>([["none",tr("无")],["start",tr("起点")],["end",tr("终点")],["both",tr("两端")]] as const));
export const patterns=localized(()=>([["solid",tr("实线")],["dashed",tr("虚线")],["dotted",tr("点线")],["dashDot",tr("点划线")]] as const));
export const heads=localized(()=>([["triangle",tr("实心")],["open",tr("开放")],["stealth",tr("燕尾")],["diamond",tr("菱形")]] as const));

export const connectionMenus=localized(()=>([
  ["routing",tr("走线"),[["auto",tr("自动")],...routes]],
  ["linePattern",tr("线型"),patterns],
  ["arrow",tr("箭头"),arrows],
  ["arrowhead",tr("端点样式"),heads],
] as const));
