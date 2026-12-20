/** Small, serializable signatures shared by the parser and the command palette.
 * @ arguments are capabilities, not strings supplied by the document. */
type Result="ref"|"value"|"void";
function spec(args:string,help:string,result:Result="void"){
  const params=args?args.split(","):[];
  return {params,help,result};
}
export const catalog={
  "shape.create":spec("标题,x,y,形状?","新建流程节点","ref"),
  "text.create":spec("正文,x,y","新建文字","ref"),
  "card.create":spec("正文,x,y","新建便签","ref"),
  "section.create":spec("名称,x,y,宽,高","新建区域","ref"),
  "map.create":spec("标题,x,y","新建脑图，返回根主题","ref"),
  "topic.create":spec("@父主题,标题","添加子主题","ref"),
  "topic.move":spec("@主题,@父主题","移动到另一主题下"),
  "topic.remove":spec("@主题","删除主题和后代"),
  "topic.fold":spec("@主题,折叠","展开或折叠"),
  "map.layout":spec("@主题,布局","切换脑图布局"),
  "link.create":spec("@起点,@终点,标签?","连接两个节点","ref"),
  "link.reconnect":spec("@连线,@起点,@终点","重新连接"),
  "link.route":spec("@连线,路线","修改路线"),
  "element.move":spec("@元素,x,y","移动到世界坐标"),
  "element.resize":spec("@元素,宽,高","调整尺寸"),
  "element.rotate":spec("@元素,角度","设置角度"),
  "element.duplicate":spec("@元素,dx,dy","复制并偏移","ref"),
  "element.remove":spec("@元素","删除元素并检查关联"),
  "element.order":spec("@元素,层级","置顶或置底"),
  "layout.arrange":spec("@元素,@另一元素,排列","对齐或分布"),
  "group.create":spec("@元素,@另一元素","组合","ref"),
  "group.move":spec("@组合,dx,dy","移动一组"),
  "group.release":spec("@组合","解除组合"),
  "table.create":spec("行数,列数,x,y","创建表格","ref"),
  "table.append":spec("@表格","追加一行","ref"),
  "table.insert":spec("@表格,行号","在指定位置插行","ref"),
  "table.column":spec("@表格,列号","按位置取列","ref"),
  "table.row":spec("@表格,行号","按位置取行","ref"),
  "table.cell":spec("@表格,行号,列号","取格子，行列从 1 开始","ref"),
  "table.find":spec("@列,内容","按唯一值查找行","ref"),
  "table.sort":spec("@列,方向,保留表头?","整行排序 asc 或 desc"),
  "table.bind":spec("@单元格,@任务,字段,双向?","绑定单元格与任务字段"),
  "table.unbind":spec("@单元格,还原?","解除绑定，可还原原文"),
  "table.tasks":spec("@起始格,@父主题,末行?","按标题列生成缺少的子任务"),
  "table.nodes":spec("@起始格,x,y,末行?","按标题列生成缺少的流程节点"),
  "table.records":spec("@单元格,@父主题","追加缺少的任务行"),
  "table.map":spec("@起始格,标题列号,字段,双向?,末行?","沿用标题列绑定的任务"),
  "table.match":spec("@起始格,@父主题,标题列号,字段,双向?,末行?","按唯一标题匹配子任务"),
  "tree.bind":spec("@树型单元格,字段,双向?","按树型表格列绑定末级任务"),
  "table.fit":spec("@表格","适应内容"),
  "column.insert":spec("@表格,列号","插入列","ref"),
  "column.append":spec("@表格","追加一列","ref"),
  "column.remove":spec("@列","移除列"),
  "column.move":spec("@列,偏移","移动列"),
  "row.cell":spec("@行,@列","按行和列取格","ref"),
  "row.remove":spec("@行","移除行"),
  "row.move":spec("@行,偏移","移动行"),
  "range.between":spec("@起点,@终点","选矩形区域","ref"),
  "range.fill":spec("@范围,内容","填充文字"),
  "range.clear":spec("@范围","清空内容"),
  "range.copy":spec("@范围,@左上角","复制内容和格式"),
  "range.format":spec("@范围,属性,值","设置样式"),
  "style.reset":spec("@范围","清除单元格格式"),
  "range.sum":spec("@范围","求和","value"),
  "range.min":spec("@范围","最小值","value"),
  "range.max":spec("@范围","最大值","value"),
  "range.count":spec("@范围,内容?","计数，省略内容时统计非空格","value"),
  "range.unique":spec("@范围,分隔符?","去重并拼接","value"),
  "view.locate":spec("@元素","定位到对象"),
  "view.select":spec("@元素","选中对象"),
  "view.outline":spec("@主题","打开大纲"),
  "view.gantt":spec("@任务","打开甘特图")
} as const;
export type Operation=keyof typeof catalog;
export const operation=(key:string)=>Object.hasOwn(catalog,key)?catalog[key as Operation]:undefined;
export const usesOperations=(code:string)=>/\b[a-zA-Z]\w*\s*\.\s*[a-zA-Z]\w*\s*\(/.test(code)&&
  [...code.matchAll(/\b([a-zA-Z]\w*)\s*\.\s*([a-zA-Z]\w*)\s*\(/g)].some(([,a,b])=>operation(a+"."+b));

export const isCreation=(name:Operation)=>name.endsWith(".create")||name==="element.duplicate"||name==="table.append"||name==="column.append";
export const isQuery=(name:Operation)=>catalog[name].result==="value"||["table.cell","table.column","table.row","row.cell","range.between","table.find"].includes(name);
