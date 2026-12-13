#!/usr/bin/env python3
"""
Local Notes — Minimal, Notion-inspired local Markdown vault web app server.
Zero external dependencies (Python 3 stdlib only). Binds strictly to 127.0.0.1.
"""

import argparse
import json
import mimetypes
import os
import platform
import re
import shutil
import subprocess
import sys
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

APP_ROOT = Path(__file__).resolve().parent
PUBLIC_DIR = APP_ROOT / "public"
SAMPLE_VAULT_DIR = APP_ROOT / "sample-vault"


def _resolve_config_file() -> Path:
    env_cfg = os.environ.get("LOCAL_NOTES_CONFIG", "").strip()
    if env_cfg:
        p = Path(os.path.expanduser(env_cfg))
        p.parent.mkdir(parents=True, exist_ok=True)
        return p
    return APP_ROOT / ".local-notes-config.json"


CONFIG_FILE = _resolve_config_file()

IGNORED_DIRS = {
    ".git",
    ".obsidian",
    ".trash",
    ".DS_Store",
    "node_modules",
    "__pycache__",
    ".vscode",
    ".idea",
}

IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".avif", ".bmp"}


def load_config() -> dict:
    default_cfg = {
        "activeVault": str(SAMPLE_VAULT_DIR),
        "recentVaults": [str(SAMPLE_VAULT_DIR)],
        "favorites": {},
    }
    if not CONFIG_FILE.exists():
        save_config(default_cfg)
        return default_cfg
    try:
        data = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
        active = data.get("activeVault")
        if not active or not Path(active).is_dir():
            data["activeVault"] = str(SAMPLE_VAULT_DIR)
        recents = [p for p in data.get("recentVaults", []) if Path(p).is_dir()]
        if str(SAMPLE_VAULT_DIR) not in recents and SAMPLE_VAULT_DIR.is_dir():
            recents.append(str(SAMPLE_VAULT_DIR))
        data["recentVaults"] = recents[:12]
        if "favorites" not in data or not isinstance(data["favorites"], dict):
            data["favorites"] = {}
        return data
    except Exception:
        return default_cfg


def save_config(cfg: dict) -> None:
    try:
        CONFIG_FILE.write_text(json.dumps(cfg, indent=2), encoding="utf-8")
    except Exception:
        pass


def get_active_vault() -> Path:
    cfg = load_config()
    vault = Path(cfg.get("activeVault", str(SAMPLE_VAULT_DIR))).resolve()
    if not vault.is_dir():
        vault = SAMPLE_VAULT_DIR.resolve()
    return vault


def resolve_in_vault(rel_path: str, vault: Path) -> Path:
    """Safely resolve a relative path strictly inside the active vault."""
    clean = rel_path.lstrip("/").replace("\\", "/")
    target = (vault / clean).resolve()
    vault_resolved = vault.resolve()
    if target != vault_resolved and vault_resolved not in target.parents:
        raise PermissionError("Path escapes active vault directory")
    return target


def extract_note_metadata(file_path: Path) -> dict:
    """Quickly parse frontmatter title/icon/tags and word count for tree/search."""
    meta = {
        "title": file_path.stem,
        "icon": "",
        "tags": [],
        "wordCount": 0,
        "excerpt": "",
    }
    try:
        text = file_path.read_text(encoding="utf-8", errors="replace")
    except Exception:
        return meta

    body = text
    # Parse YAML frontmatter if present
    if text.startswith("---\n") or text.startswith("---\r\n"):
        end_idx = text.find("\n---", 3)
        if end_idx != -1:
            fm_block = text[4:end_idx]
            body = text[end_idx + 4 :].lstrip("\r\n")
            in_tags = False
            for raw_line in fm_block.splitlines():
                line = raw_line.strip()
                if in_tags:
                    if line.startswith("- "):
                        tag = line[2:].strip().strip("'\"")
                        if tag:
                            meta["tags"].append(tag)
                        continue
                    else:
                        in_tags = False
                if ":" in line:
                    k, v = line.split(":", 1)
                    k = k.strip().lower()
                    v = v.strip().strip("'\"")
                    if k == "title" and v:
                        meta["title"] = v
                    elif k == "icon" and v:
                        meta["icon"] = v
                    elif k == "tags":
                        if v.startswith("[") and v.endswith("]"):
                            items = [
                                t.strip().strip("'\"")
                                for t in v[1:-1].split(",")
                                if t.strip()
                            ]
                            meta["tags"].extend(items)
                        elif v:
                            meta["tags"].extend([t.strip() for t in v.split(",") if t.strip()])
                        else:
                            in_tags = True

    # Strip markdown for clean excerpt & word count
    clean_lines = []
    for line in body.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("```") or stripped == "---":
            continue
        stripped = re.sub(r"^#{1,6}\s+", "", stripped)
        stripped = re.sub(r"^[-*+]\s+(\[[ xX]\]\s+)?", "", stripped)
        stripped = re.sub(r"^>\s*(\[![^\]]+\]\s*)?", "", stripped)
        stripped = re.sub(r"\[\[([^|\]]+)\|([^\]]+)\]\]", r"\2", stripped)
        stripped = re.sub(r"\[\[([^\]]+)\]\]", r"\1", stripped)
        stripped = re.sub(r"[*_`~]", "", stripped)
        if stripped:
            clean_lines.append(stripped)

    plain = " ".join(clean_lines)
    meta["wordCount"] = len(plain.split()) if plain else 0
    meta["excerpt"] = (plain[:140] + "…") if len(plain) > 140 else plain
    return meta


