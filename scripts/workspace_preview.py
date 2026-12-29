"""Serve a built workspace and wait for its native WebMCP tools in browser checks."""
import json
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
TOOL_NAMES = {"canvas_read", "canvas_edit", "canvas_draw_flow", "canvas_history", "canvas_view", "canvas_snapshot", "canvas_audit", "canvas_media", "canvas_plan"}


@contextmanager
def serve(folder=DIST, *, entry="/app/index.html"):
    """Give each check an isolated origin, including desktop CSP for the local build."""
    csp = None
    if folder == DIST:
        csp = json.loads((ROOT / "src-tauri/tauri.conf.json").read_bytes())["app"]["security"]["csp"]

    class Preview(SimpleHTTPRequestHandler):
        def end_headers(self):
            if csp is not None and self.path.startswith("/desktop/"):
                self.send_header("Content-Security-Policy", csp)
            super().end_headers()

        def log_message(self, *args):
            pass

    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Preview, directory=str(folder))) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}{entry}"
        finally:
            server.shutdown()
            thread.join()


def discover_native(page):
    for _ in range(100):
        tools = page.evaluate("""async count => {
          const tools = await document.modelContext.getTools();
          if (tools.length !== count) return null;
          window.qaTools = tools;
          return tools.map(({name,description,inputSchema}) => ({name,description,inputSchema}));
        }""", len(TOOL_NAMES))
        if tools is not None:
            return tools
        page.wait_for_timeout(40)
    raise AssertionError("Chrome did not finish registering the page tools")
