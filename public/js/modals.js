/**
 * Local Notes — Modals & Popovers
 * - Vault Folder Picker (Native OS Finder dialog + Interactive Local Folder Browser)
 * - Command Palette (⌘K full-text search & quick actions)
 * - Page Style Popover (Font, Size, Width, Export, Actions)
 * - Icon & Cover Pickers
 * - Vault Switcher Dropdown
 */

import { api } from "./api.js";
import { icons } from "./icons.js";

export const COVER_PRESETS = [
  { id: "warm-sand", label: "Warm Sand" },
  { id: "slate-mist", label: "Slate Mist" },
  { id: "sage-editorial", label: "Sage Editorial" },
  { id: "dusk-rose", label: "Dusk Rose" },
  { id: "terracotta-glow", label: "Terracotta" },
  { id: "nordic-fog", label: "Nordic Fog" },
  { id: "linen-grid", label: "Linen Grid" },
  { id: "obsidian-ink", label: "Obsidian Ink" },
];

const EMOJI_PRESETS = [
  "✨", "📝", "📚", "🧭", "🎨", "🌱", "⚡", "💡",
  "📂", "🗂️", "🔖", "📌", "✅", "🎯", "🧠", "🔬",
  "🛠️", "⚙️", "💻", "⌨️", "📐", "🗺️", "🏔️", "🌿",
  "☕", "🌙", "☀️", "🔥", "💎", "🎵", "📷", "🏛️",
];

/* ==========================================================================
   1. Vault Folder Picker Modal
   ========================================================================== */
export class VaultPickerModal {
  constructor({ modal, onVaultOpened, showToast }) {
    this.modal = modal;
    this.onVaultOpened = onVaultOpened;
    this.showToast = showToast;

    this.pathInput = modal.querySelector("#vault-path-input");
    this.placesEl = modal.querySelector("#fs-places");
    this.folderListEl = modal.querySelector("#fs-folder-list");
    this.currentPathEl = modal.querySelector("#fs-current-path");
    this.mdBadgeEl = modal.querySelector("#fs-md-badge");
    this.selectionHintEl = modal.querySelector("#fs-selection-hint");
    this.confirmBtn = modal.querySelector("#btn-confirm-vault-folder");
    this.upBtn = modal.querySelector("#btn-fs-up");
    this.nativeBtn = modal.querySelector("#btn-native-folder-pick");

    this.currentBrowsePath = "";
    this.selectedFolderPath = "";
    this.parentPath = "";

    this._init();
  }

