# Local Notes

A minimal, Notion-inspired macOS desktop app & local web app for your local Markdown files and Obsidian vaults — zero raw Markdown syntax visible while writing, zero cloud lock-in, zero external dependencies.

## macOS App (`Local Notes.app`)

- Double-click **`Local Notes.app`** (or drag it into your **`/Applications`** folder).
- A distributable archive is also packaged as **`Local Notes-macOS.zip`**.
- To rebuild the macOS app bundle after any changes:
  ```bash
  ./macos/build-macos-app.sh
  ```

## Quick Start (Browser Mode)

```bash
chmod +x start.sh
./start.sh
```

Or run directly with Python 3:

```bash
python3 server.py --port 3847
```

Then open **http://127.0.0.1:3847** in your browser.

## Choosing Your Vault Folder

Click the **Vault Switcher** in the top-left of the sidebar (or press `⌘O`) to:
- Select **any folder on your computer** via the native Finder folder picker (`Choose Folder in Finder…`)
- Browse your local filesystem directly in the built-in folder navigator (with automatic Obsidian vault detection)
- Switch instantly between recent vaults or explore the included `sample-vault/`
