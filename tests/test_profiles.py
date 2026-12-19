"""Check both Windows profile layouts without building or opening the release ZIP."""
import importlib.util
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / 'packaging'))
import build_release


def load_store(directory):
    spec = importlib.util.spec_from_file_location('provider_store', directory / 'provider_store.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class ProfileTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        base = Path(temp.name)
        env = patch.dict(os.environ, LOCALAPPDATA=str(base))
        env.start()
        self.addCleanup(env.stop)
        stage = base / 'stage'
        build_release.stage_sources(stage)
        self.standard = load_store(root / 'app')
        self.beta = load_store(stage)
        self.personal = base / 'CornPop TV'
        self.current = base / 'CornPop TV Beta'
        self.previous = base / self.beta.LEGACY_RELEASE_FOLDER

    def test_separate_profiles(self):
        self.assertEqual(self.standard.prepare_profile(), self.personal / 'WebView')
        self.standard.save({'username': 'local'})
        self.assertEqual(self.standard.path(), self.personal / 'provider.dat')
        self.assertEqual(self.beta.prepare_profile(), self.current / 'WebView')
        self.assertIsNone(self.beta.load())
        self.beta.save({'username': 'test'})
        self.assertEqual(self.beta.path(), self.current / 'provider.dat')
        self.assertEqual(self.standard.load(), {'username': 'local'})
        self.assertFalse(self.previous.exists())

    def test_upgrade_and_restart(self):
        storage = self.previous / 'WebView'
        storage.mkdir(parents=True)
        (storage / 'preferences').write_bytes(b'fixture')
        (self.previous / 'provider.dat').write_bytes(self.beta.transform(b'{"username":"test"}', True))
        self.standard.prepare_profile()
        self.assertTrue(self.previous.is_dir())
        for _ in range(2):
            directory = self.beta.prepare_profile()
            self.assertEqual((directory / 'preferences').read_bytes(), b'fixture')
            self.assertEqual(self.beta.load(), {'username': 'test'})
            self.assertFalse(self.previous.exists())

    def test_preserve_existing_destination(self):
        self.previous.mkdir()
        old = self.previous / 'provider.dat'
        old.write_bytes(b'untouched')
        self.current.mkdir()
        self.beta.prepare_profile()
        self.assertIsNone(self.beta.load())
        self.assertEqual(old.read_bytes(), b'untouched')

    def test_locked_profile_can_retry(self):
        self.previous.mkdir()
        with patch.object(Path, 'rename', side_effect=PermissionError):
            with self.assertRaises(PermissionError):
                self.beta.prepare_profile()
        self.assertFalse(self.current.exists())
        self.assertTrue(self.beta.prepare_profile().is_dir())


if __name__ == '__main__':
    unittest.main()