  _init() {
    this.modal.querySelector("#btn-close-vault-modal").innerHTML = icons.x;
    this.modal.querySelector("#native-pick-icon").innerHTML = icons.folderOpen;
    this.upBtn.innerHTML = icons.arrowUp;

    this.modal.querySelector("#btn-close-vault-modal").addEventListener("click", () => this.close());
    this.modal.querySelector("#btn-cancel-vault-modal").addEventListener("click", () => this.close());
    this.modal.addEventListener("click", (e) => {
      if (e.target === this.modal) this.close();
    });

    // Native OS Finder Picker (uses Cocoa NSOpenPanel inside Local Notes.app, osascript in browser)
    this.nativeBtn.addEventListener("click", async () => {
      this.nativeBtn.disabled = true;
      try {
        if (window.webkit?.messageHandlers?.nativeApp) {
          const chosenPath = await new Promise((resolve) => {
            window.__onNativeFolderPicked = (p) => {
              delete window.__onNativeFolderPicked;
              resolve(p || "");
            };
            window.webkit.messageHandlers.nativeApp.postMessage({ action: "pickFolder" });
          });
          if (chosenPath) {
            const res = await api.openVault(chosenPath);
            this.close();
            this.onVaultOpened(res);
            this.showToast(`Opened vault "${res.vaultName}"`);
          }
          return;
        }
        const res = await api.pickNativeFolder();
        if (!res.cancelled) {
          this.close();
          this.onVaultOpened(res);
          this.showToast(`Opened vault "${res.vaultName}"`);
        }
      } catch (err) {
        this.showToast(err.message || "Could not open native picker — use the folder browser below");
      } finally {
        this.nativeBtn.disabled = false;
      }
    });

    // Direct path input
    const goPath = () => {
      const p = this.pathInput.value.trim();
      if (p) this.browse(p);
    };
    this.modal.querySelector("#btn-path-go").addEventListener("click", goPath);
    this.pathInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") goPath();
    });

    // Up one level
    this.upBtn.addEventListener("click", () => {
      if (this.parentPath) this.browse(this.parentPath);
    });

    // Confirm Open Vault
    this.confirmBtn.addEventListener("click", async () => {
      const target = this.selectedFolderPath || this.currentBrowsePath;
      if (!target) return;
      this.confirmBtn.disabled = true;
      try {
        const res = await api.openVault(target);
        this.close();
        this.onVaultOpened(res);
        this.showToast(`Opened vault "${res.vaultName}"`);
      } catch (err) {
        this.showToast(err.message || "Could not open folder");
      } finally {
        this.confirmBtn.disabled = false;
      }
    });
  }

  async open(initialPath = "") {
    this.modal.classList.remove("hidden");
    this.selectedFolderPath = "";
    await this.browse(initialPath);
  }

  close() {
    this.modal.classList.add("hidden");
  }

  async browse(dirPath = "") {
    this.folderListEl.innerHTML = `<div class="tree-empty-hint">Loading folders…</div>`;
    try {
      const data = await api.listFs(dirPath);
      this.currentBrowsePath = data.currentPath;
      this.selectedFolderPath = "";
      this.parentPath = data.parentPath;
      this.pathInput.value = data.currentPath;
      this.currentPathEl.textContent = data.currentPath;
      this.upBtn.disabled = !data.parentPath;

      if (data.mdCountHere > 0 || data.isObsidian) {
        this.mdBadgeEl.classList.remove("hidden");
        this.mdBadgeEl.textContent = data.isObsidian
          ? `Obsidian Vault · ${data.mdCountHere} md`
          : `${data.mdCountHere} markdown ${data.mdCountHere === 1 ? "file" : "files"}`;
      } else {
        this.mdBadgeEl.classList.add("hidden");
      }

      this._renderPlaces(data.places || []);
      if (data.errorNote) {
        this.folderListEl.innerHTML = `<div class="fs-notice">${data.errorNote}</div>`;
      } else {
        this._renderFolders(data.folders || []);
      }
      this._updateConfirmLabel();
    } catch (err) {
      this.folderListEl.innerHTML = `<div class="fs-notice">${err.message}</div>`;
    }
  }

  _renderPlaces(places) {
    const placeIcons = {
      sparkles: icons.sparkles,
      home: icons.home,
      folder: icons.folder,
      monitor: icons.monitor,
      download: icons.download,
      cloud: icons.cloud,
      vault: icons.folderOpen,
    };
    this.placesEl.innerHTML = `<div class="menu-section-label">Locations</div>`;
    places.forEach((p) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `fs-place-btn ${this.currentBrowsePath === p.path ? "is-active" : ""}`;
      btn.innerHTML = `${placeIcons[p.icon] || icons.folder}<span>${p.name}</span>`;
      btn.addEventListener("click", () => this.browse(p.path));
      this.placesEl.appendChild(btn);
    });
  }

  _renderFolders(folders) {
    this.folderListEl.innerHTML = "";
    if (!folders.length) {
      this.folderListEl.innerHTML = `<div class="tree-empty-hint">No subfolders here. Click "Open This Folder as Vault" to use this directory.</div>`;
      return;
    }

    folders.forEach((f) => {
      const row = document.createElement("div");
      row.className = "fs-folder-row";
      row.innerHTML = `
        ${icons.folder}
        <span class="fs-folder-name">${f.name}</span>
        ${f.isObsidian ? `<span class="fs-obsidian-tag">Obsidian</span>` : ""}
        ${f.mdCount > 0 ? `<span class="fs-count-tag">${f.mdCount}${f.mdCount >= 50 ? "+" : ""} md</span>` : ""}
      `;
      row.addEventListener("click", () => {
        this.folderListEl.querySelectorAll(".is-selected").forEach((el) => el.classList.remove("is-selected"));
        row.classList.add("is-selected");
        this.selectedFolderPath = f.path;
        this._updateConfirmLabel(f.name);
      });
      row.addEventListener("dblclick", () => {
        this.browse(f.path);
      });
      this.folderListEl.appendChild(row);
    });
  }

  _updateConfirmLabel(selectedName = "") {
    if (selectedName) {
      this.confirmBtn.textContent = `Open "${selectedName}" as Vault`;
      this.selectionHintEl.textContent = `Double-click "${selectedName}" to look inside, or open it directly.`;
    } else {
      const base = this.currentBrowsePath.split("/").filter(Boolean).pop() || this.currentBrowsePath;
      this.confirmBtn.textContent = `Open "${base}" as Vault`;
      this.selectionHintEl.textContent = `Double-click a folder to browse inside, or open the current folder.`;
    }
  }
}

