"""Check motion in the built workbench, late-loaded controls and detached UI."""
from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import open_preview_settings, professional_context
from workspace_preview import serve


def check(page, url):
    page.set_default_timeout(8000)
    page.goto(url)
    page.locator("#tool-interactions").click()
    expect(page.locator("#component-drawer")).to_be_visible()
    open_preview_settings(page, "interaction")
    switch = page.locator("#reduce-motion")
    expect(switch).to_be_visible()

    # Exercise the lazy component sheet and a portal outside both React roots.
    # Neither synthetic progress state should require a real pending network job.
    page.evaluate("""() => {
      const sample = document.createElement("div");
      sample.id = "sample";
      sample.innerHTML = `
        <div class="mc-layer">
          <div class="mc-widget" data-state="loading">
            <span class="mc-spinner"></span><span class="mc-feedback">Loading</span>
            <div class="mc-face"><input type="checkbox" role="switch"></div>
          </div>
        </div>
        <div class="arrange-menu" hidden>Menu</div>
        <div class="paper-control"></div>`;
      sample.lastElementChild.append(sample.firstElementChild.cloneNode(true));
      document.body.append(sample);
    }""")

    def styles():
        return page.evaluate("""() => {
          const read = (selector, pseudo) => getComputedStyle(document.querySelector(selector), pseudo);
          const duration = style => Math.max(...style.transitionDuration.split(",").map(parseFloat));
          const progress = (prefix, property) => [
            read(prefix+" .mc-spinner")[property], read(prefix+" .mc-feedback", "::before")[property]];
          return {
            durations: [
              duration(read("#desktop-settings")),
              duration(read("#desktop-settings-open")),
              duration(read("#reduce-motion .view-switch","::after")),
              duration(read("#sample .arrange-menu")),
              duration(read("#sample input","::before")),
            ],
            progress: progress("#sample","animationName"),
            state: progress("#sample","animationPlayState"),
            paper: progress("#sample .paper-control","animationName"),
            paperSwitch: duration(read("#sample .paper-control input","::before")),
            canvas: duration(read("#canvas"))
          };
        }""")

    def verify(reduced):
        page.wait_for_function("""reduced => ["html","#workspace"].every(selector =>
          document.querySelector(selector).hasAttribute("data-reduce-motion") === reduced)""", arg=reduced)
        result = styles()
        assert result["paper"] == ["none", "none"] and not result["paperSwitch"], result
        assert not result["canvas"], result
        if reduced:
            assert not any(result["durations"]) and result["progress"] == ["none", "none"], result
        else:
            assert all(0 < t <= .15 for t in result["durations"]), result
            assert "none" not in result["progress"] and result["state"] == ["running", "running"], result

    verify(False)
    sample = page.locator("#sample")
    sample.evaluate("e => e.setAttribute('data-viewport-paused', '')")
    assert styles()["state"] == ["paused", "paused"]
    sample.evaluate("e => e.removeAttribute('data-viewport-paused')")

    # Check synchronously so a busy machine cannot finish the transition first.
    transitions = switch.evaluate("""button => {
      const menu = document.querySelector("#sample .arrange-menu");
      menu.hidden = false;
      const before = menu.getAnimations().map(a => a.transitionProperty);
      button.click();
      return {before, after: menu.getAnimations().length};
    }""")
    assert transitions == {"before": ["opacity"], "after": 0}, transitions
    verify(True)
    page.emulate_media(reduced_motion="reduce")
    switch.click()
    expect(switch).to_have_attribute("aria-checked", "false")
    verify(True)
    page.emulate_media(reduced_motion="no-preference")
    verify(False)
    assert sample.locator(".arrange-menu").evaluate("e => !e.getAnimations().length")


if __name__ == "__main__":
    with serve() as url, sync_playwright() as pw, pw.chromium.launch(channel="chrome") as browser:
        with professional_context(browser, reduced_motion="no-preference", viewport={"width": 1440, "height": 900}) as context:
            check(context.new_page(), url)
    print("Workbench motion, app/system switches, suspended indicators and print copies passed")
