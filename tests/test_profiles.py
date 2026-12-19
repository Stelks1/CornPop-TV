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
        self.stage = base / 'stage'
        build_release.stage_sources(self.stage)
        self.standard = load_store(root / 'app')
        self.beta = load_store(self.stage)
        self.personal = base / 'CornPop TV'
        self.current = base / 'CornPop TV Beta'

    def test_separate_profiles(self):
        self.assertEqual(self.standard.prepare_profile(), self.personal / 'WebView')
        self.standard.save({'username': 'local'})
        self.assertEqual(self.standard.path(), self.personal / 'provider.dat')
        self.assertEqual(self.beta.prepare_profile(), self.current / 'WebView')
        self.assertIsNone(self.beta.load())
        self.beta.save({'username': 'test'})
        self.assertEqual(self.beta.path(), self.current / 'provider.dat')
        self.assertEqual(self.standard.load(), {'username': 'local'})

    def test_clean_release_start(self):
        storage = self.beta.prepare_profile()
        self.assertTrue(storage.is_dir())
        self.assertEqual(storage, self.current / 'WebView')
        self.assertIsNone(self.beta.load())
        self.assertFalse(self.personal.exists())

    def test_release_restart(self):
        storage = self.beta.prepare_profile()
        (storage / 'preferences').write_bytes(b'fixture')
        self.beta.save({'username': 'demo'})
        restarted = load_store(self.stage)
        self.assertEqual(restarted.prepare_profile(), storage)
        self.assertEqual((storage / 'preferences').read_bytes(), b'fixture')
        self.assertEqual(restarted.load(), {'username': 'demo'})


if __name__ == '__main__':
    unittest.main()