/* ==========================================================================
   2. Command Palette (⌘K)
   ========================================================================== */
export class CommandPalette {
  constructor({ modal, getAllNotes, onSelectNote, onAction }) {
    this.modal = modal;
    this.getAllNotes = getAllNotes;
    this.onSelectNote = onSelectNote;
    this.onAction = onAction;

    this.input = modal.querySelector("#command-input");
    this.resultsEl = modal.querySelector("#command-results");
    this.items = [];
    this.selectedIdx = 0;
    this.searchTimer = null;

    this._init();
  }

  _init() {
    this.modal.querySelector("#command-search-icon").innerHTML = icons.search;
    this.modal.addEventListener("click", (e) => {
      if (e.target === this.modal) this.close();
    });

    this.input.addEventListener("input", () => {
      clearTimeout(this.searchTimer);
      this.searchTimer = setTimeout(() => this._query(this.input.value), 90);
    });

    this.input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        this.selectedIdx = (this.selectedIdx + 1) % Math.max(this.items.length, 1);
        this._highlightSelected();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        this.selectedIdx = (this.selectedIdx - 1 + Math.max(this.items.length, 1)) % Math.max(this.items.length, 1);
        this._highlightSelected();
      } else if (e.key === "Enter" && this.items[this.selectedIdx]) {
        e.preventDefault();
        this._execute(this.items[this.selectedIdx]);
      } else if (e.key === "Escape") {
        e.preventDefault();
        this.close();
      }
    });
  }

  open() {
    this.modal.classList.remove("hidden");
    this.input.value = "";
    this.selectedIdx = 0;
    this._query("");
    setTimeout(() => this.input.focus(), 10);
  }

  close() {
    this.modal.classList.add("hidden");
  }

  async _query(raw) {
    const q = raw.trim();
    const quickActions = [
      { kind: "action", id: "new-note", title: "Create new page", icon: icons.filePlus, desc: "Add a fresh Markdown note in this vault" },
      { kind: "action", id: "open-vault", title: "Choose vault folder…", icon: icons.folderOpen, desc: "Switch to any Markdown or Obsidian folder on your computer" },
      { kind: "action", id: "toggle-theme", title: "Toggle Light / Dark theme", icon: icons.moon, desc: "Switch between warm paper and dark charcoal" },
      { kind: "action", id: "toggle-width", title: "Toggle Full Width layout", icon: icons.sliders, desc: "Expand or center the writing column" },
    ];

    let noteItems = [];
    if (!q) {
      const notes = [...this.getAllNotes()].sort((a, b) => (b.mtime || 0) - (a.mtime || 0)).slice(0, 8);
      noteItems = notes.map((n) => ({
        kind: "note",
        path: n.path,
        title: n.title || n.stem,
        icon: n.icon || icons.fileText,
        folder: n.path.includes("/") ? n.path.slice(0, n.path.lastIndexOf("/")) : "",
        snippet: n.excerpt || "",
      }));
    } else {
      try {
        const res = await api.search(q);
        noteItems = (res.results || []).map((r) => ({
          kind: "note",
          path: r.path,
          title: r.title,
          icon: r.icon || icons.fileText,
          folder: r.folder,
          snippet: r.snippet,
        }));
      } catch {
        noteItems = [];
      }
    }

    const filteredActions = q
      ? quickActions.filter((a) => a.title.toLowerCase().includes(q.toLowerCase()))
      : quickActions;

    this.items = [...noteItems, ...filteredActions];
    this.selectedIdx = 0;
    this._render(noteItems.length, filteredActions.length, q);
  }

  _render(noteCount, actionCount, q) {
    this.resultsEl.innerHTML = "";
    this.lastQuery = q;
    if (!this.items.length) {
      this.resultsEl.innerHTML = `<div class="tree-empty-hint" style="padding:18px 12px;">No matching notes found for "${this._esc(q)}".</div>`;
      return;
    }

    let globalIdx = 0;
    if (noteCount > 0) {
      const lbl = document.createElement("div");
      lbl.className = "menu-section-label";
      lbl.textContent = q ? "Matching Pages" : "Recent Pages";
      this.resultsEl.appendChild(lbl);

      for (let i = 0; i < noteCount; i++) {
        this._appendItem(this.items[globalIdx], globalIdx);
        globalIdx++;
      }
    }
    if (actionCount > 0) {
      const lbl = document.createElement("div");
      lbl.className = "menu-section-label";
      lbl.textContent = "Actions";
      this.resultsEl.appendChild(lbl);

      for (let i = 0; i < actionCount; i++) {
        this._appendItem(this.items[globalIdx], globalIdx);
        globalIdx++;
      }
    }
  }

  _esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  _highlightText(text, query) {
    const safe = this._esc(text);
    const q = (query || "").trim();
    if (!q) return safe;
    const escapedQ = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return safe.replace(new RegExp(`(${escapedQ})`, "gi"), `<mark class="search-hl">$1</mark>`);
  }

  _appendItem(item, idx) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `cmd-item ${idx === this.selectedIdx ? "is-selected" : ""}`;
    btn.dataset.idx = String(idx);
    const titleHtml = this._highlightText(item.title, this.lastQuery);
    const snippetHtml = this._highlightText(item.snippet || item.desc || "", this.lastQuery);
    btn.innerHTML = `
      <span class="cmd-item-icon">${item.icon}</span>
      <span class="cmd-item-body">
        <span class="cmd-item-top">
          <span class="cmd-item-title">${titleHtml}</span>
          ${item.folder ? `<span class="cmd-item-folder">${this._esc(item.folder)}</span>` : ""}
        </span>
        ${snippetHtml ? `<div class="cmd-item-snippet">${snippetHtml}</div>` : ""}
      </span>
    `;
    btn.addEventListener("click", () => this._execute(item));
    btn.addEventListener("mouseenter", () => {
      this.selectedIdx = idx;
      this._highlightSelected();
    });
    this.resultsEl.appendChild(btn);
  }

  _highlightSelected() {
    this.resultsEl.querySelectorAll(".cmd-item").forEach((el) => {
      const active = Number(el.dataset.idx) === this.selectedIdx;
      el.classList.toggle("is-selected", active);
      if (active) el.scrollIntoView({ block: "nearest" });
    });
  }

  _execute(item) {
    this.close();
    if (item.kind === "note") {
      this.onSelectNote(item.path);
    } else {
      this.onAction(item.id);
    }
  }
}

