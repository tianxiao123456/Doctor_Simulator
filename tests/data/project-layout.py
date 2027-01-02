#!/usr/bin/env python3
"""Guard the active project layout without inspecting/removing user-local files."""
import hashlib
import json
import shutil
import tempfile
import subprocess
import sys
import unittest
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

ROOT = Path(__file__).resolve().parents[2]


class Scripts(HTMLParser):
    def __init__(self):
        super().__init__()
        self.paths = []
    def handle_starttag(self, tag, attrs):
        if tag == "script" and dict(attrs).get("src"):
            self.paths.append(dict(attrs)["src"])


class ProjectLayoutTests(unittest.TestCase):
    def test_tracked_root_is_only_entry_config_and_responsibility_directories(self):
        listed = subprocess.check_output(
            ["git", "-C", str(ROOT), "ls-files", "-z", "--"], text=True)
        tracked = [Path(name) for name in listed.split("\0") if name]
        files = {p.name for p in tracked if len(p.parts) == 1}
        dirs = {p.parts[0] for p in tracked if len(p.parts) > 1}
        self.assertEqual(files, {".assetsignore", ".gitignore", "index.html",
                                 "LICENSE", "README.md", "wrangler.jsonc", "runtime-assets.json"})
        self.assertEqual(dirs, {".github", "web", "engine", "database", "tools", "tests", "docs"})
        # Read the version-controlled paths only; ignored or untracked local
        # dependencies and player files are not part of the layout contract.
        for name in ("tests/legacy/index.html", "tests/legacy/data/cases.js",
                     "tests/legacy/README.md", "tests/legacy/值班医生模拟器.zip",
                     "tests/legacy/package.json", "web/generated/engine.js"):
            self.assertIn(Path(name), tracked)
            self.assertTrue((ROOT / name).is_file())

    def test_classic_entry_and_single_ordered_bootstrap(self):
        parser = Scripts()
        parser.feed((ROOT / "index.html").read_text(encoding="utf-8"))
        self.assertTrue(parser.paths)
        self.assertEqual(len(parser.paths), len(set(parser.paths)))
        self.assertTrue(all(path.startswith("web/") for path in parser.paths))
        self.assertIn("web/generated/engine.js", parser.paths)
        self.assertEqual(parser.paths[-1], "web/state/bootstrap.js")
        for group, upstream in [
            ("runtime", "web/generated/engine.js"),
            ("state", "web/runtime/bootstrap.js"),
        ]:
            scripts = [path for path in parser.paths if path.startswith("web/" + group + "/")]
            self.assertTrue(scripts)
            self.assertEqual(scripts[-1], f"web/{group}/bootstrap.js")
            self.assertLess(parser.paths.index(upstream), parser.paths.index(scripts[0]))

    def test_changed_patient_ui_uses_content_versioned_resource_urls(self):
        class LinkedAssets(HTMLParser):
            def __init__(self):
                super().__init__()
                self.urls = []
            def handle_starttag(self, tag, attrs):
                attrs = dict(attrs)
                if tag == "script" and attrs.get("src"):
                    self.urls.append(attrs["src"])
                elif tag == "link" and attrs.get("rel") == "stylesheet":
                    self.urls.append(attrs["href"])

        parser = LinkedAssets()
        parser.feed((ROOT / "index.html").read_text(encoding="utf-8"))
        for name in ("web/styles/styles.css", "web/styles/game-ui.css", "web/styles/responsive.css",
                     "web/ui/dialogs.js", "web/ui/workflow.js", "web/ui/i18n.js",
                     "web/ui/presentation.js", "web/ui/patient-details.js", "web/ui/hud.js",
                     "web/ui/hud-events.js", "web/ui/hud-layout.js", "web/ui/tutorial-content.js",
                     "web/ui/tutorial-position.js", "web/ui/tutorial.js", "web/ui/mobile-ui.js", "web/features/skills.js",
                     "web/features/notifications.js", "web/ui/screen-navigation.js", "web/ui/game-ui.js"):
            with self.subTest(asset=name):
                matches = [urlsplit(url) for url in parser.urls if urlsplit(url).path == name]
                self.assertEqual(len(matches), 1)
                version = hashlib.sha256((ROOT / name).read_bytes()).hexdigest()[:12]
                self.assertEqual(parse_qs(matches[0].query).get("v"), [version],
                                 "versioned URL must change with the UI asset bytes")

    def test_release_contains_only_root_entry_and_linked_web_assets(self):
        result = subprocess.run(
            [sys.executable, "tools/published_assets.py", "--json"], cwd=ROOT,
            text=True, capture_output=True, check=True)
        assets = json.loads(result.stdout)
        self.assertEqual(assets["published"], assets["required"])
        self.assertTrue(all(name == "index.html" or name.startswith("web/")
                            for name in assets["published"]))
        for name in ("web/generated/engine.js", "web/styles/styles.css",
                     "web/styles/game-ui.css", "web/styles/responsive.css",
                     "web/assets/images/hospital-morning.png",
                     "web/assets/images/loading-corridor.png"):
            self.assertIn(name, assets["published"])


    def test_untracked_residue_from_retired_root_paths_is_not_staged_or_published(self):
        # Tracked files were moved/deleted, but the user's old local files must
        # remain untouched. Reproduce that boundary in a private temporary
        # checkout, not the actual user's workspace.
        with tempfile.TemporaryDirectory(prefix="clinic-layout-residue-") as temp:
            project = Path(temp)
            for name in ("index.html", "wrangler.jsonc", ".assetsignore", ".gitignore", "runtime-assets.json"):
                shutil.copy2(ROOT / name, project / name)
            tracked_web = subprocess.check_output(
                ["git", "-C", str(ROOT), "ls-files", "-z", "--", "web"], text=True)
            for name in filter(None, tracked_web.split("\0")):
                target = project / name
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(ROOT / name, target)
            auditor = [sys.executable, str(ROOT / "tools/published_assets.py"), "--json",
                       "--project", str(project)]
            clean = json.loads(subprocess.check_output(auditor, text=True))
            self.assertEqual(clean["published"], clean["required"])
            subprocess.run(["git", "-C", temp, "-c", "init.templateDir=",
                            "init", "-q", "--template="], check=True)
            leftovers = [
                "frames/local-frame.jpg", "keyframes/local-preview.jpg",
                "lc2/local-contact.jpg", "legacy/local-notes.txt",
                "legacy/node_modules/dependency.js", "legacy/test-results/report.txt",
                "audio.wav", "audio 2.wav", "video.mp4", "video 2.mp4",
            ]
            for name in leftovers:
                file = project / name
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_bytes(b"synthetic leftover; never removed")
            git_command = ["git", "-C", temp, "-c", "core.excludesFile=/dev/null"]
            # Dry run -- do not actually stage either source or local residue.
            stage = subprocess.check_output([*git_command, "add", "-n", "-A"], text=True)
            self.assertFalse([name for name in leftovers if name in stage],
                             "retired-path files would be staged")
            ignored = subprocess.run([*git_command, "check-ignore", "--no-index", "-z",
                                       "--stdin"], input=b"\0".join(n.encode() for n in leftovers)+b"\0",
                                     capture_output=True, check=True).stdout.split(b"\0")
            self.assertEqual(set(filter(None, ignored)), {name.encode() for name in leftovers})
            after = json.loads(subprocess.check_output(auditor, text=True))
            self.assertEqual(clean, after)
            self.assertTrue(all((project / name).read_bytes() == b"synthetic leftover; never removed"
                                for name in leftovers), "local leftover was removed or changed")


if __name__ == "__main__":
    unittest.main(verbosity=2)
