"""Exercise the staged native workbenches in headless Chrome. All updater IPC stays in memory."""
import importlib
import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import canvas_status, toolbar_action

checks = importlib.import_module("check-react-browser")
android = importlib.import_module("check-android-browser")
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist/qa/auto-update"

# Simulated release metadata, separate from the real, bundled release history.
NOTES = {
    "version": "0.9.3",
    "title": "画板查找更方便，更新前后都能查看改动",
    "changes": [
        "【新增】下载前看改动，安装后可在设置里回顾。",
        "【优化】按 Ctrl+F 查找便签、图形和脑图文字。",
        "【修复】桌面图标重排后，固定小窗无法点击。",
        "【新增】在「公告」里按版本号或关键词搜索更新记录。",
        "【优化】成批拖动图片和笔迹更流畅，停下后恢复清晰显示。",
        "【修复】仅保留桌面小窗时，双击快捷方式无法新建画板。",
        "【安全】安装前复核签名和版本，异常时停止安装。",
    ],
}

# The macOS host tracks autosaved temporary notes without closing a real window.
MAC_HOST = """{
  Object.defineProperty(navigator, 'platform', {value:'MacIntel'});
  Object.defineProperty(navigator, 'userAgentData', {value:{platform:'macOS'}});
  window.isTauri = true;
  window.checkpoints = 0;
  window.__TAURI_INTERNALS__ = {
    metadata:{currentWindow:{label:'project-mac-update'}},
    async invoke(cmd){
      if(cmd==="desktop_next")return new Promise(()=>{});
      if(cmd==="desktop_project_settings")return {openMode:'reuseWindow',startup:'blank',prewarm:false,
        startAtLogin:false,thumbnails:false,fileDisplayInstalled:true,watchExternalChanges:true,blankStart:false};
      if(cmd==="desktop_placement")return {bounds:{x:20,y:30,width:1000,height:750,maximized:false}};
      if(cmd==="desktop_open_project")return null;
      if(cmd==="desktop_project_update")return {kind:"current"};
      if(cmd==="desktop_checkpoint"){window.checkpoints++;return {warning:null,checkpoint:"mac-note"};}
      if(cmd==="desktop_drafts")return [];
      if(cmd==="plugin:app|version")return "0.9.2";
      if(cmd==="desktop_close_project")window.closedForUpdate=true;
      throw Error(cmd);
    }
  };
}"""

# Simulate a full device without modifying the recovery journal or any real board.
ANDROID_HOST = android.IPC + """{
  const transaction=IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction=function(stores,mode,...args){
    if(this.name==="mg-canvas-android-boards" && mode==="readwrite" && window.failAppSave)
      throw new DOMException("Full","QuotaExceededError");
    return transaction.call(this,stores,mode,...args);
  };
  window.savedBoards=()=>new Promise((resolve,reject)=>{
    const db=indexedDB.open("mg-canvas-android-boards");
    db.onsuccess=()=>{
      const query=db.result.transaction("projects").objectStore("projects").getAll();
      query.onsuccess=()=>{resolve(query.result);db.result.close();};
      query.onerror=()=>reject(query.error);
    };
    db.onerror=()=>reject(db.error);
  });
}"""

