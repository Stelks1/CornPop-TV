"""Save a completed MP4 to the user's Windows Downloads known folder."""
import ctypes
from datetime import datetime
import os
from pathlib import Path
from tempfile import NamedTemporaryFile
from uuid import UUID


def downloads():
    if os.name != 'nt':
        return Path.home() / 'Downloads'
    folder = UUID('374DE290-123F-4565-9164-39C4925E467B')
    key = ctypes.create_string_buffer(folder.bytes_le)
    path = ctypes.c_wchar_p()
    try:
        result = ctypes.windll.shell32.SHGetKnownFolderPath(key, 0x8000, None, ctypes.byref(path))
        if result or not path.value:
            raise OSError('Downloads folder unavailable.')
        return Path(path.value)
    finally:
        ctypes.windll.ole32.CoTaskMemFree(path)


def save_clip(stream, length):
    if not 64 <= length <= 192 * 1024 * 1024:
        raise ValueError('Invalid clip size.')
    header = stream.read(16)
    if header[4:12] != b'ftypisom':
        raise ValueError('Invalid MP4 clip.')
    folder = downloads()
    folder.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime('CornPop TV %Y-%m-%d %H-%M-%S')
    temp = NamedTemporaryFile(dir=folder, suffix='.part', delete=False)
    try:
        with temp:
            temp.write(header)
            remaining = length - len(header)
            while remaining:
                block = stream.read(min(remaining, 256 * 1024))
                if not block:
                    raise ValueError('Incomplete clip.')
                temp.write(block)
                remaining -= len(block)
        for number in range(1, 1001):
            name = stamp + (f' ({number})' if number > 1 else '') + '.mp4'
            try:
                # Windows rename fails if a file already exists.
                if os.name == 'nt':
                    os.rename(temp.name, folder / name)
                else:
                    os.link(temp.name, folder / name)
                return name
            except FileExistsError:
                continue
        raise OSError('No available filename.')
    finally:
        Path(temp.name).unlink(missing_ok=True)
