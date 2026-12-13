export const routes=[["straight","直线"],["orthogonal","折线"],["curve","曲线"]] as const;
export const arrows=[["none","无"],["start","起点"],["end","终点"],["both","两端"]] as const;
export const patterns=[["solid","实线"],["dashed","虚线"],["dotted","点线"],["dashDot","点划线"]] as const;
export const heads=[["triangle","实心"],["open","开放"],["stealth","燕尾"],["diamond","菱形"]] as const;

export const connectionMenus=[
  ["routing","走线",[["auto","自动"],...routes]],
  ["linePattern","线型",patterns],
  ["arrow","箭头",arrows],
  ["arrowhead","端点样式",heads],
] as const;