UPDATE_HOST = """{
  const mode = location.search.slice(1);
  const local = mode === "mac" || mode === "android";
  const testBuild = mode.startsWith("test-build");
  const calls = window.updateCalls = [];
  const state = window.updateState = {
    supported: mode !== "unsupported", testBuild, prompt: testBuild || local || ["manual","accept"].includes(mode),
    updated: mode === "recap", enabled: false,
    phase: "idle", current: "0.9.2", received: 0, windows: 1, revision: 1
  };
  const set = patch => ({...Object.assign(state, patch, {revision:state.revision+1})});
  window.publishUpdate = patch => {
    set(patch);
    window.dispatchEvent(new Event("mgcanvas-software-update"));
  };
  function connect() {
    const bridge = window.__TAURI_INTERNALS__, original = bridge.invoke;
    bridge.invoke = (command,args,options) => {
      if(command !== 'desktop_software_update')return original(command,args,options);
      const {action,confirmation} = args;
      calls.push(action);
      if(Object.keys(args).some(key=>!['action','confirmation'].includes(key)))throw Error("Unexpected update parameters");
      if(action === "status" || action === "tick")return Promise.resolve({...state});
      if(action === "notes")return Promise.resolve({...state,notes:window.releaseNotes});
      if(action === "review" && local)return Promise.resolve({...state});
      if(action === "review" && mode==="race" && !window.finishReview)
        return new Promise(resolve=>{window.finishReview=()=>resolve({...state,dirty:1});});
      if(action === "review")return desktopTest(['update-review',{}]).then(reply=>{
        if(!reply.ok)throw Error("Update review failed");
        return {...state,dirty:Number(reply.dirty)};
      });
      if(action === "prompt"){
        const {prompt,updated} = state;
        window.updateClaim = prompt ? "intro" : updated ? "updated" : undefined;
        return Promise.resolve({...set({prompt:false,updated:false}),prompt,updated});
      }
      if(action === "shown"){
        if(window.updateClaim==="intro")
          window.offerMounted=!!document.querySelector('#software-update[open][data-panel=intro]');
        else if(window.updateClaim==="updated")
          window.successMounted=!!document.querySelector('#update-notice button, #software-update[open][data-panel=recap]');
        else throw Error("Unclaimed update acknowledgement");
        window.updateClaim=undefined;
        return Promise.resolve({...state});
      }
      const change = {
        enable: {enabled:true,phase:"checking"},
        disable: {enabled:false,phase:"idle",error:undefined},
        check: {phase:"checking",error:undefined},
        cancel: {phase:state.phase === "checking" ? "cancelled" : "available",received:0},
        download: {phase:"downloading",received:14400000},
        later: {later:state.version},
        install: {phase:"preparing",later:undefined,error:undefined},
      }[action];
      if(!change)throw Error("Unexpected software update action "+action);
      if(action === "install" || action === "later"){
        if(confirmation.version!==state.version || confirmation.windows!==state.windows)
          throw Error("Update confirmation does not match the reviewed version and window count");
        if(action === "install"){
          window.installReady = confirmation.save && !document.querySelector("dialog[open]");
          if(local){
            window.lockedAtInstall=document.querySelector("#workspace").inert;
            if(mode==="android")window.backBlocked=window.__MGCANVAS_ANDROID_BACK__();
            const permission=mode==="android" && !window.canInstall;
            setTimeout(()=>{
              window.lockedThroughHandoff=document.querySelector("#workspace").inert;
              window.publishUpdate({phase:"ready",later:permission?undefined:state.version,
                error:permission?"permission":undefined});
            },120);
          }
        }
      }
      return Promise.resolve(set(change));
    };
  }
  if(window.__TAURI_INTERNALS__)connect();
  else document.addEventListener("readystatechange",connect,{once:true});
}"""


def snapshot(page, name):
    page.mouse.move(4, 4)
    page.screenshot(path=OUT / f"workbench-{name}.png", animations="disabled")


def notes_snapshot(page, name):
    panel = page.locator("#software-update")
    expect(panel).to_be_visible()
    assert panel.evaluate("node=>node.scrollWidth<=node.clientWidth"), name
    page.mouse.move(4, 4)
    page.screenshot(path=OUT / f"notes-{name}.png", animations="disabled")
    panel.screenshot(path=OUT / f"notes-{name}-card.png", animations="disabled")


def open_notice(page, name, label):
    button = page.locator("#update-notice button")
    expect(button).to_contain_text(label)
    page.mouse.move(4, 4)
    clip = {"x": 0, "y": 0, "width": page.viewport_size["width"], "height": 158}
    page.screenshot(path=OUT / f"notes-notice-{name}.png", clip=clip, animations="disabled")
    button.click()


