/** Small, serializable signatures shared by the parser and the command palette.
 * @ arguments are capabilities, not strings supplied by the document. */
export type CommandResult="ref"|"value"|"void";
function spec(args:string,help:string,result:CommandResult="void"){
  const params=args?args.split(","):[];
  return {params,help,result};
}
export const catalog={
  "board.request":spec("操作","打开工作台操作，需单独确认"),
  "attachment.save":spec("@附件","另存附件，需单独确认"),
  "view.hide":spec("@元素","在本窗口隐藏"),
  "view.focus":spec("@控件","打开控件"),
  "element.lock":spec("@元素","单独锁定元素"),
  "path.create":spec("@坐标区块,闭合?","按 X、Y 两列生成路径","ref"),
  "ink.create":spec("@坐标区块,宽度?,颜色?","按 X、Y 和可选压力生成笔迹","ref"),
  "task.create":spec("标题,x,y","创建独立任务","ref"),
  "control.create":spec("类型,名称,x,y,@目标?,字段?,选项?","创建控件并绑定字段","ref"),
  "control.bind":spec("@控件,@目标,字段","改绑基础控件的目标"),
  "control.source":spec("@控件,@单元格","持续读取起始格到列末作为选项"),
  "control.options":spec("@控件,@区块","从单元格更新去重选项"),
  "task.after":spec("@任务,@前置,间隔?","设定前置任务"),
  "task.unlink":spec("@任务","移除前置关系"),
  "gantt.schedule":spec("@父主题,开始日,间隔?,跳过周末?","按分支顺序排期"),
  "gantt.resolve":spec("@父主题","按分支内前置关系顺延"),
  "line.create":spec("起点x,起点y,终点x,终点y,箭头?","创建自由直线或箭头","ref"),
  "link.bind":spec("@连线,哪端,@元素,端口","把 from 或 to 端绑定到图形或主题"),
  "link.free":spec("@连线,哪端,x,y","将一端移到自由坐标"),
  "link.detach":spec("@连线,哪端","在原处解除已有端点绑定"),
  "link.waypoint":spec("@连线,序号,x,y","设置或追加世界坐标拐点"),
  "link.unpin":spec("@连线,序号?","移除指定拐点或全部拐点"),
  "link.pattern":spec("@连线,线型","设置实线、虚线、点线或点划线"),
  "link.head":spec("@连线,形状","设置箭头形状"),
  "branch.layout":spec("@主题,布局","设置分支布局，inherit 恢复继承"),
  "map.theme":spec("@主题,主题名","设置整图配色"),
  "map.skin":spec("@主题,外形","设置节点外形"),
  "map.spacing":spec("@主题,间距,缩放?","设置间距和可选缩放"),
  "topic.align":spec("@主题,对齐","节点文字对齐"),
  "topic.parent":spec("@主题","取父主题","ref"),
  "topic.child":spec("@主题,序号","按顺序取子主题","ref"),
  "topic.find":spec("@主题,关键词,字段?","从分支中精确查找唯一的标题或备注","ref"),
  "path.vertex":spec("@路径,序号,dx,dy","平移顶点"),
  "path.insert":spec("@路径,段号,比例?","拆分已有线段"),
  "path.curve":spec("@路径,段号,曲线","切换曲线和直线"),
  "path.close":spec("@路径,闭合","闭合或打开路径"),
  "ink.style":spec("@笔迹,宽度,颜色","修改笔迹粗细及颜色"),
  "node.image":spec("@图形,@图片?","从现有图片设置节点配图，省略则移除"),
  "image.restore":spec("@图片,比例?","按原图像素和可选缩放恢复尺寸"),
  "image.ratio":spec("@图片,锁定","锁定或解锁图片比例"),
  "image.shadow":spec("@图片,显示","显示或隐藏图片阴影"),
  "section.wrap":spec("标题,@元素,@元素?,@元素?,@元素?,@元素?,@元素?,@元素?,@元素?","为若干元素创建区域框","ref"),
  "shape.create":spec("标题,x,y,形状?","新建流程节点","ref"),
  "text.create":spec("正文,x,y","新建文字","ref"),
  "card.create":spec("正文,x,y","新建便签","ref"),
  "section.create":spec("名称,x,y,宽,高","新建区域","ref"),
  "map.create":spec("标题,x,y","新建脑图，返回根主题","ref"),
  "topic.create":spec("@父主题,标题,位置?","添加子主题或同级主题","ref"),
  "topic.move":spec("@主题,@目标,位置?","移为子主题或同级前后"),
  "topic.side":spec("@主题,方向","顶层主题切换左右"),
  "topic.remove":spec("@主题","删除主题和后代"),
  "topic.fold":spec("@主题,折叠","展开或折叠"),
  "map.layout":spec("@主题,布局","切换脑图布局"),
  "link.create":spec("@起点,@终点,标签?,起点端口?,终点端口?","连接两个节点","ref"),
  "link.reconnect":spec("@连线,@起点,@终点","重新连接"),
  "link.arrow":spec("@连线,方向","修改箭头"),
  "link.route":spec("@连线,路线","修改路线"),
  "element.move":spec("@元素,x,y","移动到世界坐标"),
  "element.resize":spec("@元素,宽,高","调整尺寸"),
  "element.rotate":spec("@元素,角度","设置角度"),
  "element.duplicate":spec("@元素,dx,dy,保留绑定?","复制并偏移，默认仅复制外观","ref"),
  "element.remove":spec("@元素","删除元素并检查关联"),
  "element.order":spec("@元素,层级","置顶、置底、上移或下移一层"),
  "layout.flow":spec("@节点,@节点,@节点?,@节点?,@节点?,@节点?,@节点?,@节点?","排列流程图"),
  "layout.arrange":spec("@元素,@另一元素,排列,@元素?,@元素?,@元素?,@元素?,@元素?,@元素?","对齐或分布"),
  "group.create":spec("@元素,@另一元素,@元素?,@元素?,@元素?,@元素?,@元素?,@元素?","组合","ref"),
  "group.move":spec("@组合,dx,dy","移动一组"),
  "group.release":spec("@组合","解除组合"),
  "table.create":spec("行数,列数,x,y","创建表格","ref"),
  "table.append":spec("@表格","追加一行","ref"),
  "table.insert":spec("@表格,行号","在指定位置插行","ref"),
  "table.column":spec("@表格,列号","按位置取列","ref"),
  "table.row":spec("@表格,行号","按位置取行","ref"),
  "table.cell":spec("@表格,行号,列号","取格子，行列从 1 开始","ref"),
  "table.linked":spec("@单元格","取已绑定的任务或流程节点","ref"),
  "table.clicked":spec("@表格","本次点击的单元格","ref"),
  "table.selection":spec("@表格","当前选中的范围","ref"),
  "table.connect":spec("@标题列起始格,末行?","按行连接已生成的流程节点"),
  "range.filter":spec("@范围,@筛选列,等于","取匹配行","ref"),
  "range.fixed":spec("@范围","固定当前范围的行列成员","ref"),
  "row.duplicate":spec("@行","复制一行到下一行","ref"),
  "column.duplicate":spec("@列","复制一列到下一列","ref"),
  "table.find":spec("@列,内容","按唯一值查找行","ref"),
  "table.sort":spec("@列,方向,保留表头?","整行排序 asc 或 desc"),
  "table.bind":spec("@单元格,@任务,字段,双向?","绑定单元格与任务字段"),
  "table.unbind":spec("@单元格,还原?","解除绑定，可还原原文"),
  "table.tasks":spec("@起始格,@父主题,末行?","按标题列生成缺少的子任务"),
  "table.generate":spec("@起始格,@样板图形,x,y,末行?","按行套用图形样式"),
  "table.nodes":spec("@起始格,x,y,末行?","按标题列生成缺少的流程节点"),
  "table.records":spec("@单元格,@父主题","追加缺少的任务行"),
  "table.map":spec("@起始格,标题列号,字段,双向?,末行?","沿用标题列绑定的任务"),
  "table.matchBy":spec("@起始格,@父主题,键列号,任务键,字段,双向?,末行?","用 id、note、tags 或 text 唯一匹配子任务"),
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
  "range.check":spec("@范围,类型,候选值?","校验 required、unique、number、integer、date、progress、status、boolean 或 enum"),
  "range.pick":spec("@单元格,@单元格?,@单元格?,@单元格?,@单元格?,@单元格?,@单元格?,@单元格?","按已命名的同列格引用取固定成员","ref"),
  "range.down":spec("@范围","按首行向下填充"),
  "range.right":spec("@范围","按首列向右填充"),
  "row.fit":spec("@范围","单独适应行高"),
  "column.fit":spec("@范围","单独适应列宽"),
  "row.even":spec("@范围","均分行高"),
  "column.even":spec("@范围","均分列宽"),
  "row.height":spec("@范围,高度","设置行高"),
  "column.width":spec("@范围,宽度","设置列宽"),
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

export const isCreation=(name:Operation)=>name.endsWith(".create")||name==="section.wrap"||name==="element.duplicate"||name==="table.append"||name==="column.append";
export const isQuery=(name:Operation)=>catalog[name].result==="value"||["topic.parent","topic.child","topic.find","table.cell","table.column","table.row","row.cell","range.between","table.find","range.filter","range.fixed","range.pick","range.check"].includes(name);

/** Both compiler and planner check the same reference contracts. */
export type Scope="table"|"row"|"col"|"cell"|"range"|"object";
const results:Partial<Record<Operation,Scope>>={
  "table.create":"table","table.row":"row","table.find":"row","table.insert":"row","table.append":"row","row.duplicate":"row",
  "table.column":"col","column.insert":"col","column.append":"col","column.duplicate":"col",
  "table.cell":"cell","row.cell":"cell","table.clicked":"cell","table.selection":"range",
  "range.pick":"range","range.fixed":"range","range.between":"range","range.filter":"range"
};
export const resultScope=(name:Operation)=>results[name];
export function checkScope(name:Operation,i:number,scope:Scope|undefined){
  if(!scope)return;
  const param=catalog[name].params[i];
  if(param==="@表格"&&scope!=="table")return "需要整张表格引用";
  if(param==="@行"&&scope!=="row"&&!(name==="row.cell"&&scope==="cell"))return "需要行引用，请先用 table.row 取行";
  if(["@列","@筛选列"].includes(param)&&scope!=="col")return "需要列引用，请先用 table.column 取列";
  if((param.replace(/\?$/,"")==="@单元格"||param==="@左上角"||name==="range.between")&&scope!=="cell")return "需要单元格引用";
  if(param.replace(/\?$/,"")==="@元素"&&["cell","row","col","range"].includes(scope))return "需要元素本身";
}