/* ==========================================================================
   3. Popovers (Page Style, Vault Switcher Dropdown, Icon/Cover Pickers)
   ========================================================================== */
export function openPageOptionsPopover(popover, anchorBtn, prefs, callbacks) {
  popover.innerHTML = `
    <div class="menu-section-label" style="padding-top:2px;">Typography</div>
    <div class="font-selector-grid">
      <button type="button" class="font-option-btn ${prefs.font === "sans" ? "is-active" : ""}" data-font="sans">
        <span class="font-option-sample" style="font-family:var(--font-sans)">Ag</span>
        <span class="font-option-label">Default</span>
      </button>
      <button type="button" class="font-option-btn ${prefs.font === "serif" ? "is-active" : ""}" data-font="serif">
        <span class="font-option-sample" style="font-family:var(--font-serif)">Ag</span>
        <span class="font-option-label">Serif</span>
      </button>
      <button type="button" class="font-option-btn ${prefs.font === "mono" ? "is-active" : ""}" data-font="mono">
        <span class="font-option-sample" style="font-family:var(--font-mono)">Ag</span>
        <span class="font-option-label">Mono</span>
      </button>
    </div>

    <button type="button" class="toggle-row ${prefs.size === "small" ? "is-on" : ""}" data-toggle="size">
      <span>Small text</span>
      <span class="switch-track"></span>
    </button>
    <button type="button" class="toggle-row ${prefs.width === "full" ? "is-on" : ""}" data-toggle="width">
      <span>Full width</span>
      <span class="switch-track"></span>
    </button>

    <div class="menu-divider"></div>

    <button type="button" class="menu-item" data-act="copy-md">
      <span class="menu-icon-sm">${icons.copy}</span><span>Copy raw Markdown</span>
    </button>
    <button type="button" class="menu-item" data-act="duplicate">
      <span class="menu-icon-sm">${icons.filePlus}</span><span>Duplicate page</span>
    </button>
    <button type="button" class="menu-item" data-act="reveal">
      <span class="menu-icon-sm">${icons.externalLink}</span><span>Reveal .md in Finder</span>
    </button>
    <div class="menu-divider"></div>
    <button type="button" class="menu-item is-danger" data-act="delete">
      <span class="menu-icon-sm">${icons.trash}</span><span>Move page to Trash</span>
    </button>
  `;

  popover.querySelectorAll("[data-font]").forEach((btn) => {
    btn.addEventListener("click", () => {
      callbacks.onSetFont(btn.dataset.font);
      openPageOptionsPopover(popover, anchorBtn, { ...prefs, font: btn.dataset.font }, callbacks);
    });
  });
  popover.querySelector('[data-toggle="size"]').addEventListener("click", () => {
    const next = prefs.size === "small" ? "normal" : "small";
    callbacks.onSetSize(next);
    openPageOptionsPopover(popover, anchorBtn, { ...prefs, size: next }, callbacks);
  });
  popover.querySelector('[data-toggle="width"]').addEventListener("click", () => {
    const next = prefs.width === "full" ? "normal" : "full";
    callbacks.onSetWidth(next);
    openPageOptionsPopover(popover, anchorBtn, { ...prefs, width: next }, callbacks);
  });
  popover.querySelectorAll("[data-act]").forEach((btn) => {
    btn.addEventListener("click", () => {
      popover.classList.add("hidden");
      callbacks.onAction(btn.dataset.act);
    });
  });

  const rect = anchorBtn.getBoundingClientRect();
  popover.classList.remove("hidden");
  const pRect = popover.getBoundingClientRect();
  popover.style.left = `${Math.max(12, rect.right - pRect.width)}px`;
  popover.style.top = `${rect.bottom + 6}px`;
}