def scroll_notes(page):
    """Scroll just the release text using the keyboard, without moving dialog actions."""
    scroller = page.locator("#software-update .notes-scroll")
    assert scroller.evaluate("el=>el.scrollHeight>el.clientHeight")
    expect(page.locator(".notes-scroll[data-more-below]")).to_be_visible()
    scroller.press("End")
    page.wait_for_function("""()=>{
        const el=document.querySelector('#software-update .notes-scroll');
        return el.scrollTop+el.clientHeight>=el.scrollHeight-1;
    }""")
    expect(page.locator(".notes-scroll[data-more-above]:not([data-more-below])")).to_be_visible()
    return scroller


def open_settings(page):
    if page.locator("#phone-menu-open").is_visible():
        page.locator("#phone-menu-open").tap()
        page.locator("#phone-menu-settings").tap()
    else:
        toolbar_action(page).click()


def settings(page, pro=False):
    open_settings(page)
    if pro and not page.locator("#workspace[data-android]").count():
        page.locator('#desktop-settings [data-settings-page="project"]').click()
    entry = page.locator('[data-setting="softwareUpdate"] button:visible')
    expect(entry).to_have_count(1)
    entry.click()
    expect(page.locator("#software-update")).to_have_attribute("data-panel", "settings")
    expect(page.locator("#desktop-settings")).to_be_hidden()
    expect(page.locator("#quick-settings")).to_be_hidden()


def restart(page):
    def job(action, token, save=False):
        return page.evaluate("args=>desktopTest(args)", [action, {"token": token, "save": save}])

    # Exercise the real editor's save barrier. Cancel it instead of closing this process.
    assert page.evaluate("installReady")
    assert not job("update-prepare", "0")["ok"]
    assert not job("update-confirm", "1")["ok"]
    assert job("update-prepare", "1", save=True)["ok"]
    expect(page.locator("#workspace")).to_have_js_property("inert", True)
    assert page.evaluate("desktopTestFiles.checkpoints.length > 0")
    assert job("update-confirm", "1")["ok"]
    assert not job("update-confirm", "2")["ok"]
    abort = "token=>window.dispatchEvent(new CustomEvent('mgcanvas-update-abort',{detail:token}))"
    page.evaluate(abort, "2")
    expect(page.locator("#workspace")).to_have_js_property("inert", True)
    page.evaluate(abort, "1")
    expect(page.locator("#workspace")).to_have_js_property("inert", False)
    assert not job("update-confirm", "1")["ok"]
    assert page.evaluate("desktopTestFiles.closeRequests === 0")
    page.evaluate("publishUpdate({phase:'ready',error:'busy'})")
    expect(page.locator("#update-notice button")).to_contain_text("结束共享")


