import type {BoardDocument} from "../core/document.ts";
import type {CopySlot,ProtectedSlot} from "../platform/local-board-copies.ts";
import {chromeText} from "./chrome-text.ts";
import {tr} from "./i18n.ts";

type Version=BoardDocument["schemaVersion"];

// Without IndexedDB, neither the current format nor its original lineage may
// exceed the storage fallback's capabilities. Ink predates lineage tracking.
export function unavailableCopy(version:Version,imported?:Version){
  const newest=Math.max(version,imported??0);
  switch(newest){
    case 16:return tr("浏览器不能保存引用副本，请导出项目");
    case 15:return tr("浏览器不能保存脑图概要副本，请导出项目");
    case 14:return tr("浏览器不能保存计时器副本，请导出项目");
    case 13:return tr("浏览器不能保存任务画板副本，请导出项目");
    case 8:return chromeText.noGroups;
    case 7:return chromeText.noFrames;
    case 6:return chromeText.noTables;
    case 5:return chromeText.noFlowGroups;
    case 4:return chromeText.noCurves;
    case 3:return chromeText.noPaths;
    default:
      if(newest>=9)return chromeText.noInteractions;
      if(version===2)return chromeText.noInk;
  }
}

// Keep the original slot intact on migration. The legacy bucket also
// supplies the generic message when a format has no dedicated caption.
export function migrationNotice(active:CopySlot|undefined,target:CopySlot|undefined,vacant:(slot:ProtectedSlot)=>boolean){
  if(!active||active===target)return;
  switch(target){
    case "summaries":return vacant(target)?tr("首次保存会另建脑图概要副本，保留原件"):tr("脑图概要副本已有数据或无法核对，请重开或导出");
    case "timer":return vacant(target)?tr("首次保存会另建计时器副本，保留原件"):tr("计时器副本已有数据或无法核对，请重开或导出");
    case "gantt":return vacant(target)?tr("首次保存会另建任务画板副本，保留原件"):tr("任务画板副本已有数据或无法核对，请重开或导出");
    case "calendar":case "holidays":return vacant(target)?chromeText.calendarNew:chromeText.calendarExists;
    case "interactions":case "scripted":return vacant(target)?chromeText.interactionsNew:chromeText.interactionsExist;
    case "objects":return vacant(target)?chromeText.groupsNew:chromeText.groupsExist;
    case "section":return vacant(target)?chromeText.framesNew:chromeText.framesExist;
    case "table":return vacant(target)?chromeText.tablesNew:chromeText.tablesExist;
    case "group":return vacant(target)?chromeText.flowGroupsNew:chromeText.flowGroupsExist;
    case "curve":return vacant(target)?chromeText.curvesNew:chromeText.curvesExist;
    case "path":return vacant(target)?chromeText.pathsNew:chromeText.pathsExist;
    default:return legacyNotice(target==="ink",vacant);
  }
}

function legacyNotice(ink:boolean,vacant:(slot:ProtectedSlot)=>boolean){
  if(ink)return vacant("ink")?chromeText.inkNew:chromeText.inkExists;
  return vacant("protected")?chromeText.legacyNew:chromeText.legacy;
}
