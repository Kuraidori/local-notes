---
icon: 🧭
cover: slate-mist
tags: [architecture, engineering]
status: In Progress
owner: Design & Systems
updated: 2026-11-25
---

A clean, local-first architecture ensures notes remain fast, private, and durable for decades.

## Core Design Principles

> Simplicity is the ultimate sophistication — every UI element should earn its visual weight, and the canvas should recede when you begin to write.

1. **Plain Files as Source of Truth** — No opaque binary database. Every edit writes clean UTF-8 Markdown straight to disk.
2. **Instant Local Latency** — Reading, searching, and saving happen locally over loopback in single-digit milliseconds.
3. **Structured Block Model** — Editing operates on typed blocks (headings, paragraphs, checklists, callouts, tables, code) that round-trip deterministically to Markdown.

## System Flow

```python
# Every edit maps cleanly: DOM Block <-> Block AST <-> Standard .md file
def save_note(vault_root: Path, rel_path: str, markdown: str) -> None:
    target = resolve_in_vault(rel_path, vault_root)
    target.write_text(markdown, encoding="utf-8")
```

> [!warning] Keep External Sync Tools Friendly
> When using iCloud Drive, Dropbox, or Google Drive to sync a vault across devices, atomic writes and clean diffs prevent sync conflicts.

See also: [[Q4 Launch Checklist]] · [[Design Craft Principles]]