def manual(page):
    panel = page.locator("#software-update")
    action = panel.locator(".update-status button").first
    toggle = panel.get_by_role("switch")
    expect(page.locator("#update-title")).to_be_focused()
    page.keyboard.press("Enter")
    expect(panel).to_have_attribute("data-panel", "intro")
    snapshot(page, "first")
    page.keyboard.press("Escape")
    expect(panel).to_be_hidden()
    assert page.evaluate("offerMounted")
    assert page.evaluate("updateCalls.filter(a=>a!=='status')") == ["prompt", "shown", "disable"]
    settings(page)
    expect(toggle).not_to_be_checked()
    action.click()
    expect(action).to_have_text("取消检查")
    action.click()
    expect(action).to_have_text("重新检查")
    action.click()
    page.evaluate("publishUpdate({phase:'available',version:'0.9.3',size:36000000})")
    expect(action).to_have_text("下载更新")
    expect(panel.locator(".update-notes-fallback")).to_contain_text("暂无可显示的更新日志")
    assert not page.evaluate("updateCalls.includes('notes')")
    notes_snapshot(page, "fallback")
    assert page.evaluate("!updateCalls.includes('download')")
    action.click()
    expect(panel.get_by_role("progressbar")).to_have_attribute("aria-valuenow", "40")
    expect(panel).to_contain_text("14.4 / 36.0 MB")
    expect(toggle).not_to_be_checked()
    snapshot(page, "download")
    action.click()
    expect(action).to_have_text("下载更新")
    action.click()
    panel.locator(".icon-button").click()
    expect(page.locator("#update-notice button")).to_contain_text("40%")
    # The transfer must not hold focus or prevent drawing on the underlying board.
    page.locator("#tool-shapes").click()
    page.mouse.click(315, 400)
    page.keyboard.insert_text("继续编辑")
    page.keyboard.press("Enter")
    page.mouse.click(720, 460)
    before = canvas_status(page)
    assert before["ok"] and before["board"]["objectCount"] == 1, before
    assert page.evaluate("desktopTest(['update-review',{}])") == {"ok": True, "dirty": True}
    page.locator("#update-notice button").click()
    page.evaluate("publishUpdate({phase:'verifying',received:36000000})")
    expect(action).to_have_text("取消更新")
    page.evaluate("publishUpdate({phase:'ready',windows:2})")
    expect(action).to_have_text("查看并安装")
    action.click()
    expect(panel).to_contain_text("2 张画板")
    expect(page.locator("#update-title")).to_be_focused()
    expect(panel.locator(".primary")).to_be_enabled()
    snapshot(page, "confirm")
    page.keyboard.press("Escape")
    expect(page.locator("#update-notice")).to_be_hidden()
    assert page.evaluate("updateState.later === '0.9.3' && !updateCalls.includes('install')")
    toolbar_action(page).click()
    page.locator("#switch-workspace-mode").click()
    expect(page.locator("#workspace")).to_have_attribute("data-mode", "pro")
    settings(page, pro=True)
    expect(toggle).not_to_be_checked()
    assert not page.evaluate("desktopTestFiles.closeRequests")
    assert not page.evaluate("updateCalls.includes('enable')")
    page.evaluate("updateState.windows = 1")
    action.click()
    expect(panel).to_contain_text("1 张画板")
    panel.get_by_role("button", name="重启并更新", exact=True).click()
    expect(panel).to_have_attribute("data-panel", "save")
    expect(page.locator("#update-title")).to_be_focused()
    expect(panel.locator(".primary")).to_be_enabled()
    snapshot(page, "save")
    panel.get_by_text("取消更新", exact=True).click()
    expect(panel).to_be_hidden()
    assert page.evaluate("!updateCalls.includes('install')")
    settings(page, pro=True)
    action.click()
    panel.get_by_role("button", name="重启并更新", exact=True).click()
    panel.get_by_role("button", name="保存并继续", exact=True).click()
    expect(panel).to_be_hidden()
    restart(page)
    after = canvas_status(page)
    assert after["revision"] == before["revision"] and after["board"]["objectCount"] == 1, after
    assert page.evaluate("updateCalls.filter(a=>a==='install').length") == 1


