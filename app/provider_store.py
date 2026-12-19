"""Persist one provider profile using current-user Windows DPAPI."""
import ctypes
import json
import os
from pathlib import Path
from tempfile import NamedTemporaryFile


# Switched only in the isolated staging directory for the Windows release.
BETA_BUILD = False


def profile_dir():
    return Path(os.environ['LOCALAPPDATA']) / ('CornPop TV Beta' if BETA_BUILD else 'CornPop TV')


def prepare_profile():
    storage = profile_dir() / 'WebView'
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