def build_vault_tree(vault: Path) -> tuple:
    """Walk the vault and return (tree_nodes, flat_notes)."""
    flat_notes = []

    def walk_dir(current: Path) -> list:
        entries = []
        try:
            items = sorted(
                current.iterdir(),
                key=lambda p: (not p.is_dir(), p.name.lower()),
            )
        except PermissionError:
            return entries

        for item in items:
            if item.name.startswith(".") or item.name in IGNORED_DIRS:
                continue
            rel = item.relative_to(vault).as_posix()
            if item.is_dir():
                children = walk_dir(item)
                entries.append(
                    {
                        "type": "folder",
                        "name": item.name,
                        "path": rel,
                        "children": children,
                    }
                )
            elif item.is_file() and item.suffix.lower() in {".md", ".markdown"}:
                stat = item.stat()
                meta = extract_note_metadata(item)
                node = {
                    "type": "note",
                    "name": item.name,
                    "stem": item.stem,
                    "path": rel,
                    "mtime": stat.st_mtime,
                    "size": stat.st_size,
                    **meta,
                }
                entries.append(node)
                flat_notes.append(node)
        return entries

    tree = walk_dir(vault)
    return tree, flat_notes


def strip_markdown_to_prose(text: str) -> str:
    """Strip YAML frontmatter and Markdown syntax into clean human-readable prose."""
    body = text.replace("\r\n", "\n")
    if body.startswith("---\n"):
        end_idx = body.find("\n---", 3)
        if end_idx != -1:
            body = body[end_idx + 4 :].lstrip("\n")

    # Remove line-anchored fenced code blocks completely from prose previews
    body = re.sub(r"(?m)^```[^\n]*\n[\s\S]*?^```\s*$", " ", body)
    # Remove HTML tags like <details><summary>
    body = re.sub(r"</?(?:details|summary)[^>]*>", " ", body, flags=re.IGNORECASE)

    clean_lines = []
    for raw_line in body.splitlines():
        s = raw_line.strip()
        if not s or re.match(r"^[-*_]{3,}$", s) or re.match(r"^\|?(\s*:?-{3,}:?\s*\|)+", s):
            continue
        s = re.sub(r"^#{1,6}\s+", "", s)
        s = re.sub(r"^[-*+]\s+\[[ xX]\]\s+", "", s)
        s = re.sub(r"^[-*+]\s+", "", s)
        s = re.sub(r"^\d+\.\s+", "", s)
        s = re.sub(r"^>\s*(\[![^\]]+\]\s*)?", "", s)
        s = re.sub(r"!\[[^\]]*\]\([^)]+\)", "", s)
        s = re.sub(r"!\[\[[^\]]+\]\]", "", s)
        s = re.sub(r"\[\[([^|\]]+)\|([^\]]+)\]\]", r"\2", s)
        s = re.sub(r"\[\[([^\]]+)\]\]", r"\1", s)
        s = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", s)
        s = s.replace("|", " · ")
        s = re.sub(r"[*_`~==]+", "", s)
        s = re.sub(r"\s+", " ", s).strip(" ·")
        if s:
            clean_lines.append(s)

    return " ".join(clean_lines)


