"""Open shared workspace controls before using their actions."""

import re


def open_header_disclosure(page, name):
    disclosure = page.locator(f"#{name}")
    summary = disclosure.locator(":scope > summary")
    if disclosure.get_attribute("open") is None:
        summary.click()
    return summary


def set_workspace_theme(page, theme):
    summary = open_header_disclosure(page, "diagnostics")
    page.locator(f"#theme-{theme}").check()
    summary.press("Escape")


def open_mind_section(page, name):
    panel = page.locator("#mind-quick-panel")
    if not panel.is_visible():
        page.locator("#toggle-mind-properties").click()
    summary = panel.locator(".mind-panel-section > summary").filter(has_text=re.compile("^" + re.escape(name) + "$"))
    if summary.locator("..").get_attribute("open") is None:
        summary.click()
    return summary.locator("..")
