import type {SoftwareUpdateStatus as Status} from "./desktop-bridge.ts";
import type {UpdatePlatform} from "./desktop-software-update.ts";
import {tr} from "./i18n.ts";

export function currentBuild({testBuild,current}:Status){
  return (testBuild?tr("本机测试版 {version}"):tr("当前版本 {version}")).replace("{version}",current);
}

export function updateScope({testBuild,enabled}:Status){
  if(testBuild)return enabled?tr("只下载版本号更高的 GitHub 正式版，安装前询问。"):
    tr("已关闭。可手动更新到版本号更高的 GitHub 正式版。");
  return enabled?tr("从 GitHub 检查并下载，安装前询问。"):tr("已关闭。仍可手动检查和下载。");
}

export function transferProgress({received,size}:Status){
  const mb=(bytes:number)=>(bytes/1_000_000).toFixed(1);
  const total=size&&size>0?mb(size)+" MB":undefined;
  return {
    total,
    amount:mb(received)+(total?" / "+total:" MB"),
    percent:total&&size?Math.min(100,Math.floor(received*100/size)):undefined,
  };
}

// Deferring a verified version mutes its notice in all workbenches. It does
// not discard the package or remove the installation action from Settings.
export function showReadyNotice(status:Status){
  return status.phase==="ready"&&!!status.version&&status.version!==status.later;
}

export function updateError(code:string|undefined,total?:string,platform:UpdatePlatform="windows"){
  switch(code){
    case "unavailable":return tr("没有可用的更新清单，可前往 GitHub 查看正式版。");
    case "invalid":return tr("更新信息或版本不匹配，已停止安装。");
    case "signature":return tr("安装包未通过签名验证，已停止安装。");
    case "space":return total?tr("磁盘空间不足。请为安装包腾出 {size} 空间。").replace("{size}",total):
      tr("磁盘空间不足，请清理后重试。");
    case "storage":return tr("无法保存安装包，请检查磁盘空间和写入权限。");
    case "busy":return platform==="windows"?tr("请保存所有画板并结束共享，待其他窗口就绪后重试。"):
      tr("请先完成编辑并保存当前画板，结束共享后重试。");
    case "permission":return tr("请在系统设置中允许图个明白安装应用，然后返回这里重试。安装包已保留。");
    case "install":return tr("无法启动更新。请重试或从 GitHub 下载安装包。");
    case "preferences":return tr("更新偏好未能保存到本机，请重试。");
    default:return tr("无法连接 GitHub，请检查网络后重试。");
  }
}

export function updateDisplay(status:Status,warning?:string,platform:UpdatePlatform="windows"){
  const {phase,enabled,current,version,error,testBuild}=status,{total,amount}=transferProgress(status);
  if((warning??error)==="preferences"&&!enabled)
    return {title:tr("自动更新已关闭"),detail:updateError("preferences"),label:tr("重新保存关闭设置"),action:"disable"} as const;
  const name=(title:string)=>title.replace("{version}",version??"");
  const check=tr("重新检查");
  switch(phase){
    case "idle":return {title:tr("尚未检查更新"),detail:enabled?tr("自动更新已开启。"):
      tr("仅本次连接 GitHub，不会开启自动更新。"),label:tr("检查更新"),action:"check"} as const;
    case "checking":return {title:tr("正在检查更新…"),detail:tr("正在连接 GitHub"),label:tr("取消检查"),action:"cancel"} as const;
    case "cancelled":return {title:tr("检查已取消"),detail:tr("稍后可手动检查更新。"),label:check,action:"check"} as const;
    case "available":return {title:name(testBuild?tr("发现正式版 {version}"):tr("发现新版本 {version}")),detail:total?
      tr("安装包 {size}，下载完成后可选择安装时间。").replace("{size}",total):tr("下载完成后可选择安装时间。"),
      label:tr("下载更新"),action:"download"} as const;
    case "downloading":return {title:name(tr("正在下载 {version}")),detail:amount+tr(" · 可收起窗口继续编辑"),
      label:tr("取消下载"),action:"cancel"} as const;
    case "verifying":return {title:tr("正在验证安装包…"),detail:tr("正在核对签名和版本。"),label:tr("取消更新"),action:"cancel"} as const;
    case "ready":return {title:name(tr("{version} 已就绪")),detail:tr("安装包已通过验证。你可以稍后再安装。"),
      label:error==="permission"?tr("重试安装"):tr("查看并安装"),action:"confirm"} as const;
    case "latest":return {title:testBuild?tr("暂无版本号更高的正式版"):tr("已是最新版本"),detail:tr("当前版本 {version}").replace("{version}",current),
      label:tr("再次检查"),action:"check"} as const;
    case "error":return {title:tr("更新未完成"),detail:testBuild&&error==="unavailable"?
      tr("GitHub 暂未提供可用的正式版更新清单，请稍后重试。"):updateError(error,total,platform),label:check,action:"check"} as const;
    case "preparing":return {title:tr("正在准备更新…"),detail:tr("仍在等待保存完成"),label:"",action:undefined} as const;
  }
}