def release_notes(page, dark):
    settings(page)
    panel = page.locator("#software-update")
    notes = panel.locator(".update-notes")
    expand = panel.locator(".notes-toggle")
    panel.get_by_role("button", name="检查更新", exact=True).click()
    if not dark:
        expect(panel.locator(".update-status button").first).to_have_text("取消检查")
        page.keyboard.press("Escape")
        expect(panel).to_be_hidden()
    page.evaluate("""notes=>{
        window.releaseNotes=notes;
        publishUpdate({phase:'available',version:notes.version,size:36000000,notesId:'abc'});
    }""", NOTES)
    if not dark:
        expect(page.locator("#update-notice button")).to_contain_text("发现新版本 0.9.3")
        assert not page.evaluate("updateCalls.includes('notes')")
        open_notice(page, "available", "查看更新")
    expect(notes).to_contain_text(NOTES["title"])
    expect(expand).to_have_attribute("aria-expanded", "false")
    expect(notes.locator(".note-kind")).to_have_text(["新增", "优化", "修复", "安全"])
    expect(notes.locator("li")).to_have_count(4)
    expect(notes.locator(".notes-scroll[data-more-below]")).to_have_count(0)
    if not dark:
        notes_snapshot(page, "available")
    expand.click()
    expect(expand).to_have_attribute("aria-expanded", "true")
    expect(notes.locator("li")).to_have_count(len(NOTES["changes"]))
    for change in NOTES["changes"]:
        expect(notes).to_contain_text(change.split("】", 1)[1])
    expand.click()
    expect(expand).to_have_attribute("aria-expanded", "false")
    assert page.evaluate("updateCalls.filter(a=>a!=='status')") == ["check", "notes"]
    panel.get_by_role("button", name="下载更新", exact=True).click()
    expect(notes).to_contain_text(NOTES["title"])
    expand.click()
    page.evaluate("publishUpdate({received:26280000})")
    expect(panel.get_by_role("progressbar")).to_have_attribute("aria-valuenow", "73")
    expect(expand).to_have_attribute("aria-expanded", "true")
    expect(notes.locator("li")).to_have_count(len(NOTES["changes"]))
    if not dark:
        notes_snapshot(page, "download")
    else:
        original = page.viewport_size
        page.set_viewport_size({"width": 400, "height": 420})
        scroll = scroll_notes(page)
        position = scroll.evaluate("el=>el.scrollTop")
        page.evaluate("publishUpdate({received:32400000})")
        expect(panel.get_by_role("progressbar")).to_have_attribute("aria-valuenow", "90")
        assert scroll.evaluate("el=>el.scrollTop") == position
        page.set_viewport_size(original)
    expand.click()
    page.evaluate("publishUpdate({phase:'ready',received:36000000})")
    expect(notes).to_contain_text(NOTES["title"])
    review = panel.get_by_role("button", name="查看并安装", exact=True)
    expect(review).to_be_enabled()
    assert page.evaluate("updateCalls.filter(a=>a==='notes').length") == 1
    if dark:
        notes_snapshot(page, "ready-dark")
        panel.locator(".icon-button").click()
        open_notice(page, "ready", "查看更新")
        expect(panel).to_have_attribute("data-panel", "settings")
        expect(notes).to_contain_text(NOTES["title"])
        page.set_viewport_size({"width": 400, "height": 420})
        notes_snapshot(page, "narrow-dark")
        expand.click()
        expect(expand).to_have_attribute("aria-expanded", "true")
        expect(notes.locator("li")).to_have_count(len(NOTES["changes"]))
        scroll_notes(page)
        expect(review).to_be_in_viewport(ratio=1)
    review.click()
    expect(panel).to_have_attribute("data-panel", "confirm")
    page.keyboard.press("Escape")
    assert page.evaluate("updateCalls.filter(a=>a!=='status'&&a!=='notes')") == ["check", "download", "review", "later"]


def recap(page):
    bundled = json.loads((ROOT / "app/announcements.json").read_bytes())
    installed = next(item for item in bundled["history"] if item["version"] == "0.9.2")
    panel = page.locator('#software-update[data-panel="recap"]')
    notice = page.locator("#update-notice button")
    expect(notice).to_contain_text(installed["version"])
    open_notice(page, "updated", "回顾新功能")
    notes = panel.locator(".update-notes")
    expect(notes).to_contain_text(installed["title"])
    for change in installed["changes"]:
        expect(notes).to_contain_text(change)
    visible = panel.inner_text()
    assert not any(change in visible for change in bundled["pending"])
    assert NOTES["title"] not in visible
    notes_snapshot(page, "recap")
    panel.locator(".recap-done").click()
    expect(panel).to_be_hidden()
    expect(notice).to_be_hidden()
    settings(page)
    page.locator("#software-update .update-recap").click()
    expect(notes).to_contain_text(installed["title"])
    page.set_viewport_size({"width": 400, "height": 420})
    notes_snapshot(page, "recap-narrow")
    scroll_notes(page)
    expect(panel.locator(".recap-done")).to_be_in_viewport(ratio=1)
    panel.locator(".recap-done").click()
    expect(panel).to_be_hidden()
    assert page.evaluate("successMounted && !updateClaim")
    assert page.evaluate("updateCalls.filter(a=>a!=='status')") == ["prompt", "shown"]


