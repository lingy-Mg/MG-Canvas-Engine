const calloutNames:Readonly<Record<string,string>>={
  note:"笔记",abstract:"摘要",summary:"摘要",tldr:"摘要",info:"信息",todo:"待办",
  tip:"提示",hint:"提示",important:"重要",success:"成功",check:"检查",done:"完成",
  question:"问题",help:"帮助",faq:"常见问题",warning:"警告",caution:"注意",attention:"注意",
  failure:"失败",fail:"失败",missing:"缺失",danger:"危险",error:"错误",bug:"缺陷",
  example:"示例",quote:"引用",cite:"引用",
};

export function calloutTitle(type:string):string {
  const key=type.toLowerCase();
  return Object.hasOwn(calloutNames,key)?calloutNames[key]:type;
}

// Represent an excerpt with ordinary card Markdown. Code blocks and
// private metadata are excluded by the excerpt reader.
export function displayNoteLine(line:string):string {
  // Older excerpts stripped the blockquote marker but left [!type] behind.
  const callout=/^[ \t]*(?:>[ \t]*)*\[!([\p{L}\p{N}_-]+)(?:\|[^\[\]]*)?\](?![(\[:])[+-]?[ \t]*(.*)$/u.exec(line);
  if(callout)return "> "+(callout[2].trim()||calloutTitle(callout[1]));
  const task=/^([ \t]*(?:>[ \t]*)*)(?:([-+*]|\d+[.)])[ \t]+)?\[([ xX])\](?![(\[:])[ \t]*(.*)$/.exec(line);
  if(!task)return line;
  const [,indent,marker,state,body]=task;
  const number=marker&&/^\d/.test(marker)?marker+" ":"";
  return indent+number+(state===" "?"☐":"☑")+(body?" "+body:"");
}
