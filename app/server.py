"""CornPop TV loopback HTTP API and packaged interface."""
import argparse
import hashlib
import json
import re
import secrets
import time
import urllib.parse as url
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import provider_store
from clips import save_clip
from epg import guide_feed
from media import LOCK, media_link, proxy, rewrite_manifest
from xtream import authenticate, catalog, provider, stream_address, upstream

ROOT = Path(__file__).parent / 'public'
SESSIONS = {}
ASSETS = {
    '/': ('index.html', 'text/html; charset=utf-8'),
    '/cornpop.ico': ('cornpop.ico', 'image/x-icon'),
    **{'/' + file.name: (file.name, 'text/javascript') for file in ROOT.glob('*.js')},
    **{'/' + file.name: (file.name, 'text/css') for file in ROOT.glob('*.css')},
    '/vendor/hls.min.js': ('vendor/hls.min.js', 'text/javascript'),
    '/vendor/mpegts.min.js': ('vendor/mpegts.min.js', 'text/javascript'),
}


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, *args):
        pass  # Provider credentials and stream paths never enter request logs.

    def reply(self, status, body, content='application/json', extra=None):
        if not isinstance(body, bytes):
            body = json.dumps(body).encode()
        self.send_response(status)
        self.send_header('Content-Type', content)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        if extra:
            for key, value in extra.items():
                self.send_header(key, value)
        self.end_headers()
        self.wfile.write(body)

    @property
    def session_cookie(self):
        return getattr(self.server, 'session_cookie', 'cornpop_beta' if provider_store.BETA_BUILD else 'cornpop')

    def session(self):
        cookie = self.headers.get('Cookie', '')
        match = re.search(rf'(?:^|;\s*){self.session_cookie}=([^;]+)', cookie)
        with LOCK:
            session = SESSIONS.get(match[1]) if match else None
            if session:
                session['used'] = time.time()
        return session

    def allowed_host(self):
        return self.headers.get('Host') in (f'127.0.0.1:{self.server.server_port}', f'localhost:{self.server.server_port}')

    def connect(self, data, restore):
        if restore:
            data = provider_store.load()
            if data is None:
                return self.reply(200, {'connected': False})
        session, status = authenticate(data, provider)
        identity = json.dumps([session['base'], session['user']]).encode()
        session['profile'] = hashlib.sha256(identity).hexdigest()
        sid = secrets.token_urlsafe(32)
        session['used'] = time.time()
        previous = self.session()
        with LOCK:
            if not restore:
                provider_store.save(dict(server=session['base'], username=session['user'],
                                         password=session['password']))
            for key, old in list(SESSIONS.items()):
                if old is previous or old['used'] < session['used'] - 86400:
                    del SESSIONS[key]
            SESSIONS[sid] = session
        return self.reply(200, {'connected': True, 'username': session['user'],
                                'profile': session['profile'], 'status': status},
                          extra={'Set-Cookie': f'{self.session_cookie}={sid}; HttpOnly; SameSite=Strict; Path=/'})

    def do_POST(self):
        if not self.allowed_host() or self.headers.get('X-CornPop-TV') != '1':
            return self.reply(403, {'error': 'Open this app from its localhost address.'})
        origin = self.headers.get('Origin')
        if origin and origin not in (f'http://127.0.0.1:{self.server.server_port}', f'http://localhost:{self.server.server_port}'):
            return self.reply(403, {'error': 'Request origin denied.'})
        try:
            length = int(self.headers.get('Content-Length', 0))
            if self.path == '/api/clip':
                self.close_connection = True
                if not self.session():
                    return self.reply(401, {'error': 'Connect your provider again.'})
                if self.headers.get('Content-Type') != 'video/mp4':
                    return self.reply(400, {'error': 'Expected an MP4 clip.'})
                try:
                    self.connection.settimeout(30)
                    name = save_clip(self.rfile, length)
                except OSError:
                    return self.reply(500, {'error': 'Could not save to Downloads. Check free space and permissions.'})
                return self.reply(200, {'name': name})
            if not 0 < length <= 16384:
                raise ValueError('Invalid request size.')
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict):
                raise ValueError('Invalid request.')
            if self.path in ('/api/login', '/api/restore'):
                return self.connect(data, self.path == '/api/restore')
            session = self.session()
            if self.path == '/api/logout':
                with LOCK:
                    provider_store.path().unlink(missing_ok=True)
                    for key in list(SESSIONS):
                        if SESSIONS[key] is session:
                            del SESSIONS[key]
                return self.reply(200, {}, extra={'Set-Cookie': f'{self.session_cookie}=; Max-Age=0; HttpOnly; SameSite=Strict; Path=/'})
            if not session:
                return self.reply(401, {'error': 'Please connect your provider again.'})
            if self.path == '/api/epg':
                try:
                    feed = guide_feed(session, upstream)
                except Exception:
                    return self.reply(502, {'error': 'Full guide unavailable. Using channel listings.'})
                return self.reply(200, feed)
            if self.path == '/api/catalog':
                return self.reply(200, catalog(session, data, provider))
            if self.path == '/api/play':
                return self.reply(200, {'url': media_link(session, stream_address(session, data))})
            return self.reply(404, {'error': 'Not found.'})
        except ConnectionError:
            pass
        except ValueError as exc:
            self.reply(400, {'error': str(exc)})
        except Exception:
            self.reply(502, {'error': 'Cannot reach the provider. Check its URL, internet connection, and account connection limit.'})

    def do_GET(self):
        if not self.allowed_host():
            return self.reply(403, {'error': 'Invalid host.'})
        path = url.urlsplit(self.path).path
        if path == '/api/session':
            session = self.session()
            return self.reply(200, {'connected': bool(session), 'username': session['user'] if session else '',
                                    'profile': session['profile'] if session else ''})
        if path.startswith('/media/'):
            session = self.session()
            with LOCK:
                address = session['media'].get(path[7:]) if session else None
            if not address:
                return self.reply(401, {'error': 'Stream session expired.'})
            return proxy(self, session, address, upstream)
        if path not in ASSETS:
            return self.reply(404, {'error': 'Not found.'})
        filename, content_type = ASSETS[path]
        self.reply(200, (ROOT / filename).read_bytes(), content_type)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8765)
    parser.add_argument('--no-browser', action='store_true')
    args = parser.parse_args()
    try:
        server = ThreadingHTTPServer(('127.0.0.1', args.port), Handler)
    except OSError:
        raise SystemExit(f'Port {args.port} is in use. Close another CornPop TV window or use --port 8766.')
    address = f'http://127.0.0.1:{args.port}'
    print(f'CornPop TV is ready at {address}. Ctrl+C to stop.', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        SESSIONS.clear()