def make_clean_snippet(prose: str, match_idx: int, match_len: int, radius_before: int = 42, radius_after: int = 96) -> str:
    """Slice prose cleanly along word boundaries around a match."""
    if not prose:
        return ""
    start = max(0, match_idx - radius_before)
    end = min(len(prose), match_idx + match_len + radius_after)

    if start > 0:
        space_after = prose.find(" ", start)
        if space_after != -1 and space_after < match_idx:
            start = space_after + 1
    if end < len(prose):
        space_before = prose.rfind(" ", match_idx + match_len, end)
        if space_before != -1:
            end = space_before

    chunk = prose[start:end].strip()
    prefix = "…" if start > 0 else ""
    suffix = "…" if end < len(prose) else ""
    return f"{prefix}{chunk}{suffix}"


def find_backlinks(target_rel_path: str, vault: Path) -> list:
    """Find all notes in the vault that reference target_rel_path or its stem."""
    target_path = Path(target_rel_path)
    target_stem = target_path.stem.lower()
    target_no_ext = target_path.with_suffix("").as_posix().lower()
    target_full = target_rel_path.lower()

    results = []
    for root, dirs, files in os.walk(vault):
        dirs[:] = [d for d in dirs if not d.startswith(".") and d not in IGNORED_DIRS]
        for fname in files:
            if not fname.lower().endswith((".md", ".markdown")):
                continue
            fpath = Path(root) / fname
            rel = fpath.relative_to(vault).as_posix()
            if rel == target_rel_path:
                continue
            try:
                content = fpath.read_text(encoding="utf-8", errors="replace")
            except Exception:
                continue

            matched_label = None
            # Check [[wikilinks]]
            for m in re.finditer(r"\[\[([^\]|]+)(?:\|([^\]]+))?\]\]", content):
                link_target = m.group(1).strip().lower()
                if link_target.endswith(".md"):
                    link_target = link_target[:-3]
                if link_target in {target_stem, target_no_ext}:
                    matched_label = (m.group(2) or m.group(1)).strip()
                    break

            # Check standard markdown links [label](target.md)
            if not matched_label:
                for m in re.finditer(r"\[([^\]]+)\]\(([^)]+)\)", content):
                    href = urllib.parse.unquote(m.group(2).strip()).lower()
                    if href.endswith(target_full) or Path(href).stem.lower() == target_stem:
                        matched_label = m.group(1).strip()
                        break

            if matched_label:
                meta = extract_note_metadata(fpath)
                # Prefer the specific clean line/paragraph containing the link
                snippet = ""
                for raw_line in content.splitlines():
                    if matched_label.lower() in raw_line.lower():
                        cleaned_line = strip_markdown_to_prose(raw_line)
                        if cleaned_line:
                            snippet = (
                                (cleaned_line[:145] + "…")
                                if len(cleaned_line) > 145
                                else cleaned_line
                            )
                            break
                if not snippet:
                    prose = strip_markdown_to_prose(content)
                    idx = prose.lower().find(matched_label.lower())
                    snippet = (
                        make_clean_snippet(prose, idx, len(matched_label), 44, 88)
                        if idx != -1
                        else meta["excerpt"]
                    )
                results.append(
                    {
                        "path": rel,
                        "title": meta["title"],
                        "icon": meta["icon"],
                        "snippet": snippet,
                    }
                )
    return results


