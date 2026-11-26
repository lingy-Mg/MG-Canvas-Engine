"""Open the workspace header disclosures before using their actions."""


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