def local_handoff(page, platform):
    mobile = platform == "android"
    panel = page.locator("#software-update")
    workspace = page.locator("#workspace")
    action = panel.locator(".update-status button").first
    proceed = panel.get_by_role("button", name="继续安装" if mobile else "打开 DMG", exact=True)
    save = panel.get_by_role("button", name="保存并继续", exact=True)
    expect(workspace).to_have_attribute("data-android" if mobile else "data-mac", "true")
    expect(panel).to_have_attribute("data-panel", "intro")
    notes_snapshot(page, platform + "-first")
    if mobile:
        assert page.evaluate("window.__MGCANVAS_ANDROID_BACK__()")
    else:
        page.keyboard.press("Escape")
    expect(panel).to_be_hidden()
    assert page.evaluate("offerMounted && !updateState.enabled")
    assert page.evaluate("updateCalls.filter(a=>a!=='status')") == ["prompt", "shown", "disable"]

    # Edit the isolated, in-memory board. Neither host may quit or replace it.
    page.wait_for_function("()=>!!window.mgCanvasTools")
    android.add_input_node(page, "SavedBeforeInstall")
    before = canvas_status(page)
    assert before["board"]["objectCount"] == 1
    settings(page)
    expect(panel.get_by_role("switch")).not_to_be_checked()
    action.click()
    expect(action).to_have_text("取消检查")
    changes = NOTES["changes"].copy()
    changes[1] = "【优化】按画板名称或关键词查找内容。"
    changes[2] = "【修复】切换画板后，选中框仍停在原来的位置。"
    changes[5] = "【修复】Android 旋转屏幕后菜单位置偏移。" if mobile else "【修复】macOS 切换窗口后工具栏位置偏移。"
    page.evaluate("""notes=>{
        window.releaseNotes=notes;
        publishUpdate({phase:'available',version:notes.version,size:36000000,notesId:'abc'});
    }""", {**NOTES, "changes": changes})
    expect(panel.locator(".update-notes")).to_contain_text(NOTES["title"])
    action.click()
    expect(panel.get_by_role("progressbar")).to_have_attribute("aria-valuenow", "40")
    panel.locator(".notes-toggle").click()
    page.evaluate("publishUpdate({received:21600000})")
    expect(panel.locator(".notes-toggle")).to_have_attribute("aria-expanded", "true")
    expect(panel.get_by_role("progressbar")).to_have_attribute("aria-valuenow", "60")
    expect(action).to_be_in_viewport(ratio=1)
    notes_snapshot(page, platform + "-download")
    panel.locator(".notes-toggle").click()
    page.evaluate("publishUpdate({phase:'ready',received:36000000})")
    expect(action).to_have_text("查看并安装")
    notes_snapshot(page, platform + "-ready")
    action.click()
    expect(panel).to_contain_text("APK" if mobile else "应用程序")
    expect(panel).not_to_contain_text("重启")
    expect(proceed).to_be_enabled()
    notes_snapshot(page, platform + "-confirm")
    if mobile:
        assert page.evaluate("window.__MGCANVAS_ANDROID_BACK__()")
    else:
        page.keyboard.press("Escape")
    expect(panel).to_be_hidden()
    assert page.evaluate("updateState.later==='0.9.3' && !updateCalls.includes('install')")

    open_settings(page)
    page.locator("#switch-workspace-mode").click()
    expect(workspace).to_have_attribute("data-mode", "pro")
    settings(page, pro=True)
    action.click()
    proceed.click()
    expect(panel).to_have_attribute("data-panel", "save")
    expect(save).to_be_enabled()
    notes_snapshot(page, platform + "-save")
    if mobile:
        expect(panel).to_contain_text("保存到应用内")
        page.evaluate("window.failAppSave=true")
        save.click()
        expect(panel.locator('[role=alert]')).to_contain_text("保存当前画板")
        expect(workspace).to_have_js_property("inert", False)
        assert not page.evaluate("updateCalls.includes('install')")
        page.evaluate("window.failAppSave=false")
        action.click()
        proceed.click()
    save.click()
    page.wait_for_function("()=>updateCalls.includes('install')")
    assert page.evaluate("installReady && lockedAtInstall && !window.closedForUpdate")
    expect(workspace).to_have_js_property("inert", False)
    assert page.evaluate("lockedThroughHandoff")
    if mobile:
        assert page.evaluate("backBlocked")
        expect(panel.locator('[role=alert]')).to_contain_text("系统设置")
        expect(action).to_have_text("重试安装")
        expect(page.locator("#status")).not_to_contain_text("保存失败")
        assert page.evaluate("async()=> (await savedBoards()).some(row=>row.doc.order.includes('SavedBeforeInstall'))")
        notes_snapshot(page, "android-permission")
        original = page.viewport_size
        for width, height in ((280, 568), (740, 360)):
            page.set_viewport_size({"width": width, "height": height})
            expect(action).to_be_in_viewport(ratio=1)
            notes_snapshot(page, f"android-{width}")
        page.set_viewport_size(original)
        page.evaluate("window.canInstall=true;window.dispatchEvent(new Event('focus'))")
        assert page.evaluate("updateCalls.filter(a=>a==='install').length") == 1
        action.click()
        proceed.click()
        page.wait_for_function("()=>updateCalls.filter(a=>a==='install').length===2")
        assert page.evaluate("lockedAtInstall && !installReady")
    else:
        assert page.evaluate("checkpoints>0")
    expect(workspace).to_have_js_property("inert", False)
    expect(panel).to_be_hidden()
    assert page.evaluate("!updateState.enabled && !updateState.error && updateState.later==='0.9.3'")
    after = canvas_status(page)
    assert after["revision"] == before["revision"] and after["board"]["objectCount"] == 1
    # Returning from a cancelled installer keeps a retry entry and a working board.
    settings(page, pro=True)
    expect(action).to_have_text("查看并安装")
    assert page.evaluate("updateCalls.filter(a=>a==='check').length===1 && !updateCalls.includes('tick')")
    page.goto(page.url.split("?", 1)[0] + "?recap")
    open_notice(page, platform + "-updated", "回顾新功能")
    expect(panel).to_have_attribute("data-panel", "recap")
    expect(panel.locator(".update-notes")).to_be_visible()
    notes_snapshot(page, platform + "-recap")
    panel.locator(".recap-done").click()
    assert page.evaluate("successMounted && !updateClaim")
    assert page.evaluate("updateCalls.filter(a=>a!=='status')") == ["prompt", "shown"]
    if mobile:
        assert canvas_status(page)["board"]["objectCount"] == 1