def search_vault(query: str, vault: Path) -> list:
    q = query.strip().lower()
    if not q:
        return []
    matches = []
    for root, dirs, files in os.walk(vault):
        dirs[:] = [d for d in dirs if not d.startswith(".") and d not in IGNORED_DIRS]
        for fname in files:
            if not fname.lower().endswith((".md", ".markdown")):
                continue
            fpath = Path(root) / fname
            rel = fpath.relative_to(vault).as_posix()
            try:
                content = fpath.read_text(encoding="utf-8", errors="replace")
            except Exception:
                continue
            meta = extract_note_metadata(fpath)
            prose = strip_markdown_to_prose(content)
            title_lower = meta["title"].lower()
            prose_lower = prose.lower()
            tags_lower = [t.lower() for t in meta["tags"]]

            score = 0
            snippet = meta["excerpt"]
            if q == title_lower:
                score += 120
            elif title_lower.startswith(q):
                score += 90
            elif q in title_lower:
                score += 70

            if any(q in t for t in tags_lower):
                score += 45

            idx = prose_lower.find(q)
            if idx != -1:
                score += 30
                snippet = make_clean_snippet(prose, idx, len(q), 42, 92)

            if score > 0:
                matches.append(
                    {
                        "path": rel,
                        "title": meta["title"],
                        "icon": meta["icon"],
                        "tags": meta["tags"],
                        "folder": str(Path(rel).parent) if str(Path(rel).parent) != "." else "",
                        "snippet": snippet,
                        "score": score,
                        "mtime": fpath.stat().st_mtime,
                    }
                )

    matches.sort(key=lambda m: (-m["score"], -m["mtime"]))
    return matches[:30]


def count_markdown_files_shallow(directory: Path, limit: int = 250) -> int:
    """Count markdown files inside a folder (bounded for speed)."""
    count = 0
    try:
        for root, dirs, files in os.walk(directory):
            dirs[:] = [d for d in dirs if not d.startswith(".") and d not in IGNORED_DIRS]
            for f in files:
                if f.lower().endswith((".md", ".markdown")):
                    count += 1
                    if count >= limit:
                        return count
            # Only inspect 3 levels deep for fast folder browsing
            depth = len(Path(root).relative_to(directory).parts)
            if depth >= 2:
                dirs[:] = []
    except Exception:
        pass
    return count


def _safe_is_dir(p: Path) -> bool:
    try:
        return p.is_dir()
    except OSError:
        return False


def _build_places_list() -> list:
    home = Path.home()
    active = get_active_vault()
    places = [
        {"name": "Sample Vault", "path": str(SAMPLE_VAULT_DIR), "icon": "sparkles"},
    ]
    if active.resolve() != SAMPLE_VAULT_DIR.resolve() and _safe_is_dir(active):
        places.append({"name": active.name or "Active Vault", "path": str(active), "icon": "vault"})

    candidates = [
        ("Home", home, "home"),
        ("Documents", home / "Documents", "folder"),
        ("Desktop", home / "Desktop", "monitor"),
        ("Downloads", home / "Downloads", "download"),
        (
            "iCloud Drive",
            home / "Library" / "Mobile Documents" / "com~apple~CloudDocs",
            "cloud",
        ),
        (
            "Obsidian (iCloud)",
            home / "Library" / "Mobile Documents" / "iCloud~md~obsidian" / "Documents",
            "vault",
        ),
    ]
    seen = {p["path"] for p in places}
    for candidate_name, candidate_path, icon in candidates:
        cstr = str(candidate_path)
        if cstr not in seen and _safe_is_dir(candidate_path):
            # Also verify directory is readable before listing it as a shortcut
            try:
                next(candidate_path.iterdir(), None)
                places.append({"name": candidate_name, "path": cstr, "icon": icon})
                seen.add(cstr)
            except OSError:
                continue
    return places


def list_filesystem_dir(target_path_str: str) -> dict:
    """List subdirectories of any local folder so the user can choose any vault folder."""
    home = Path.home()
    places = _build_places_list()

    if not target_path_str:
        target = home if _safe_is_dir(home) else SAMPLE_VAULT_DIR
    else:
        target = Path(os.path.expanduser(target_path_str)).resolve()

    if not _safe_is_dir(target):
        raise FileNotFoundError(f"Directory not found: {target}")

    folders = []
    md_count_here = 0
    error_note = ""
    try:
        entries = sorted(target.iterdir(), key=lambda p: p.name.lower())
    except OSError as exc:
        entries = []
        error_note = f"macOS denied direct folder listing for {target.name} ({exc.strerror}). Use 'Choose Folder in Finder…' or pick another location on the left."

    for entry in entries:
        if entry.name.startswith("."):
            continue
        try:
            if entry.is_dir():
                is_obsidian = _safe_is_dir(entry / ".obsidian")
                md_preview = 0
                try:
                    for child in entry.iterdir():
                        if child.is_file() and child.suffix.lower() in {".md", ".markdown"}:
                            md_preview += 1
                            if md_preview >= 50:
                                break
                except OSError:
                    pass
                folders.append(
                    {
                        "name": entry.name,
                        "path": str(entry),
                        "isObsidian": is_obsidian,
                        "mdCount": md_preview,
                    }
                )
            elif entry.is_file() and entry.suffix.lower() in {".md", ".markdown"}:
                md_count_here += 1
        except OSError:
            continue

    parent = str(target.parent) if target.parent != target else ""
    return {
        "currentPath": str(target),
        "parentPath": parent,
        "name": target.name or str(target),
        "isObsidian": _safe_is_dir(target / ".obsidian"),
        "mdCountHere": md_count_here,
        "folders": folders,
        "places": places,
        "errorNote": error_note,
    }


