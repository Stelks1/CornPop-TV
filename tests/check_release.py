import ctypes, json, os, socket, subprocess, sys, tempfile, threading, zipfile, time
from ctypes import wintypes
from pathlib import Path
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs
sys.path.insert(0,str(Path('app').resolve()))
import provider_store

users = []
class Fixture(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def do_GET(self):
        query = parse_qs(urlparse(self.path).query)
        users.append(query['username'][0])
        action = query.get('action',[''])[0]
        data = {'':{'user_info':{'auth':1}}, 'get_live_categories':[dict(category_id=i,category_name='Test Group '+str(i)) for i in range(1,230)],
                'get_live_streams':[dict(stream_id=1,name='Fixture TV',epg_channel_id='live',category_id=1)],
                'get_short_epg':{'epg_listings':[]}}[action]
        self.send_response(200)
        self.end_headers()
        if self.path.startswith('/xmltv.php'):
            a,b=[time.strftime('%Y%m%d%H%M%S +0000',time.gmtime(time.time()+s)) for s in (-600,1800)]
            self.wfile.write(f'<tv><programme channel="live" start="{a}" stop="{b}"><title>Evening News</title></programme></tv>'.encode())
        else:self.wfile.write(json.dumps(data).encode())

def run(exe, address, mode):
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port=sock.getsockname()[1]
    env=dict(os.environ,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=f'--remote-debugging-port={port} --remote-debugging-address=127.0.0.1')
    env.pop('WEBVIEW2_USER_DATA_FOLDER', None)
    proc=subprocess.Popen([str(exe)],env=env)
    try:
        subprocess.run(['node','tests/check_release.cjs',str(port),address,mode],timeout=30,check=True)
    finally:
        cmd=f"Get-CimInstance Win32_Process -Filter \"ParentProcessId={proc.pid} AND Name='CornPop TV.exe'\" | Select-Object -ExpandProperty ProcessId"
        pids=list(map(int,subprocess.check_output(['powershell','-NoProfile','-Command',cmd],text=True).split()))
        @ctypes.WINFUNCTYPE(wintypes.BOOL,wintypes.HWND,wintypes.LPARAM)
        def close(hwnd,_):
            pid=wintypes.DWORD()
            ctypes.windll.user32.GetWindowThreadProcessId(hwnd,ctypes.byref(pid))
            if pid.value in pids and ctypes.windll.user32.IsWindowVisible(hwnd):
                ctypes.windll.user32.PostMessageW(hwnd,16,0,0)
            return True
        ctypes.windll.user32.EnumWindows(close,0)
        proc.wait(timeout=10)

with ThreadingHTTPServer(('127.0.0.1',0),Fixture) as server, tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    base=Path(tmp).resolve()
    os.environ['LOCALAPPDATA']=str(base)
    address=f'http://127.0.0.1:{server.server_port}'
    provider_store.save(dict(server=address,username='legacy',password='fixture'))
    legacy=provider_store.path().read_bytes()
    with zipfile.ZipFile('dist/CornPop-TV-Windows-x64.zip') as z:
        exe=Path(z.extract('CornPop TV.exe',base))
    profile=base/'CornPop TV Beta'
    run(exe,address,'new')
    assert (profile/'WebView').is_dir()
    assert json.loads(provider_store.transform((profile/'provider.dat').read_bytes(),False))['username']=='demo'
    previous=base/provider_store.LEGACY_RELEASE_FOLDER
    profile.rename(previous)
    run(exe,address,'restart')
    assert not previous.exists() and (profile/'WebView').is_dir()
    assert not (profile/'provider.dat').exists()
    assert provider_store.path().read_bytes()==legacy and set(users)=={'demo'}
    print('PASS isolated storage, no legacy login requests, original fixture unchanged')
    server.shutdown()
