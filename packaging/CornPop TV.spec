# -*- mode: python ; coding: utf-8 -*-
from pathlib import Path
from PyInstaller.utils.hooks import collect_all

work = Path(SPECPATH)
source = work.parent / 'app'
datas = [(str(source / 'public'), 'public')]
binaries = []
hiddenimports = []
for package in ('webview', 'pythonnet', 'clr_loader'):
    files, libraries, imports = collect_all(package)
    datas.extend(files)
    binaries.extend(libraries)
    hiddenimports.extend(imports)

a = Analysis(
    [str(source / 'desktop.py')],
    pathex=[],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name='CornPop TV',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=[str(source / 'public' / 'cornpop.ico')],
)
