"""Run against an isolated Windows debug workbench after desktop:assets and cargo build.
Use DOM.setFileInputFiles so WebView2 receives a real file, not a memory copy.
The renderer drop is dispatched with that file. No OS mouse or keyboard input is sent.
"""
import os, pathlib, sys, time, uuid, socket, subprocess, tempfile
from playwright.sync_api import sync_playwright,expect
root=pathlib.Path(__file__).resolve().parents[1]
exe=pathlib.Path(sys.argv[1]).resolve() if len(sys.argv)>1 else root/'src-tauri/target/debug/mg-canvas-desktop.exe'
output=root/'dist/qa/atomic'
output.mkdir(parents=True,exist_ok=True)
sandbox=tempfile.TemporaryDirectory(prefix='mg-note-qa-',ignore_cleanup_errors=True)
work=pathlib.Path(sandbox.name)
notes=work/'notes'
notes.mkdir()
note=notes/'示例.md'
(notes/'附件').mkdir()
(notes/'附件'/'图.png').write_bytes((root/'dist/app/brand-icon.png').read_bytes())
(notes/'资料.pdf').write_bytes(b'example')
note.write_text('# 图文测试\n前\n![[图.png|88]]\n中\n[资料](资料.pdf)\n后',encoding='utf8')
with socket.socket() as probe:
    probe.bind(('127.0.0.1',0))
    port=probe.getsockname()[1]
with sync_playwright() as pw:
    env=os.environ|{'MGCANVAS_INSTANCE':"md-"+uuid.uuid4().hex,'TMP':str(work),'TEMP':str(work),'WEBVIEW2_USER_DATA_FOLDER':str(work/'profile'),'WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS':f'--remote-debugging-port={port}'}
    info=subprocess.STARTUPINFO()
    info.dwFlags|=subprocess.STARTF_USESHOWWINDOW
    info.wShowWindow=subprocess.SW_HIDE
    proc=subprocess.Popen([str(exe)],env=env,cwd=work,startupinfo=info,creationflags=subprocess.CREATE_NO_WINDOW,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    try:
        for i in range(180):
            try:
                with socket.create_connection(('127.0.0.1',port),timeout=.3):break
            except OSError:time.sleep(.1)
        b=pw.chromium.connect_over_cdp(f'http://127.0.0.1:{port}',timeout=12000)
        ctx=b.contexts[0]
        page=ctx.pages[0] if ctx.pages else ctx.wait_for_event('page')
        page.set_default_timeout(8000)
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('console',lambda msg:errors.append(msg.text) if 'Content Security Policy' in msg.text else None)
        canvas=page.locator('#canvas')
        expect(canvas).to_be_visible(timeout=20000)
        print('native',page.url,page.evaluate("typeof chrome.webview.postMessageWithAdditionalObjects"))
        page.evaluate("localStorage.setItem('mg-canvas:workspace-mode','pro')")
        page.reload()
        expect(canvas).to_be_visible(timeout=20000)
        print('mode',page.evaluate("localStorage.getItem('mg-canvas:workspace-mode')"),page.locator('#tool-document').is_visible())
        page.evaluate("window.received=[];window.addEventListener('mg-markdown-files',e=>received.push(e.detail[1].length))")
        expect(page.locator("#tool-document")).to_be_visible()
        page.wait_for_timeout(1500)
        field=page.locator('#markdown-picker')
        field.evaluate("""el=>el.addEventListener('change',e=>{
          e.preventDefault();e.stopImmediatePropagation();
          const t=new DataTransfer();t.items.add(el.files[0]);
          document.querySelector('#canvas').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:t,clientX:390,clientY:180}));
        },{capture:true,once:true})""")
        session=ctx.new_cdp_session(page)
        node=session.send("DOM.querySelector",{"nodeId":session.send("DOM.getDocument")["root"]["nodeId"],"selector":"#markdown-picker"})["nodeId"]
        session.send("DOM.setFileInputFiles",{"nodeId":node,"files":[str(note)]})
        expect(page.locator("#status")).to_contain_text("2 个关联文件",timeout=16000)
        assert page.evaluate("received")==[2]
        canvas.press('F2')
        photo=page.locator('.mg-document-file img')
        expect(photo).to_be_visible()
        photo.evaluate("img=>img.decode()")
        assert photo.evaluate("img=>[img.naturalWidth,img.width]")==[128,88]
        expect(page.locator('.cm-scroller')).to_have_css("display","flex")
        expect(page.locator('.mg-document-file button')).to_contain_text("资料.pdf")
        page.screenshot(path=str(output/'native-media.png'))
        assert not errors,errors
        print("WebView2 resolved an Obsidian embed and a PDF from a single disk-backed Markdown file.")
        b.close()
    finally:
        if proc.poll() is None:proc.terminate()
        proc.wait(timeout=10)
        sandbox.cleanup()
