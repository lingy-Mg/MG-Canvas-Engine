"""Open shared workspace controls before using their actions."""

import re


def open_header_disclosure(page, name):
    disclosure = page.locator(f"#{name}")
    summary = disclosure.locator(":scope > summary")
    if disclosure.get_attribute("open") is None:
        summary.click()
    return summary


def set_workspace_theme(page, theme):
    quick = page.locator("#desktop-theme-toggle")
    if quick.count():
        system = page.locator("#theme-follow-system")
        if (theme == "system") != (system.get_attribute("aria-checked") == "true"):
            page.locator("#desktop-settings-open").click()
            system.click()
            page.keyboard.press("Escape")
        if theme != "system" and page.locator("html").get_attribute("data-workspace-theme") != theme:
            quick.click()
        return
    summary = open_header_disclosure(page, "diagnostics")
    page.locator(f"#theme-{theme}").check()
    summary.press("Escape")


def open_object_menu(page, *, source=None, position=None):
    if source is None:
        page.locator("#canvas").press("Shift+F10")
    else:
        source.click(button="right", position=position)
    return page.locator("#arrange-menu")


def open_object_section(page, name):
    bar = page.locator("#text-format-bar")
    trigger = bar.get_by_role("button", name=name, exact=True)
    fields = page.locator("#inspector")
    if fields.is_visible() and fields.get_attribute("aria-label") == name:
        return fields
    if trigger.is_visible():
        trigger.click()
    else:
        open_object_menu(page).get_by_role("menuitem", name=name+"…", exact=True).click()
    return fields


def open_object_actions(page):
    open_object_menu(page).get_by_role("menuitem", name="更多操作", exact=True).click()
    return page.locator("#arrange-submenu")


def open_mind_section(page, name):
    panel = page.locator("#mind-quick-panel")
    bar = page.locator("#mind-format-tools")
    trigger = bar.get_by_role("button", name=name, exact=True)
    if trigger.is_visible():
        fields = page.locator("#inspector")
        if not fields.is_visible() or fields.get_attribute("aria-label") != name:
            trigger.click()
        return fields
    if not panel.is_visible():
        page.locator("#toggle-mind-properties").click()
    summary = panel.locator(".mind-panel-section > summary").filter(has_text=re.compile("^" + re.escape(name) + "$"))
    if summary.locator("..").get_attribute("open") is None:
        summary.click()
    return summary.locator("..")
