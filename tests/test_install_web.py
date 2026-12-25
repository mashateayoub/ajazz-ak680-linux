"""install-web.sh --release, with a made-up release (no network, no Node.js).

Run: python3 -m unittest discover -s tests -v
"""

import hashlib
import io
import os
import pathlib
import shutil
import subprocess
import tarfile
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
TOOLS = """bash python3 env curl tar gzip sha256sum mktemp mkdir rm cp mv touch
install cat chmod dirname basename grep stat find sed head""".split()


class InstallRelease(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = pathlib.Path(tmp.name)
        self.home = self.tmp / "home dir"
        self.releases = self.tmp / "releases"
        self.app = self.home / ".local/share/ajazz-config"

        # only these programs exist; systemctl and sudo just write a log
        self.bin = self.tmp / "bin"
        self.bin.mkdir()
        for tool in TOOLS:
            (self.bin / tool).symlink_to(shutil.which(tool))
        self.log = self.tmp / "log"
        for tool in ("systemctl", "sudo"):
            stub = self.bin / tool
            stub.write_text(f'#!/bin/sh\necho {tool} "$@" >> "{self.log}"\n')
            stub.chmod(0o755)

        # the script alone, as someone without a checkout has it
        self.script = self.tmp / "install-web.sh"
        shutil.copy(ROOT / "install-web.sh", self.script)

        # the official UI, as ./install.sh leaves it
        js = self.home / ".local/share/ajazz-driver/electron/resources/app/dist/static/js"
        js.mkdir(parents=True)
        (js / "main_1.js").write_text("vendor")

    def release(self, where, page="the app", damage=False):
        """Put a release where GitHub would serve it."""
        extract = "import sys; open(sys.argv[2], 'w').write('{\"from\": \"%s\"}' % open(sys.argv[1]).read())"
        files = {
            "build/index.html": page,
            "serve.py": "serve",
            "extract_layout.py": extract,
            "70-ajazz-rongyuan.rules": "rule",
        }
        out = io.BytesIO()
        with tarfile.open(fileobj=out, mode="w:gz") as tar:
            for name, text in files.items():
                info = tarfile.TarInfo(f"ajazz-config/{name}")
                info.size = len(text)
                tar.addfile(info, io.BytesIO(text.encode()))
        data = out.getvalue()
        folder = self.releases / where
        folder.mkdir(parents=True)
        digest = hashlib.sha256(data).hexdigest()
        (folder / "ajazz-config.tar.gz.sha256").write_text(f"{digest}  ajazz-config.tar.gz\n")
        (folder / "ajazz-config.tar.gz").write_bytes(data + (b"x" if damage else b""))

    def run_script(self, *args):
        return subprocess.run(
            [self.bin / "bash", self.script, *args],
            env={
                "HOME": str(self.home),
                "PATH": str(self.bin),
                "AJAZZ_CONFIG_RELEASES": self.releases.as_uri(),
            },
            capture_output=True,
            text=True,
        )

    def test_latest(self):
        self.release("latest/download")
        res = self.run_script("--release")
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertEqual((self.app / "build/index.html").read_text(), "the app")
        self.assertEqual(
            (self.app / "build/devices/ak680max.json").read_text(), '{"from": "vendor"}')
        self.assertTrue(os.access(self.app / "serve.py", os.X_OK))
        self.assertTrue(os.access(self.home / ".local/bin/ajazz-config", os.X_OK))
        self.assertIn("systemctl --user enable --now ajazz-config.service",
                      self.log.read_text())

    def test_tag_replaces_an_older_install(self):
        self.release("latest/download")
        self.release("download/v1.2.0", page="older app")
        self.assertEqual(self.run_script("--release").returncode, 0)
        for args in (("--release", "v1.2.0"), ("--release=v1.2.0",)):
            res = self.run_script(*args)
            self.assertEqual(res.returncode, 0, res.stderr)
            self.assertEqual((self.app / "build/index.html").read_text(), "older app")

    def test_damaged_download_changes_nothing(self):
        self.release("latest/download")
        self.release("download/v2.0.0", page="damaged", damage=True)
        self.assertEqual(self.run_script("--release").returncode, 0)
        res = self.run_script("--release", "v2.0.0")
        self.assertNotEqual(res.returncode, 0)
        self.assertIn("SHA-256", res.stderr)
        self.assertEqual((self.app / "build/index.html").read_text(), "the app")

    def test_installer_from_downloads(self):
        shutil.rmtree(self.home / ".local/share/ajazz-driver")
        self.release("latest/download")
        # asked for before anything is downloaded
        res = self.run_script("--release")
        self.assertNotEqual(res.returncode, 0)
        self.assertIn("ak680-max-wireless-driver", res.stderr)
        self.assertNotIn("downloading", res.stdout)

        downloads = self.home / "Downloads/Compressed"
        downloads.mkdir(parents=True)
        (downloads / "AJAZZ_AK680_MAX__8_1K_drive.exe").write_text("another model")
        self.assertNotEqual(self.run_script("--release").returncode, 0)
        (downloads / "AJAZZ_AK680MAX(8+8K) drive.exe").write_text("vendor")
        seven = self.bin / "7z"
        seven.write_text(
            """#!/bin/sh
out="${3#-o}"
case "$out" in
    */nsis) mkdir -p "$out"; cp "$4" "$out/app-64.7z" ;;
    *) js="$out/resources/app/dist/static/js"; mkdir -p "$js"; cp "$4" "$js/main_2.js" ;;
esac
""")
        seven.chmod(0o755)
        res = self.run_script("--release")
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertEqual(
            (self.app / "build/devices/ak680max.json").read_text(), '{"from": "vendor"}')

    def test_uninstall(self):
        self.release("latest/download")
        self.assertEqual(self.run_script("--release").returncode, 0)
        self.assertNotEqual(self.run_script("--uninstall", "now").returncode, 0)
        self.assertTrue(self.app.exists())
        res = self.run_script("--uninstall")
        self.assertEqual(res.returncode, 0, res.stderr)
        left = [p for p in self.home.rglob("*ajazz-config*")]
        self.assertEqual(left, [])
        self.assertTrue((self.home / ".local/share/ajazz-driver").exists())
        self.assertIn("disable --now ajazz-config.service", self.log.read_text())

    def test_refuses_what_it_cannot_do(self):
        for args, message in (
            (("--release", "v9.9.9"), "could not download"),
            (("--release=../x",), "bad release tag"),
            (("v1.0.0",), "right after --release"),
            (("--relase",), "unknown option"),
            ((), "missing node"),
        ):
            res = self.run_script(*args)
            self.assertNotEqual(res.returncode, 0, args)
            self.assertIn(message, res.stderr)
        self.assertFalse(self.app.exists())


if __name__ == "__main__":
    unittest.main()
