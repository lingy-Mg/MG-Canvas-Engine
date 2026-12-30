"""Exercise the staged Windows workbench in headless Chrome. All updater IPC stays in memory."""
import importlib
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import canvas_status, toolbar_action

checks = importlib.import_module("check-react-browser")
OUT = Path(__file__).resolve().parents[1] / "dist/qa/auto-update"

# The Windows queue, settings, document writes and editor are shared with the desktop
# smoke test. Only the update service is simulated. Never run an installer here.
UPDATE_HOST = """{
  const mode = location.search.slice(1);
  const calls = window.updateCalls = [];
  const state = window.updateState = {
    supported: mode !== "unsupported", prompt: mode !== "unsupported", enabled: false,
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
      if(action === "review")return desktopTest(['update-review',{}]).then(reply=>{
        if(!reply.ok)throw Error("Update review failed");
        return {...state,dirty:Number(reply.dirty)};
      });
      if(action === "prompt"){
        const claimed = state.prompt;
        return Promise.resolve({...set({prompt:false}),prompt:claimed});
      }
      if(action === "shown"){
        window.offerMounted = !!document.querySelector('#software-update[open][data-panel=intro]');
        return Promise.resolve({...state});
      }
      const change = {
        enable: {enabled:true,phase:"checking"},
        disable: {enabled:false,phase:"idle",error:undefined},
        check: {phase:"checking",error:undefined},
        cancel: {phase:state.phase === "checking" ? "cancelled" : "available",received:0},
        download: {phase:"downloading",received:14400000},
        later: {later:state.version},
        install: {phase:"preparing",later:undefined},
      }[action];
      if(!change)throw Error("Unexpected software update action "+action);
      if(action === "install" || action === "later"){
        if(confirmation.version!==state.version || confirmation.windows!==state.windows)
          throw Error("Update confirmation does not match the reviewed version and window count");
        if(action === "install")window.installReady = confirmation.save && !document.querySelector("dialog[open]");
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


def settings(page, pro=False):
    toolbar_action(page).click()
    if pro:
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


def verify(browser, url, route, scenario):
    compact = scenario == "accept"
    viewport = {"width": 400, "height": 420} if compact else {"width": 1220, "height": 780}
    with browser.new_context(locale="en-US" if compact else "zh-CN", viewport=viewport,
                             reduced_motion="reduce" if compact else "no-preference") as context:
        errors = []
        context.route("**/*", route)
        checks.install_windows_bridge(context)
        context.add_init_script(UPDATE_HOST)
        page = context.new_page()
        page.set_default_timeout(6000)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url + "?" + scenario)
        page.wait_for_function("updateCalls.includes('status')")
        if compact:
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
            for case in ("manual", "accept", "unsupported"):
                verify(browser, address, route, case)
        finally:
            browser.close()
    print("Windows update UI and two-phase save checks passed in Chrome with mocked native IPC.")
