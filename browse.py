"""Read project files. Only the dedicated Bot home marker may be created."""
import json
import os
import secrets
import re
import stat
import sys

DIRECTORY = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW


def open_chain(parts):
    fd = os.open("/", DIRECTORY)
    try:
        for part in parts:
            new = os.open(part, DIRECTORY, dir_fd=fd)
            os.close(fd)
            fd = new
    except Exception:
        os.close(fd)
        raise
    return fd


def tree(root):
    """Every entry under root, directories first within each level, no filtering.

    Only real directories are descended; an entry that is both a symlink and a
    directory is listed once and not expanded, so cycles are impossible.
    """
    rows = []

    def descend(fd, prefix):
        with os.scandir(fd) as entries:
            items = sorted(
                entries,
                key=lambda e: (not e.is_dir(follow_symlinks=False), e.name.casefold()),
            )
        for item in items:
            folder = item.is_dir(follow_symlinks=False)
            link = item.is_symlink()
            row = dict(path=prefix + item.name, folder=folder, link=link)
            if not folder and not link and not item.is_file(follow_symlinks=False):
                row["special"] = True
            rows.append(row)
            if folder and not link:
                try:
                    sub = os.open(item.name, DIRECTORY, dir_fd=fd)
                except OSError:
                    continue
                try:
                    descend(sub, prefix + item.name + "/")
                finally:
                    os.close(sub)

    try:
        fd = open_chain(root.strip("/").split("/"))
    except OSError:
        return dict(error="无法访问项目目录，可能已移动或没有权限")
    try:
        descend(fd, "")
    except OSError:
        return dict(error="无法完整读取项目目录，可能已移动或没有权限")
    finally:
        os.close(fd)
    return dict(rows=rows)


MAX_BYTES = 128 * 1024


def preview(root, path):
    parts = path.split("/") if path else []
    if (
        not parts
        or any(p in ("", ".", "..") or "\0" in p for p in parts)
        or sum(map(len, parts)) > 4000
    ):
        return dict(error="路径无效")
    try:
        fd = open_chain(root.strip("/").split("/") + parts[:-1])
    except OSError:
        return dict(error="文件所在目录不存在或不可进入")
    try:
        info = os.stat(parts[-1], dir_fd=fd, follow_symlinks=False)
        if stat.S_ISLNK(info.st_mode):
            return dict(error="不能预览符号链接")
        if not stat.S_ISREG(info.st_mode):
            return dict(error="只能预览普通文件")
        # Recheck the open descriptor before reading, even if the entry changed.
        flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_NOCTTY
        with os.fdopen(os.open(parts[-1], flags, dir_fd=fd), "rb") as stream:
            actual = os.fstat(stream.fileno())
            if not stat.S_ISREG(actual.st_mode) or not os.path.samestat(info, actual):
                return dict(error="文件已更改，请重新选择")
            raw = stream.read(MAX_BYTES + 1)
    except OSError:
        return dict(error="文件不存在或无法访问")
    finally:
        os.close(fd)
    if len(raw) > MAX_BYTES:
        return dict(error="文件过大，仅支持预览不超过 128 KiB 的文本")
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        return dict(error="无法预览二进制或非 UTF-8 文件")
    if any(not c.isprintable() and c not in "\t\n\r" and ord(c) < 160 for c in text):
        return dict(error="无法预览二进制文件")
    return dict(text=text)


def marker(root):
    """One opaque, reusable tab per home. Never store paths or preview text."""
    name = "文件预览.orcabotview"
    fd = open_chain(root.strip("/").split("/"))
    try:
        try:
            new = os.open(name, os.O_CREAT | os.O_EXCL | os.O_WRONLY | os.O_NOFOLLOW,
                          0o600, dir_fd=fd)
        except FileExistsError:
            info = os.stat(name, dir_fd=fd, follow_symlinks=False)
            if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_uid != os.getuid():
                raise ValueError("无效占位文件")
            flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_NOCTTY
            with os.fdopen(os.open(name, flags, dir_fd=fd), "rb") as stream:
                if not os.path.samestat(info, os.fstat(stream.fileno())):
                    raise ValueError("占位文件已改变")
                token = stream.read(64).decode("ascii")
            if not re.fullmatch(r"bot-files-v1:[0-9a-f]{32}", token):
                raise ValueError("占位文件冲突")
        else:
            token = "bot-files-v1:" + secrets.token_hex(16)
            with os.fdopen(new, "wb") as stream:
                stream.write(token.encode("ascii"))
        return dict(name=name, token=token)
    finally:
        os.close(fd)


if __name__ == "__main__":
    try:
        root, path, action = sys.argv[1:]
        if not root.startswith("/") or root == "/" or ".." in root.split("/"):
            raise ValueError("根路径无效")
        if action == "marker":
            base = os.path.expanduser("~/.orca/bots")
            if os.path.dirname(root) != base or os.path.basename(root) in ("", ".", ".."):
                raise ValueError("不是本机 Bot 主目录")
            result = marker(root)
        elif action == "tree":
            result = tree(root)
        elif action == "preview":
            result = preview(root, path)
        else:
            result = dict(error="不支持的操作")
        print(json.dumps(result, ensure_ascii=False))
    except (OSError, ValueError):
        print('{"error":"无法访问，可能已移动、没有权限或目录过深"}')
