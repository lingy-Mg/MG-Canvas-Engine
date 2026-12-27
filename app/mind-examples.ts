import type {MindMap,SelectableMindLayout,Topic} from "../core/document.ts";
import {offsetCalendarDate} from "../core/calendar-date.ts";
import {allocateId} from "../core/id.ts";

type Content=Pick<Topic,"structureData"|"date"|"endDate">;
type Entry=Content&{text:string;children:readonly Entry[]};

/** Sample content is a regular editable tree. Keep the chosen origin, palette
 * and typography, and don't introduce extra board objects or task links. */
export function mindExample(blank:MindMap&{layout:SelectableMindLayout},english:boolean,today:string):MindMap{
  const t=(zh:string,en:string)=>english?en:zh;
  const n=(zh:string,en:string,children:Entry[]=[],content?:Content):Entry=>({text:t(zh,en),children,...content});
  const row=(zh:string,en:string,owner:string,state:string,children:Entry[]=[])=>n(zh,en,children,
    {structureData:{cells:{owner,state}}});
  const day=(days:number)=>offsetCalendarDate(today,days)??today;
  function content():Entry{
    switch(blank.layout){
      case "balanced":return n("周末露营","Weekend camping",[
        n("去哪里","Location",[n("湖畔营地","Lakeside"),n("备用营地","Backup site")]),
        n("带什么","Packing",[n("帐篷和睡袋","Tent and bags"),n("炉具和食材","Stove and food")]),
        n("怎么玩","Activities",[n("徒步","Hiking"),n("观星","Stargazing")]),
        n("出发前","Preparation",[n("确认天气","Check weather"),n("预约车位","Book parking")]),
      ]);
      case "right":return n("制作播客","Make a podcast",[
        n("策划","Plan",[n("确定选题","Pick a topic"),n("邀请嘉宾","Invite a guest")]),
        n("录制","Record",[n("试音","Check audio"),n("访谈","Interview")]),
        n("发布","Publish",[n("剪辑","Edit audio"),n("撰写简介","Write show notes")]),
      ]);
      case "left":return n("开一家书店","Open a bookshop",[
        n("找好店面","Find a space",[n("考察街区","Explore areas"),n("核算租金","Check rent")]),
        n("备好图书","Stock books",[n("拟定书单","Make a list"),n("联系书商","Find suppliers")]),
        n("筹备开业","Plan opening",[n("布置橱窗","Design display"),n("邀请读者","Invite readers")]),
      ]);
      case "tree":return n("项目资料","Project files",[
        n("调研","Research",[n("访谈","Interviews",[n("访谈提纲","Guide"),n("录音整理","Transcripts")]),n("问卷","Surveys")]),
        n("设计","Design",[n("草图","Sketches"),n("原型","Prototypes")]),
        n("交付","Delivery",[n("源文件","Source files"),n("操作说明","Instructions")]),
      ]);
      case "logic":return n("延长开放时间","Extend opening hours",[
        n("读者有需求","Reader demand",[n("晚间座位坐满","Evening seats full"),n("问卷支持延时","Survey in favor")]),
        n("运营可行","Feasible cost",[n("轮班已有余量","Spare staff time"),n("照明分区控制","Zoned lighting")]),
        n("先做小范围试点","Pilot first",[n("周五延长一小时","Add one hour on Friday"),n("记录到访人数","Count visits")]),
      ]);
      case "org":return n("展览策划组","Exhibition team",[
        n("策展","Curatorial",[n("选品","Selection"),n("文案","Writing")]),
        n("设计","Design",[n("空间","Spatial"),n("视觉","Visual")]),
        n("运营","Operations",[n("接待","Reception"),n("导览","Guides")]),
      ]);
      case "bracket":return n("乐器分类","Instruments",[
        n("弦乐器","Strings",[n("小提琴","Violin"),n("大提琴","Cello")]),
        n("管乐器","Winds",[n("长笛","Flute"),n("单簧管","Clarinet")]),
        n("打击乐器","Percussion",[n("定音鼓","Timpani"),n("木琴","Xylophone")]),
      ]);
      case "fishbone":return n("交付延期","Late delivery",[
        n("需求","Scope",[n("需求频繁变更","Frequent changes"),n("验收标准模糊","Unclear criteria")]),
        n("协作","Teamwork",[n("交接遗漏","Missed handoff"),n("反馈滞后","Slow feedback")]),
        n("资源","Resources",[n("物料晚到","Late supplies"),n("人手不足","Short staffing")]),
        n("流程","Process",[n("评审排队","Review backlog"),n("返工过多","Repeated rework")]),
      ]);
      case "grid":return n("阅读角布置","Reading nook",[
        n("书架","Shelves",[n("靠墙固定","Wall mounted")]),n("座椅","Seating",[n("单人沙发","Armchair")]),
        n("照明","Lighting",[n("可调台灯","Task lamp")]),n("绿植","Plants",[n("窗台盆栽","Window pots")]),
        n("收纳","Storage",[n("杂志篮","Magazine bin")]),n("装饰","Decor",[n("照片墙","Photo wall")]),
      ]);
      case "tree-table":return n("市集筹备","Market plan",[
        row("场地","Venue",t("小林","Lin"),t("已确定","Booked"),[
          row("摊位分区","Stall layout",t("小林","Lin"),t("待确认","In review")),
          row("用电检查","Power check",t("小何","He"),t("待安排","To plan")),
        ]),
        row("招募","Vendors",t("小陈","Chen"),t("进行中","In progress"),[
          row("报名表","Sign-up form",t("小陈","Chen"),t("已发布","Published")),
        ]),
      ],{structureData:{columns:[{id:"owner",title:t("负责人","Owner")},{id:"state",title:t("进度","Status")}]}});
      case "timeline":return n("新刊上线","Magazine launch",[
        n("选题会","Kickoff",[],{date:day(0)}),
        n("采编","Editorial",[n("采访","Interview",[],{date:day(2)}),n("定稿","Final draft",[],{date:day(5)})],
          {date:day(1),endDate:day(5)}),
        n("校对","Proofread",[],{date:day(7),endDate:day(8)}),
        n("发布","Publish",[],{date:day(10)}),n("复盘","Retrospective"),
      ]);
    }
  }
  const topics:Record<string,Topic>=Object.create(null);
  function build({text,children,...extra}:Entry,id=allocateId("topic"),side?:Topic["side"]):string{
    const childIds=children.map((entry,i)=>build(entry,undefined,id!==blank.rootId?undefined:
      blank.layout==="balanced"?(i%2?"left":"right"):blank.layout==="left"||blank.layout==="right"?blank.layout:undefined));
    topics[id]={id,text,childIds,collapsed:false,...(side?{side}:{}),...extra};
    return id;
  }
  build(content(),blank.rootId);
  return {...blank,topics,...(blank.layout==="grid"?{structureOptions:{gridColumns:3}}:{})};
}