export function openVaultDropdown(dropdown, anchorBtn, config, callbacks) {
  dropdown.innerHTML = `
    <div class="vault-dd-current">
      <div class="vault-dd-label">Active Vault Folder</div>
      <div class="vault-dd-path">${config.activeVault}</div>
    </div>
    <div class="menu-section-label">Recent Vaults</div>
    <div id="vault-recents-wrap"></div>
    <div class="menu-divider"></div>
    <button type="button" class="menu-item" id="dd-choose-folder">
      <span class="menu-icon-sm">${icons.folderOpen}</span>
      <span>Choose another folder…</span>
    </button>
    <button type="button" class="menu-item" id="dd-reveal-folder">
      <span class="menu-icon-sm">${icons.externalLink}</span>
      <span>Open vault in Finder</span>
    </button>
  `;

  const recWrap = dropdown.querySelector("#vault-recents-wrap");
  (config.recentVaults || []).forEach((v) => {
    const isActive = v.path === config.activeVault;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `vault-recent-item ${isActive ? "is-active" : ""}`;
    btn.innerHTML = `
      <span class="menu-icon-sm">${isActive ? icons.check : icons.folder}</span>
      <span class="vault-recent-info">
        <span class="vault-recent-name">
          <span>${v.name}</span>
          ${v.isSample ? `<span class="pill-mini">Sample</span>` : ""}
          ${v.isObsidian ? `<span class="pill-mini">Obsidian</span>` : ""}
        </span>
        <div class="vault-recent-path">${v.path}</div>
      </span>
    `;
    btn.addEventListener("click", () => {
      dropdown.classList.add("hidden");
      if (!isActive) callbacks.onSwitchVault(v.path);
    });
    recWrap.appendChild(btn);
  });

  dropdown.querySelector("#dd-choose-folder").addEventListener("click", () => {
    dropdown.classList.add("hidden");
    callbacks.onOpenPicker();
  });
  dropdown.querySelector("#dd-reveal-folder").addEventListener("click", () => {
    dropdown.classList.add("hidden");
    callbacks.onRevealVault();
  });

  const rect = anchorBtn.getBoundingClientRect();
  dropdown.classList.remove("hidden");
  dropdown.style.left = `${rect.left}px`;
  dropdown.style.top = `${rect.bottom + 6}px`;
}