def delayed_review(page):
    panel = page.locator("#software-update")
    action = panel.locator(".update-status button").first
    page.evaluate("publishUpdate({phase:'ready',version:'0.9.3',error:'install'})")
    page.locator("#update-notice button").click()
    action.click()
    expect(action).to_have_attribute("aria-busy", "true")
    expect(action).to_be_disabled()
    action.evaluate("button=>button.click()")
    assert page.evaluate("updateCalls.filter(a=>a==='review').length") == 1
    page.keyboard.press("Escape")
    settings(page)
    page.evaluate("finishReview()")
    expect(panel).to_have_attribute("data-panel", "settings")
    action.click()
    expect(panel).to_have_attribute("data-panel", "confirm")
    page.keyboard.press("Escape")
    page.wait_for_function("()=>updateState.later==='0.9.3'")
    expect(page.locator("#update-notice")).to_be_hidden()
    assert not page.evaluate("updateCalls.includes('install')")


def test_build(page, english):
    panel = page.locator("#software-update")
    label = "Local test build" if english else "本机测试版"
    channel = "newer stable releases from GitHub" if english else "版本号更高的 GitHub 正式版"
    suffix = "-en" if english else ""
    expect(panel).to_have_attribute("data-panel", "intro")
    expect(panel).to_contain_text(channel)
    expect(panel.locator(".update-actions button")).to_have_count(2)
    expect(panel.locator(".primary")).to_be_in_viewport(ratio=1)
    notes_snapshot(page, "test-first" + suffix)
    page.keyboard.press("Escape")
    settings(page)
    expect(panel.locator(".update-version")).to_contain_text(label + " 0.9.2")
    expect(panel.locator("#update-scope")).to_contain_text(channel)
    expect(panel.get_by_role("switch")).not_to_be_checked()
    expect(panel.locator("select")).to_have_count(0)
    assert page.evaluate("updateCalls.filter(a=>a!=='status')") == ["prompt", "shown", "disable"]
    notes_snapshot(page, "test-settings" + suffix)
    action = panel.locator(".update-status button").first
    action.click()
    page.evaluate("publishUpdate({phase:'latest'})")
    expect(panel).to_contain_text("No newer stable release" if english else "暂无版本号更高的正式版")
    action.click()
    page.evaluate("publishUpdate({phase:'error',error:'unavailable'})")
    expect(panel).to_contain_text("Stable release information" if english else "正式版更新清单")
    expect(panel.locator(".update-status .flat")).to_be_visible()
    notes_snapshot(page, "test-unavailable" + suffix)
    panel.get_by_role("switch").click()
    expect(panel.get_by_role("switch")).to_be_checked()
    expect(panel.locator("#update-scope")).to_contain_text(channel)
    page.evaluate("publishUpdate({phase:'ready',error:undefined,version:'0.9.3'})")
    expect(action).to_have_text("Review and install" if english else "查看并安装")
    expect(action).to_be_in_viewport(ratio=1)
    assert not page.evaluate("updateCalls.includes('install')")


