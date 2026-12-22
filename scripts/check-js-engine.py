"""Exercise the bundled interpreter in Chrome with the app's real CSP and no network."""
from pathlib import Path
import json
import subprocess

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
QA = ROOT / "dist/qa/js-engine"
QA.mkdir(parents=True, exist_ok=True)


def check(browser, config):
    csp = json.loads((ROOT / "src-tauri" / config).read_bytes())["app"]["security"]["csp"]
    assert "'wasm-unsafe-eval'" in csp and "'unsafe-eval'" not in csp
    requests, exceptions = [], []
    page = browser.new_page()

    def route(req):
        url = req.request.url
        requests.append(url)
        if url == "https://app.test/":
            req.fulfill(body='<script type="module" src="./engine.js"></script>',
                        content_type='text/html', headers={'Content-Security-Policy': csp})
        elif url == "https://app.test/engine.js":
            req.fulfill(path=QA / "engine.js", content_type="text/javascript")
        else:
            req.abort()

    page.on("pageerror", lambda err: exceptions.append(str(err)))
    page.route("**/*", route)
    page.goto("https://app.test/")
    result = page.evaluate("""async () => {
        const {runJS,initJSEngine} = await import("./engine.js");
        await initJSEngine();
        const modules = {calc:"export function sum(a:number,b:number){return a+b}"};
        const source = 'import {sum} from "./calc";const n:number=sum(1,input); console.log(n);return n';
        const amounts = [];
        for (let i=0; i<8; i++) amounts.push(runJS({source,language:"ts",modules,input:i}).value);
        const probe = runJS({language:"js",source:"return [typeof document,typeof fetch,typeof process,typeof WebAssembly]"});
        let stopped = false;
        try{runJS({language:"js",source:"while(true){}"})}
        catch(e){stopped = e.message.includes("超时")}
        const after = runJS({language:"js",source:"console.log('已恢复'); return 7*6"});
        return {amounts,probe,stopped,after};
    }""")
    assert result["amounts"] == list(range(1, 9))
    assert result["probe"]["value"] == ["undefined"] * 4
    assert result["stopped"]
    assert result["after"] == {"logs": ["已恢复"], "value": 42}
    assert not exceptions, exceptions
    assert requests == ["https://app.test/", "https://app.test/engine.js"], requests
    page.close()
    print(config, "Chrome verified JS/TS, offline modules, guest isolation, timeout and recovery")


if __name__ == "__main__":
    subprocess.run(["node", "--input-type=module", "-e", """
        import {build} from "esbuild";
        await build({entryPoints:["features/js-engine.ts"],bundle:true,minify:true,format:"esm",
                     platform:"browser",target:"es2022",outfile:"dist/qa/js-engine/engine.js"});
    """], cwd=ROOT, check=True)
    with sync_playwright() as pw:
        chrome = pw.chromium.launch(channel="chrome", headless=True)
        try:
            for config in ("tauri.conf.json", "tauri.android.conf.json"):
                check(chrome, config)
        finally:
            chrome.close()