export function openIconPicker(popover, anchorBtn, onSelect, onRemove) {
  popover.innerHTML = `
    <div class="picker-header">
      <span class="picker-title">Choose Icon</span>
      <button type="button" class="subtle-inline-btn" id="btn-remove-icon">Remove</button>
    </div>
    <div class="emoji-grid"></div>
  `;
  const grid = popover.querySelector(".emoji-grid");
  EMOJI_PRESETS.forEach((em) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "emoji-btn";
    b.textContent = em;
    b.addEventListener("click", () => {
      popover.classList.add("hidden");
      onSelect(em);
    });
    grid.appendChild(b);
  });
  popover.querySelector("#btn-remove-icon").addEventListener("click", () => {
    popover.classList.add("hidden");
    onRemove();
  });

  const rect = anchorBtn.getBoundingClientRect();
  popover.classList.remove("hidden");
  popover.style.left = `${Math.min(rect.left, window.innerWidth - 330)}px`;
  popover.style.top = `${Math.min(rect.bottom + 6, window.innerHeight - 260)}px`;
}

export function openCoverPicker(popover, anchorBtn, onSelect, onRemove) {
  popover.innerHTML = `
    <div class="picker-header">
      <span class="picker-title">Editorial Covers</span>
      <button type="button" class="subtle-inline-btn" id="btn-remove-cover-pop">Remove</button>
    </div>
    <div class="cover-grid"></div>
  `;
  const grid = popover.querySelector(".cover-grid");
  COVER_PRESETS.forEach((preset) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `cover-swatch-btn cover-${preset.id}`;
    b.innerHTML = `<span class="cover-swatch-label">${preset.label}</span>`;
    b.addEventListener("click", () => {
      popover.classList.add("hidden");
      onSelect(preset.id);
    });
    grid.appendChild(b);
  });
  popover.querySelector("#btn-remove-cover-pop").addEventListener("click", () => {
    popover.classList.add("hidden");
    onRemove();
  });

  const rect = anchorBtn.getBoundingClientRect();
  popover.classList.remove("hidden");
  popover.style.left = `${Math.max(12, Math.min(rect.left, window.innerWidth - 330))}px`;
  popover.style.top = `${Math.min(rect.bottom + 6, window.innerHeight - 280)}px`;
}
