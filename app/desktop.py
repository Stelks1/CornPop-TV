"""Packaged Windows desktop entry point. No browser process is launched."""
from contextlib import contextmanager
import ctypes
import os
import sys
import threading

import provider_store
from server import Handler, SESSIONS, ThreadingHTTPServer
from popout import enable_popout


class DesktopServer(ThreadingHTTPServer):
    # On Windows, address reuse lets a second instance bind to a live
    # listener and receive the first instance's interface instead of its own.
    allow_reuse_address = False


@contextmanager
def local_server():
    # Keep the same origin for saved favorites, even across app updates.
    try:
        server = DesktopServer(('127.0.0.1', 8778 if provider_store.BETA_BUILD else 8767), Handler)
    except OSError:
        server = DesktopServer(('127.0.0.1', 0), Handler)
        # Loopback cookies are shared across ports in the same WebView profile.
        server.session_cookie = f'cornpop_{server.server_port}'
    with server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f'http://127.0.0.1:{server.server_port}'
        finally:
            server.shutdown()
            thread.join()
            SESSIONS.clear()


def main(on_ready=None):
    import webview

    # A click in the main player doesn't carry user activation into the new
    # WebView2 window. Allow that window to resume the selected stream with sound.
    arguments = os.environ.get('WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS', '')
    os.environ['WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS'] = (
        arguments + ' --autoplay-policy=no-user-gesture-required'
    ).strip()

    try:
        storage = provider_store.prepare_profile()
    except OSError:
        ctypes.windll.user32.MessageBoxW(None,
            'CornPop TV could not open your saved profile. Close any other copies of CornPop TV '
            'and try again. If this continues, check your Windows folder permissions.',
            'CornPop TV', 0x10)
        sys.exit(1)
    with local_server() as address:
        window = webview.create_window('CornPop TV', address, width=1400, height=960,
                                       min_size=(840, 640), background_color='#101010')
        window.events.before_show += enable_popout
        webview.start(func=on_ready, gui='edgechromium', debug=False,
                      private_mode=False, storage_path=str(storage))


if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        # Do not write exception details (which might contain provider URLs) to disk.
        ctypes.windll.user32.MessageBoxW(None,
            'CornPop TV could not open its window. The Microsoft Edge WebView2 Runtime is required.\n\n'
            'It is normally included with Windows 10/11.\n\nError type: ' + type(exc).__name__,
            'CornPop TV', 0x10)
        sys.exit(1)
