"""Persist one provider profile using current-user Windows DPAPI."""
import ctypes
import json
import os
from pathlib import Path
import stat
from tempfile import NamedTemporaryFile


# Switched only in the isolated staging directory for the Windows release.
BETA_BUILD = False
# Only used to locate the existing profile when upgrading from v1.2.0.
LEGACY_RELEASE_FOLDER = 'CornPop TV Friends'


def profile_dir():
    return Path(os.environ['LOCALAPPDATA']) / ('CornPop TV Beta' if BETA_BUILD else 'CornPop TV')


def prepare_profile():
    """Move the release profile before WebView2 or the server opens any files."""
    root = profile_dir()
    if BETA_BUILD and not root.exists():
        previous = root.with_name(LEGACY_RELEASE_FOLDER)
        if previous.is_dir() and not previous.lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
            # On Windows rename never replaces an existing destination.
            try:
                previous.rename(root)
            except OSError:
                if not root.is_dir():
                    raise
    storage = root / 'WebView'
    storage.mkdir(parents=True, exist_ok=True)
    return storage


class Blob(ctypes.Structure):
    _fields_ = [('length', ctypes.c_uint32), ('data', ctypes.c_void_p)]


def transform(data, encrypt):
    buffer = ctypes.create_string_buffer(data)
    source = Blob(len(data), ctypes.cast(buffer, ctypes.c_void_p))
    result = Blob()
    api = ctypes.windll.crypt32
    operation = api.CryptProtectData if encrypt else api.CryptUnprotectData
    if not operation(ctypes.byref(source), None, None, None, None, 1, ctypes.byref(result)):
        raise OSError('Windows could not protect or unlock the saved provider.')
    try:
        return ctypes.string_at(result.data, result.length)
    finally:
        ctypes.windll.kernel32.LocalFree(ctypes.c_void_p(result.data))


def path():
    return profile_dir() / 'provider.dat'


def save(profile):
    target = path()
    protected = transform(json.dumps(profile).encode(), True)
    target.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=target.parent, delete=False) as temp:
        temp.write(protected)
    try:
        os.replace(temp.name, target)
    finally:
        Path(temp.name).unlink(missing_ok=True)


def load():
    try:
        data = path().read_bytes()
    except FileNotFoundError:
        return None
    return json.loads(transform(data, False))
