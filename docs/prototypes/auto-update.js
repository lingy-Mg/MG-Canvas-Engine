// Offline review only. All choices and the two example versions live in this tab.
const $ = selector => document.querySelector(selector);
const panels = [...document.querySelectorAll("main > section")];
const scenarios = [...document.querySelectorAll("[data-scene]")];
let enabled, updated, phase, progress, timer, view, confirmTimer;

const states = {
  idle: ["尚未检查更新", "仅本次连接 GitHub，不会开启自动更新。", "检查更新"],
  cancelled: ["检查已取消", "自动更新仍然开启，稍后可手动检查。", "重新检查"],
  checking: ["正在检查更新…", "正在连接 GitHub", "取消检查"],
  available: ["发现新版本 0.9.3", "安装包 36 MB，下载完成后可选择安装时间。", "下载更新"],
  downloading: ["正在下载 0.9.3", "", "取消下载"],
  verifying: ["正在验证安装包…", "正在核对签名和版本。", "取消更新"],
  ready: ["0.9.3 已就绪", "安装包已通过验证。你可以稍后再安装。", "查看并安装"],
  offline: ["暂时无法连接 GitHub", "请检查网络后重试。当前版本可继续使用。", "重新检查"],
  latest: ["已是最新版本", "刚刚检查过，当前版本为 0.9.3。", "再次检查"],
  installing: ["正在重启并更新…", "两张画板均已保存。", ""],
};

function show(id) {
  view = id;
  for (const panel of panels) panel.hidden = panel.id !== view;
  paint();
  if (id === "workspace") $("#chip").focus({preventScroll:true});
  else $("#" + id).focus({preventScroll:true});
}

function paint() {
  const [title, detail, label] = states[phase];
  const downloading = phase === "downloading";
  const busy = phase === "installing";
  const done = phase === "ready" || phase === "latest";
  $("#current").textContent = "当前版本 " + (updated ? "0.9.3" : "0.9.2");
  $("#state").textContent = title;
  $("#state").classList.toggle("checked",done);
  $("#detail").textContent = detail;
  $("#detail").classList.toggle("error",phase === "offline");
  $("#value").textContent = "";
  $(".track").hidden = !downloading;
  $("#action").textContent = label;
  $("#action").hidden = busy;
  $("#action").className = ["checking","downloading","verifying","latest"].includes(phase) ? "secondary" : "primary";
  $("#toggle").setAttribute("aria-checked",String(enabled));
  $("#autoDetail").textContent = enabled ? "从 GitHub 检查并下载，安装前询问。" : "已关闭。仍可手动检查和下载。";
  for (const id of ["#toggle","#settings","#prefs .close"]) $(id).disabled = busy;
  const summary = phase === "idle" ? "自动更新已关闭" : phase === "latest" ? "已更新至 0.9.3" : title;
  $("#chip span").textContent = phase === "idle" ? summary + " · 更新设置" : summary;
  $("#chip").setAttribute("aria-label",summary + "，打开更新设置");
  $("#chip use").setAttribute("href",done ? "#i-check" : phase === "idle" ? "#i-sliders" : "#i-down");
  const active = view === "intro" ? "first" : view === "confirm" || busy ? "install"
    : view === "workspace" ? "" : downloading || phase === "verifying" ? "download"
    : phase === "offline" ? "error" : "settings";
  for (const button of scenarios) {
    if (button.dataset.scene === active) button.setAttribute("aria-current","step");
    else button.removeAttribute("aria-current");
  }
  if (downloading) paintProgress();
}

function paintProgress() {
  const percent = Math.round(progress) + "%";
  $("#fill").style.transform = "scaleX(" + progress/100 + ")";
  $(".track").setAttribute("aria-valuenow",Math.round(progress));
  $("#value").textContent = percent;
  $("#detail").textContent = (36 * progress/100).toFixed(1) + " / 36 MB · 可收起窗口继续编辑";
  $("#chip span").textContent = "正在下载 0.9.3 · " + percent;
}

function change(next) {
  clearTimeout(timer);
  phase = next;
  paint();
  $("#announce").textContent = states[phase][0];
}

function download(start = 0) {
  progress = start;
  change("downloading");
  timer = setInterval(() => {
    progress = Math.min(100,progress+1);
    paintProgress();
    if (progress === 100) {
      change("verifying");
      timer = setTimeout(() => change("ready"),900);
    }
  },120);
}

function check() {
  change("checking");
  timer = setTimeout(() => {
    if (updated) change("latest");
    else if (enabled) download();
    else change("available");
  },1000);
}

function confirmInstall(save = false) {
  clearTimeout(confirmTimer);
  $("#installTitle").textContent = save ? "保存画板后继续？" : "现在重启并更新？";
  $("#safety").textContent = save ? "「周末骑行」和「路线备选」有未保存的更改。取消后会返回画板，保留这次下载。"
    : "即将安装 0.9.3。还有 2 张画板打开，保存后将重启图个明白。";
  $("#later").textContent = save ? "取消更新" : "稍后再说";
  $("#confirm .close").setAttribute("aria-label",save ? "取消更新" : "稍后安装");
  $("#install").textContent = save ? "保存并继续" : "重启并更新";
  // A double click on restart must not also confirm a save.
  $("#install").disabled = save;
  if (save) confirmTimer = setTimeout(() => { $("#install").disabled = false; },500);
  $("#install").onclick = () => {
    if (!save) return confirmInstall(true);
    change("installing");
    show("prefs");
    timer = setTimeout(() => {
      updated = true;
      change("latest");
      show("workspace");
    },1300);
  };
  show("confirm");
}

function dismiss() {
  if (phase === "installing" || view === "workspace") return;
  show("workspace");
}

for (const button of document.querySelectorAll(".close, #decline, #later")) button.onclick = dismiss;
document.addEventListener("keydown",event => {
  if (event.key === "Escape" && !event.isComposing && !event.repeat) dismiss();
});
$("#accept").onclick = () => {
  enabled = true;
  check();
  show("workspace");
};
$("#settings").onclick = $("#chip").onclick = () => show("prefs");
$("#toggle").onclick = () => {
  enabled = !enabled;
  if (!enabled) change(updated ? "latest" : "idle");
  else if (phase === "available") download();
  else if (phase === "idle" || phase === "offline") check();
  else paint();
};
$("#action").onclick = () => {
  switch (phase) {
    case "idle": case "latest": case "offline": case "cancelled": check(); break;
    case "checking": change(updated ? "latest" : enabled ? "cancelled" : "idle"); break;
    case "downloading": case "verifying": change("available"); break;
    case "available": download(); break;
    case "ready": confirmInstall(); break;
  }
};

const theme = document.documentElement.classList;
theme.toggle("dark",matchMedia("(prefers-color-scheme: dark)").matches);
$("#theme").onclick = () => theme.toggle("dark");

// Both settings shortcuts preserve the current session. Other scenarios start anew.
function preview(scene) {
  clearTimeout(timer);
  updated = false;
  enabled = ["download","install","error"].includes(scene);
  phase = "idle";
  if (scene === "install") {
    phase = "ready";
    confirmInstall();
  } else {
    if (scene === "error") phase = "offline";
    show(scene === "first" ? "intro" : "prefs");
    if (scene === "download") download(32);
  }
}
for (const button of scenarios) button.onclick = () => {
  if (button.dataset.scene === "settings") show("prefs");
  else preview(button.dataset.scene);
};
const initial = location.hash.slice(1);
preview(scenarios.some(b => b.dataset.scene === initial) ? initial : "first");