def verify(browser, url, route, scenario):
    compact = scenario in ("accept", "test-build-en")
    dark = scenario in ("notes-dark", "android", "test-build-en")
    viewport = {"width": 400, "height": 420} if compact else {"width": 1220, "height": 780}
    options = {}
    if scenario == "android":
        viewport = {"width": 360, "height": 740}
        options = {"has_touch": True, "is_mobile": True, "user_agent": android.USER_AGENT}
    elif scenario == "mac":
        options = {"user_agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15"}
    with browser.new_context(locale="en-US" if compact else "zh-CN", viewport=viewport,
                             color_scheme="dark" if dark else "light",
                             reduced_motion="reduce" if compact else "no-preference", **options) as context:
        errors = []
        context.route("**/*", route)
        if scenario in ("mac", "android"):
            context.add_init_script((ANDROID_HOST if scenario == "android" else MAC_HOST) + "\n" + UPDATE_HOST)
        else:
            checks.install_windows_bridge(context)
            context.add_init_script(UPDATE_HOST)
        page = context.new_page()
        page.set_default_timeout(6000)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url + "?" + scenario)
        page.wait_for_function("()=>updateCalls.includes('status')")
        if scenario == "race":
            delayed_review(page)
        elif scenario.startswith("test-build"):
            test_build(page, compact)
        elif scenario in ("mac", "android"):
            local_handoff(page, scenario)
        elif scenario in ("notes", "notes-dark"):
            expect(page.locator("html")).to_have_attribute("data-workspace-theme", "dark" if dark else "light")
            release_notes(page, dark)
        elif scenario == "recap":
            recap(page)
        elif compact:
            panel = page.locator("#software-update")
            enable = panel.get_by_role("button", name="Turn on updates", exact=True)
            expect(enable).to_be_in_viewport(ratio=1)
            assert panel.evaluate("node=>node.scrollHeight===node.clientHeight")
            snapshot(page, "narrow")
            enable.click()
            expect(panel).to_be_hidden()
            assert page.evaluate("updateState.enabled && updateState.phase==='checking'")
            page.evaluate("publishUpdate({phase:'error',error:'network'})")
            expect(page.locator("#update-notice")).to_be_hidden()
            settings(page)
            expect(panel.get_by_role("switch")).to_be_checked()
            expect(panel).to_contain_text("Can’t reach GitHub")
            panel.get_by_role("switch").click()
            expect(panel.get_by_role("switch")).not_to_be_checked()
        elif scenario == "unsupported":
            toolbar_action(page).click()
            expect(page.locator("#quick-settings")).to_be_visible()
            expect(page.locator("[data-setting=softwareUpdate]")).to_have_count(0)
            assert page.evaluate("updateCalls") == ["status"]
        else:
            manual(page)
        assert not errors, errors


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    route, address = checks.desktop_route()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        try:
            for case in ("race", "test-build", "test-build-en", "android", "mac", "notes", "notes-dark", "recap",
                         "manual", "accept", "unsupported"):
                verify(browser, address, route, case)
        finally:
            browser.close()
    print("Windows, macOS and Android update UI, release notes, recap and save checks passed with mocked native IPC.")