def pick_folder_native() -> str:
    """Open the native OS folder chooser dialog and return the chosen path, or '' if cancelled."""
    sys_name = platform.system()
    if sys_name == "Darwin":
        script = 'POSIX path of (choose folder with prompt "Select your Local Notes vault folder")'
        proc = subprocess.run(
            ["osascript", "-e", script],
            capture_output=True,
            text=True,
            timeout=120,
        )
        if proc.returncode != 0:
            return ""
        return proc.stdout.strip().rstrip("/")
    elif sys_name == "Linux":
        if shutil.which("zenity"):
            proc = subprocess.run(
                ["zenity", "--file-selection", "--directory", "--title=Select Vault Folder"],
                capture_output=True,
                text=True,
                timeout=120,
            )
            return proc.stdout.strip() if proc.returncode == 0 else ""
    elif sys_name == "Windows":
        ps = (
            "Add-Type -AssemblyName System.Windows.Forms;"
            "$f = New-Object System.Windows.Forms.FolderBrowserDialog;"
            "$f.Description = 'Select your Local Notes vault folder';"
            "if ($f.ShowDialog() -eq 'OK') { Write-Output $f.SelectedPath }"
        )
        proc = subprocess.run(["powershell", "-Command", ps], capture_output=True, text=True, timeout=120)
        return proc.stdout.strip() if proc.returncode == 0 else ""
    raise RuntimeError("Native folder dialog is not supported on this platform")


def move_to_trash(target: Path) -> None:
    """Safely move deleted files/folders to macOS Trash instead of permanent unlink."""
    if platform.system() == "Darwin":
        trash_dir = Path.home() / ".Trash"
        if trash_dir.is_dir():
            dest = trash_dir / target.name
            if dest.exists():
                stem = target.stem
                suffix = target.suffix
                dest = trash_dir / f"{stem}-{int(time.time())}{suffix}"
            shutil.move(str(target), str(dest))
            return
    if target.is_dir():
        shutil.rmtree(target)
    else:
        target.unlink()


def sanitize_filename(name: str) -> str:
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "", name).strip()
    cleaned = re.sub(r"\s+", " ", cleaned)
    return cleaned or "Untitled"


class LocalNotesHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args) -> None:
        # Keep terminal logs clean
        pass

    def _send_json(self, payload: dict, status: int = 200) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        if length == 0:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def _serve_static(self, url_path: str) -> None:
        clean = url_path.lstrip("/")
        if not clean or clean == "":
            clean = "index.html"
        file_path = (PUBLIC_DIR / clean).resolve()
        if PUBLIC_DIR.resolve() not in file_path.parents and file_path != PUBLIC_DIR.resolve():
            self.send_error(403, "Forbidden")
            return
        if not file_path.is_file():
            # SPA fallback to index.html
            file_path = PUBLIC_DIR / "index.html"
        mime, _ = mimetypes.guess_type(str(file_path))
        if file_path.suffix == ".js":
            mime = "application/javascript; charset=utf-8"
        elif file_path.suffix == ".css":
            mime = "text/css; charset=utf-8"
        elif file_path.suffix == ".html":
            mime = "text/html; charset=utf-8"
        elif not mime:
            mime = "application/octet-stream"
        data = file_path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    def _serve_vault_asset(self, rel_path: str) -> None:
        vault = get_active_vault()
        try:
            target = resolve_in_vault(rel_path, vault)
        except PermissionError:
            self.send_error(403, "Forbidden")
            return

        # Obsidian-style attachment lookup by filename if exact path doesn't exist
        if not target.is_file():
            wanted_name = Path(rel_path).name.lower()
            found = None
            for root, dirs, files in os.walk(vault):
                dirs[:] = [d for d in dirs if not d.startswith(".") and d not in IGNORED_DIRS]
                for f in files:
                    if f.lower() == wanted_name:
                        found = Path(root) / f
                        break
                if found:
                    break
            if not found:
                self.send_error(404, "Asset not found")
                return
            target = found

        mime, _ = mimetypes.guess_type(str(target))
        data = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mime or "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "private, max-age=60")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        try:
            if path == "/api/config":
                cfg = load_config()
                vault = get_active_vault()
                self._send_json(
                    {
                        "activeVault": str(vault),
                        "vaultName": vault.name or str(vault),
                        "isSampleVault": vault.resolve() == SAMPLE_VAULT_DIR.resolve(),
                        "isObsidianVault": (vault / ".obsidian").is_dir(),
                        "recentVaults": [
                            {
                                "path": p,
                                "name": Path(p).name or p,
                                "isSample": Path(p).resolve() == SAMPLE_VAULT_DIR.resolve(),
                                "isObsidian": (Path(p) / ".obsidian").is_dir(),
                            }
                            for p in cfg.get("recentVaults", [])
                            if Path(p).is_dir()
                        ],
                        "favorites": cfg.get("favorites", {}).get(str(vault), []),
                        "platform": platform.system(),
                        "homeDir": str(Path.home()),
                        "sampleVaultPath": str(SAMPLE_VAULT_DIR),
                    }
                )
                return

            if path == "/api/vault/tree":
                vault = get_active_vault()
                tree, notes = build_vault_tree(vault)
                cfg = load_config()
                self._send_json(
                    {
                        "vaultPath": str(vault),
                        "vaultName": vault.name or str(vault),
                        "isSampleVault": vault.resolve() == SAMPLE_VAULT_DIR.resolve(),
                        "isObsidianVault": (vault / ".obsidian").is_dir(),
                        "tree": tree,
                        "noteCount": len(notes),
                        "favorites": cfg.get("favorites", {}).get(str(vault), []),
                    }
                )
                return

            if path == "/api/vault/note":
                rel = qs.get("path", [""])[0]
                if not rel:
                    self._send_json({"error": "Missing path"}, 400)
                    return
                vault = get_active_vault()
                target = resolve_in_vault(rel, vault)
                if not target.is_file():
                    self._send_json({"error": "Note not found"}, 404)
                    return
                content = target.read_text(encoding="utf-8", errors="replace")
                stat = target.stat()
                backlinks = find_backlinks(rel, vault)
                self._send_json(
                    {
                        "path": rel,
                        "name": target.name,
                        "stem": target.stem,
                        "content": content,
                        "mtime": stat.st_mtime,
                        "size": stat.st_size,
                        "backlinks": backlinks,
                    }
                )
                return

            if path == "/api/vault/search":
                q = qs.get("q", [""])[0]
                vault = get_active_vault()
                self._send_json({"results": search_vault(q, vault)})
                return

            if path == "/api/vault/backlinks":
                rel = qs.get("path", [""])[0]
                vault = get_active_vault()
                self._send_json({"backlinks": find_backlinks(rel, vault)})
                return

            if path == "/api/vault/asset":
                rel = qs.get("path", [""])[0]
                self._serve_vault_asset(rel)
                return

            if path == "/api/fs/list":
                target = qs.get("path", [""])[0]
                self._send_json(list_filesystem_dir(target))
                return

            self._serve_static(path)
        except PermissionError as e:
            self._send_json({"error": str(e)}, 403)
        except FileNotFoundError as e:
            self._send_json({"error": str(e)}, 404)
        except Exception as e:
            self._send_json({"error": str(e)}, 500)

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        try:
            body = self._read_json()

            if path == "/api/vault/open":
                raw_path = body.get("path", "").strip()
                if not raw_path:
                    self._send_json({"error": "Path is required"}, 400)
                    return
                target = Path(os.path.expanduser(raw_path)).resolve()
                if not target.exists() or not target.is_dir():
                    self._send_json({"error": f"Folder does not exist: {target}"}, 404)
                    return
                cfg = load_config()
                cfg["activeVault"] = str(target)
                recents = [p for p in cfg.get("recentVaults", []) if p != str(target) and Path(p).is_dir()]
                recents.insert(0, str(target))
                cfg["recentVaults"] = recents[:12]
                save_config(cfg)
                tree, notes = build_vault_tree(target)
                self._send_json(
                    {
                        "vaultPath": str(target),
                        "vaultName": target.name or str(target),
                        "isSampleVault": target == SAMPLE_VAULT_DIR.resolve(),
                        "isObsidianVault": (target / ".obsidian").is_dir(),
                        "tree": tree,
                        "noteCount": len(notes),
                        "favorites": cfg.get("favorites", {}).get(str(target), []),
                    }
                )
                return

            if path == "/api/vault/pick-native":
                chosen = pick_folder_native()
                if not chosen:
                    self._send_json({"cancelled": True})
                    return
                target = Path(chosen).resolve()
                cfg = load_config()
                cfg["activeVault"] = str(target)
                recents = [p for p in cfg.get("recentVaults", []) if p != str(target) and Path(p).is_dir()]
                recents.insert(0, str(target))
                cfg["recentVaults"] = recents[:12]
                save_config(cfg)
                tree, notes = build_vault_tree(target)
                self._send_json(
                    {
                        "cancelled": False,
                        "vaultPath": str(target),
                        "vaultName": target.name or str(target),
                        "isSampleVault": target == SAMPLE_VAULT_DIR.resolve(),
                        "isObsidianVault": (target / ".obsidian").is_dir(),
                        "tree": tree,
                        "noteCount": len(notes),
                        "favorites": cfg.get("favorites", {}).get(str(target), []),
                    }
                )
                return

            if path == "/api/vault/note":
                vault = get_active_vault()
                folder = body.get("folder", "").strip()
                title = sanitize_filename(body.get("title", "Untitled"))
                content = body.get("content", "")
                parent_dir = resolve_in_vault(folder, vault) if folder else vault
                parent_dir.mkdir(parents=True, exist_ok=True)
                candidate = parent_dir / f"{title}.md"
                counter = 2
                while candidate.exists():
                    candidate = parent_dir / f"{title} {counter}.md"
                    counter += 1
                candidate.write_text(content, encoding="utf-8")
                rel = candidate.relative_to(vault).as_posix()
                self._send_json(
                    {
                        "path": rel,
                        "name": candidate.name,
                        "stem": candidate.stem,
                        "mtime": candidate.stat().st_mtime,
                    },
                    201,
                )
                return

            if path == "/api/vault/folder":
                vault = get_active_vault()
                parent = body.get("parent", "").strip()
                name = sanitize_filename(body.get("name", "New Folder"))
                parent_dir = resolve_in_vault(parent, vault) if parent else vault
                candidate = parent_dir / name
                counter = 2
                while candidate.exists():
                    candidate = parent_dir / f"{name} {counter}"
                    counter += 1
                candidate.mkdir(parents=True, exist_ok=True)
                self._send_json(
                    {
                        "path": candidate.relative_to(vault).as_posix(),
                        "name": candidate.name,
                    },
                    201,
                )
                return

            if path == "/api/vault/rename":
                vault = get_active_vault()
                old_rel = body.get("oldPath", "").strip()
                new_rel = body.get("newPath", "").strip()
                if not old_rel or not new_rel:
                    self._send_json({"error": "oldPath and newPath are required"}, 400)
                    return
                src = resolve_in_vault(old_rel, vault)
                dst = resolve_in_vault(new_rel, vault)
                if not src.exists():
                    self._send_json({"error": "Source item not found"}, 404)
                    return
                if src == dst:
                    self._send_json({"path": new_rel, "name": dst.name})
                    return
                if dst.exists():
                    self._send_json({"error": "An item with that name already exists"}, 409)
                    return
                dst.parent.mkdir(parents=True, exist_ok=True)
                src.rename(dst)
                # Update favorites reference if present
                cfg = load_config()
                vkey = str(vault)
                favs = cfg.get("favorites", {}).get(vkey, [])
                if old_rel in favs:
                    cfg["favorites"][vkey] = [new_rel if f == old_rel else f for f in favs]
                    save_config(cfg)
                self._send_json(
                    {
                        "path": dst.relative_to(vault).as_posix(),
                        "name": dst.name,
                        "stem": dst.stem,
                    }
                )
                return

            if path == "/api/vault/duplicate":
                vault = get_active_vault()
                rel = body.get("path", "").strip()
                src = resolve_in_vault(rel, vault)
                if not src.is_file():
                    self._send_json({"error": "Note not found"}, 404)
                    return
                base = src.stem
                candidate = src.parent / f"{base} Copy{src.suffix}"
                counter = 2
                while candidate.exists():
                    candidate = src.parent / f"{base} Copy {counter}{src.suffix}"
                    counter += 1
                shutil.copy2(src, candidate)
                self._send_json(
                    {
                        "path": candidate.relative_to(vault).as_posix(),
                        "name": candidate.name,
                        "stem": candidate.stem,
                    },
                    201,
                )
                return

            if path == "/api/vault/favorite":
                vault = get_active_vault()
                rel = body.get("path", "").strip()
                cfg = load_config()
                vkey = str(vault)
                favs = list(cfg.get("favorites", {}).get(vkey, []))
                if rel in favs:
                    favs.remove(rel)
                    is_fav = False
                else:
                    favs.append(rel)
                    is_fav = True
                cfg.setdefault("favorites", {})[vkey] = favs
                save_config(cfg)
                self._send_json({"favorite": is_fav, "favorites": favs})
                return

            if path == "/api/vault/reveal":
                vault = get_active_vault()
                rel = body.get("path", "").strip()
                target = resolve_in_vault(rel, vault) if rel else vault
                if platform.system() == "Darwin":
                    if target.is_file():
                        subprocess.Popen(["open", "-R", str(target)])
                    else:
                        subprocess.Popen(["open", str(target)])
                self._send_json({"ok": True})
                return

            self._send_json({"error": "Not found"}, 404)
        except PermissionError as e:
            self._send_json({"error": str(e)}, 403)
        except FileNotFoundError as e:
            self._send_json({"error": str(e)}, 404)
        except Exception as e:
            self._send_json({"error": str(e)}, 500)

    def do_PUT(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path != "/api/vault/note":
            self._send_json({"error": "Not found"}, 404)
            return
        try:
            body = self._read_json()
            rel = body.get("path", "").strip()
            content = body.get("content", "")
            vault = get_active_vault()
            target = resolve_in_vault(rel, vault)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(content, encoding="utf-8")
            stat = target.stat()
            self._send_json({"ok": True, "path": rel, "mtime": stat.st_mtime})
        except PermissionError as e:
            self._send_json({"error": str(e)}, 403)
        except Exception as e:
            self._send_json({"error": str(e)}, 500)

    def do_DELETE(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(parsed.query)
        if parsed.path != "/api/vault/item":
            self._send_json({"error": "Not found"}, 404)
            return
        try:
            rel = qs.get("path", [""])[0]
            if not rel:
                self._send_json({"error": "Missing path"}, 400)
                return
            vault = get_active_vault()
            target = resolve_in_vault(rel, vault)
            if target == vault:
                self._send_json({"error": "Cannot delete vault root"}, 400)
                return
            if not target.exists():
                self._send_json({"error": "Item not found"}, 404)
                return
            move_to_trash(target)
            # Clean from favorites
            cfg = load_config()
            vkey = str(vault)
            favs = cfg.get("favorites", {}).get(vkey, [])
            if favs:
                cfg["favorites"][vkey] = [
                    f for f in favs if f != rel and not f.startswith(rel + "/")
                ]
                save_config(cfg)
            self._send_json({"ok": True})
        except PermissionError as e:
            self._send_json({"error": str(e)}, 403)
        except Exception as e:
            self._send_json({"error": str(e)}, 500)


def main() -> None:
    parser = argparse.ArgumentParser(description="Local Notes — Local Markdown Vault Web App")
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", "3847")))
    parser.add_argument("--host", default="127.0.0.1")
    args = parser.parse_args()

    SAMPLE_VAULT_DIR.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer((args.host, args.port), LocalNotesHandler)
    actual_port = server.server_address[1]
    url = f"http://{args.host}:{actual_port}"
    print(f"READY {url}")
    print(f"Local Notes running at {url}")
    print(f"Active vault: {get_active_vault()}")
    sys.stdout.flush()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down Local Notes...")
        server.server_close()


if __name__ == "__main__":
    main()
