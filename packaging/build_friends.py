"""Build the isolated friends ZIP only when the user explicitly requests it.

For routine changes build only the desktop EXE with CornPop TV.spec.
"""
from pathlib import Path
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile

work = Path(__file__).resolve().parent
outputs = work.parent / 'dist'
src = work.parent / 'app'
archive = outputs / 'CornPop TV - Friends.zip'
assets = '''app.js catalog.js categories.js clips.js mp4.js cornpop.ico guide.css guide.js epg.js index.html library.js
player.js popout.css popout.js shared.js style.css wall.css wall.js
vendor/HLS-LICENSE.txt vendor/MPEGTS-LICENSE.txt vendor/hls.min.js vendor/mpegts.min.js'''.split()
replacements = {
    'desktop.py': [("appdata / 'Streamroom'", "appdata / 'CornPop TV Friends'"),
                   ("'127.0.0.1', 8767", "'127.0.0.1', 8778")],
    'provider_store.py': [("/ 'goonTV' /", "/ 'CornPop TV Friends' /")],
    'server.py': [("'session_cookie', 'streamroom'", "'session_cookie', 'cornpop_friends'")],
}

def main():
    outputs.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=work) as temp:
        stage = Path(temp)
        (stage / 'public/vendor').mkdir(parents=True)
        for asset in assets:
            shutil.copyfile(src / 'public' / asset, stage / 'public' / asset)
        for module in ['desktop.py', 'provider_store.py', 'server.py', 'popout.py', 'media.py', 'xtream.py', 'clips.py', 'epg.py']:
            code = (src / module).read_text(encoding='utf-8')
            for old, new in replacements.get(module, []):
                if code.count(old) != 1:
                    raise RuntimeError(f'Recheck profile isolation in {module}')
                code = code.replace(old, new)
            (stage / module).write_text(code, encoding='utf-8')
        spec = (work / 'CornPop TV.spec').read_text(encoding='utf-8')
        spec = spec.replace("source = work.parent / 'app'", "source = work")
        if 'source = work\n' not in spec:
            raise RuntimeError('Check the build source path')
        specfile = stage / 'CornPop TV.spec'
        specfile.write_text(spec, encoding='utf-8')
        subprocess.run([sys.executable, '-m', 'PyInstaller', '--log-level', 'WARN',
                        '--distpath', str(stage / 'dist'), '--workpath', str(stage / 'build'),
                        str(specfile)], cwd=stage, check=True)
        with zipfile.ZipFile(stage / 'friends.zip', 'w', zipfile.ZIP_DEFLATED) as z:
            z.write(stage / 'dist/CornPop TV.exe', 'CornPop TV.exe')
            z.write(work / 'friends-readme.txt', 'Start Here.txt')
            for path in (src / 'licenses').glob('*.dist-info-LICENSE'):
                z.write(path, 'Licenses/' + path.name + '.txt')
            for lib in ('HLS', 'MPEGTS'):
                name = lib + '-LICENSE.txt'
                z.write(stage / 'public/vendor' / name, 'Licenses/' + name)
            z.write(Path(sys.base_prefix) / 'LICENSE.txt', 'Licenses/Python-LICENSE.txt')
        os.replace(stage / 'friends.zip', archive)
        print('Created', archive.name)

if __name__ == '__main__':
    main()
