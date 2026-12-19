"""Resolve opaque, session-local media URLs and relay streaming responses."""
import re
import secrets
import threading
import urllib.parse as url

LOCK = threading.RLock()

def media_link(session, address):
    if url.urlsplit(address).scheme not in ('http', 'https'):
        raise ValueError('Unsupported stream URL.')
    with LOCK:
        if address in session['reverse']:
            key = session['reverse'][address]
        else:
            if len(session['media']) >= 4096:
                oldest = next(iter(session['media']))
                del session['reverse'][session['media'].pop(oldest)]
            key = secrets.token_urlsafe(24)
            session['media'][key] = address
            session['reverse'][address] = key
    return '/media/' + key


def rewrite_manifest(session, body, base):
    result = []
    for line in body.splitlines():
        if line.startswith('#'):
            line = re.sub(r'URI="([^"]+)"', lambda m: 'URI="' + media_link(session, url.urljoin(base, m[1])) + '"', line)
        elif line.strip():
            line = media_link(session, url.urljoin(base, line.strip()))
        result.append(line)
    return '\n'.join(result) + '\n'


def proxy(handler, session, address, upstream):
    started = False
    try:
        headers = {}
        if handler.headers.get('Range'):
            headers['Range'] = handler.headers['Range']
        with upstream(address, headers) as response:
            content = response.headers.get('Content-Type', 'application/octet-stream')
            # Providers sometimes use opaque redirect paths or incorrect MIME types.
            first = response.read(512)
            if first.lstrip().startswith(b'#EXTM3U'):
                body = first + response.read(4 * 1024 * 1024 + 1)
                if len(body) > 4 * 1024 * 1024:
                    raise ValueError('Playlist too large.')
                body = rewrite_manifest(session, body.decode('utf-8-sig'), response.geturl()).encode()
                handler.reply(200, body, 'application/vnd.apple.mpegurl')
                return
            handler.send_response(response.status)
            handler.send_header('Content-Type', content)
            handler.send_header('Cache-Control', 'no-store')
            handler.send_header('Referrer-Policy', 'no-referrer')
            for name in ('Content-Length', 'Content-Range', 'Accept-Ranges'):
                if response.headers.get(name):
                    handler.send_header(name, response.headers[name])
            if not response.headers.get('Content-Length'):
                handler.send_header('Connection', 'close')
                handler.close_connection = True
            handler.end_headers()
            started = True
            handler.wfile.write(first)
            while True:
                # read() waits to fill its whole request on slow/chunked
                # streams. Forward bytes as they arrive instead.
                chunk = response.read1(64 * 1024)
                if not chunk:
                    break
                handler.wfile.write(chunk)
    except ConnectionError:
        handler.close_connection = True
    except Exception:
        if not started:
            handler.reply(502, {'error': 'Stream unavailable from provider.'})
        else:
            handler.close_connection = True
