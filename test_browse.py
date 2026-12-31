import os
import tempfile
import unittest
from pathlib import Path

from browse import tree, preview, marker, MAX_BYTES


class FullListing(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve() / "project"
        self.root.mkdir()
        self.outside = self.root.parent / "outside"
        self.outside.write_text("outside")

    def test_marker(self):
        item = marker(str(self.root))
        path = self.root / item['name']
        self.assertRegex(path.read_text(), r'^bot-files-v1:[a-f0-9]{32}$')
        self.assertEqual(path.stat().st_mode & 0o777, 0o600)
        self.assertEqual(marker(str(self.root)), item)
        path.write_text('user')
        with self.assertRaises(ValueError):
            marker(str(self.root))
        self.assertEqual(path.read_text(), 'user')
        path.unlink()
        path.symlink_to(self.outside)
        with self.assertRaises(ValueError):
            marker(str(self.root))
        self.assertEqual(self.outside.read_text(), 'outside')

    def paths(self):
        return [row["path"] for row in tree(str(self.root))["rows"]]

    def test_everything_is_listed(self):
        (self.root / "node_modules").mkdir()
        (self.root / "node_modules" / "dep.js").write_text("x")
        (self.root / ".git").mkdir()
        (self.root / ".git" / "config").write_text("x")
        (self.root / ".env").write_text("secret")
        (self.root / "sub").mkdir()
        (self.root / "sub" / "文件.txt").write_text("x")
        rows = {row["path"]: row for row in tree(str(self.root))["rows"]}
        for name in ["node_modules", "node_modules/dep.js", ".git", ".git/config",
                     ".env", "sub", "sub/文件.txt"]:
            self.assertIn(name, rows, name)
        self.assertTrue(rows["node_modules"]["folder"])
        self.assertTrue(rows["sub"]["folder"])
        self.assertFalse(rows[".env"]["folder"])

    def test_links_listed_not_descended(self):
        (self.root / "real").mkdir()
        (self.root / "real" / "a.txt").write_text("x")
        (self.root / "dir").symlink_to(self.root / "real")
        (self.root / "file").symlink_to(self.outside)
        rows = {row["path"]: row for row in tree(str(self.root))["rows"]}
        self.assertIn("dir", rows)
        self.assertTrue(rows["dir"]["link"])
        self.assertIn("file", rows)
        self.assertTrue(rows["file"]["link"])
        # the symlinked directory is never expanded, so no cycle and no dupes
        self.assertNotIn("dir/a.txt", rows)
        self.assertIn("real", rows)
        self.assertIn("real/a.txt", rows)

    def test_open_accepts_any_name_and_blocks_escapes(self):
        (self.root / ".hidden.txt").write_text("x")
        (self.root / "link").symlink_to(self.outside)
        (self.root / "dir").mkdir()
        self.assertEqual(preview(str(self.root), ".hidden.txt"), {"text": "x"})
        (self.root / "alias").symlink_to(self.root / "dir")
        (self.root / "dir" / "example").write_text("x")
        self.assertIn("error", preview(str(self.root), "alias/example"))
        self.assertIn("error", preview(str(self.root), "dir/../.hidden.txt"))
        for bad in ["../outside/x", "/etc/hosts", "dir", "missing", "", "a//b",
                    "link", "./x", "x/.."]:
            self.assertIn("error", preview(str(self.root), bad), bad)
        # a symlink to a regular file is listed but never opened through the panel
        self.assertIn("符号链接", preview(str(self.root), "link")["error"])

    def test_preview_limits(self):
        file = self.root / "file"
        for raw in [b"", b"x" * MAX_BYTES, "中文<script>".encode()]:
            file.write_bytes(raw)
            self.assertEqual(preview(str(self.root), file.name), {"text": raw.decode()})
        for raw in [b"x" * (MAX_BYTES+1), b"x\x00", b"\xff", b"\x1b"]:
            file.write_bytes(raw)
            result = preview(str(self.root), file.name)
            self.assertIn("error", result)
            self.assertNotIn("text", result)

    def test_empty_and_unreadable(self):
        self.assertEqual(tree(str(self.root))["rows"], [])
        self.assertIn("error", tree(str(self.root / "nope")))
        os.mkfifo(self.root / "pipe")
        self.assertTrue(next(row for row in tree(str(self.root))["rows"]
                             if row["path"] == "pipe")["special"])
        self.assertIn("error", preview(str(self.root), "pipe"))


if __name__ == "__main__":
    unittest.main()
