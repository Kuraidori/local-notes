/**
 * Local Notes — Main Application Coordinator
 */

import { api } from "./api.js";
import { icons } from "./icons.js";
import { parseMarkdownDocument, serializeMarkdownDocument } from "./markdown.js";
import { BlockEditor } from "./editor.js";
import { Sidebar } from "./sidebar.js";
import {
  VaultPickerModal,
  CommandPalette,
  openPageOptionsPopover,
  openVaultDropdown,
  openIconPicker,
  openCoverPicker,
  COVER_PRESETS,
} from "./modals.js";

const PREFS_KEY = "local-notes-prefs-v1";

function loadPrefs() {
  try {
    return {
      theme: "light",
      font: "sans",
      width: "normal",
      size: "normal",
      sidebarWidth: 264,
      sidebarCollapsed: false,
      outlineOpen: false,
      dismissedSampleBanner: false,
      ...JSON.parse(localStorage.getItem(PREFS_KEY) || "{}"),
    };
  } catch {
    return {
      theme: "light",
      font: "sans",
      width: "normal",
      size: "normal",
      sidebarWidth: 264,
      sidebarCollapsed: false,
      outlineOpen: false,
      dismissedSampleBanner: false,
    };
  }
}

function savePrefs(prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

class LocalNotesApp {
  constructor() {
    this.prefs = loadPrefs();
    this.config = null;
    this.treeData = null;
    this.activeNotePath = null;
    this.activeNoteStem = "";
    this.frontmatter = [];
    this.backlinks = [];
    this.saveTimer = null;
    this.isDirty = false;

    this._cacheElements();
    this._hydrateIcons();
    this._applyPrefs();
    this._initComponents();
    this._bindEvents();
    this._boot();
  }

  _cacheElements() {
    this.el = {
      sidebar: document.getElementById("sidebar"),
      sidebarResizer: document.getElementById("sidebar-resizer"),
      sidebarCollapseBtn: document.getElementById("sidebar-collapse-btn"),
      sidebarExpandBtn: document.getElementById("sidebar-expand-btn"),
      vaultSwitcherBtn: document.getElementById("vault-switcher-btn"),
      vaultAvatar: document.getElementById("vault-avatar"),
      vaultName: document.getElementById("vault-name"),
      vaultSubtitle: document.getElementById("vault-subtitle"),
      vaultStats: document.getElementById("vault-stats"),

      btnOpenSearch: document.getElementById("btn-open-search"),
      btnChooseVault: document.getElementById("btn-choose-vault"),
      btnNewNote: document.getElementById("btn-new-note"),
      btnNewFolder: document.getElementById("btn-new-folder"),
      btnNewRootNote: document.getElementById("btn-new-root-note"),
      btnRefreshVault: document.getElementById("btn-refresh-vault"),
      btnRevealVault: document.getElementById("btn-reveal-vault"),

      favoritesSection: document.getElementById("favorites-section"),
      favoritesList: document.getElementById("favorites-list"),
      fileTree: document.getElementById("file-tree"),

      topbar: document.getElementById("topbar"),
      breadcrumbs: document.getElementById("breadcrumbs"),
      saveStatus: document.getElementById("save-status"),
      wordCountPill: document.getElementById("word-count-pill"),
      btnToggleFavorite: document.getElementById("btn-toggle-favorite"),
      btnToggleOutline: document.getElementById("btn-toggle-outline"),
      btnToggleTheme: document.getElementById("btn-toggle-theme"),
      btnPageOptions: document.getElementById("btn-page-options"),

      editorScroll: document.getElementById("editor-scroll"),
      sampleBanner: document.getElementById("sample-vault-banner"),
      btnBannerChooseVault: document.getElementById("btn-banner-choose-vault"),
      btnBannerDismiss: document.getElementById("btn-banner-dismiss"),

      emptyState: document.getElementById("empty-state"),
      emptyStateIcon: document.getElementById("empty-state-icon"),
      btnEmptyNewNote: document.getElementById("btn-empty-new-note"),
      btnEmptyOpenVault: document.getElementById("btn-empty-open-vault"),

      documentView: document.getElementById("document-view"),
      pageCover: document.getElementById("page-cover"),
      btnChangeCover: document.getElementById("btn-change-cover"),
      btnRemoveCover: document.getElementById("btn-remove-cover"),
      btnAddIcon: document.getElementById("btn-add-icon"),
      btnAddCover: document.getElementById("btn-add-cover"),
      btnAddProperty: document.getElementById("btn-add-property"),
      pageIconBtn: document.getElementById("page-icon-btn"),
      pageTitle: document.getElementById("page-title"),
      pageProperties: document.getElementById("page-properties"),
      blocksContainer: document.getElementById("blocks-container"),
      canvasBottomSpacer: document.getElementById("canvas-bottom-spacer"),

      backlinksSection: document.getElementById("backlinks-section"),
      backlinksToggle: document.getElementById("backlinks-toggle"),
      backlinksChevron: document.getElementById("backlinks-chevron"),
      backlinksCount: document.getElementById("backlinks-count"),
      backlinksList: document.getElementById("backlinks-list"),

      outlineDrawer: document.getElementById("outline-drawer"),
      outlineList: document.getElementById("outline-list"),
      btnCloseOutline: document.getElementById("btn-close-outline"),

      bubbleToolbar: document.getElementById("bubble-toolbar"),
      slashMenu: document.getElementById("slash-menu"),
      wikilinkMenu: document.getElementById("wikilink-menu"),
      contextMenu: document.getElementById("context-menu"),
      pageOptionsPopover: document.getElementById("page-options-popover"),
      pickerPopover: document.getElementById("picker-popover"),
      vaultDropdown: document.getElementById("vault-dropdown"),
      commandModal: document.getElementById("command-modal"),
      vaultModal: document.getElementById("vault-modal"),
      toastContainer: document.getElementById("toast-container"),
    };
  }

  _hydrateIcons() {
    document.getElementById("vault-chevron-icon").innerHTML = icons.chevronsUpDown;
    this.el.sidebarCollapseBtn.innerHTML = icons.sidebarLeft;
    this.el.sidebarExpandBtn.innerHTML = icons.sidebarLeft;
    document.getElementById("icon-search").innerHTML = icons.search;
    document.getElementById("icon-folder-open").innerHTML = icons.folderOpen;
    document.getElementById("icon-new-note").innerHTML = icons.filePlus;
    this.el.btnNewFolder.innerHTML = icons.folderPlus;
    this.el.btnNewRootNote.innerHTML = icons.plus;
    this.el.btnRefreshVault.innerHTML = icons.refresh;
    this.el.btnRevealVault.innerHTML = icons.externalLink;
    this.el.btnToggleFavorite.innerHTML = icons.star;
    this.el.btnToggleOutline.innerHTML = icons.listTree;
    this.el.btnPageOptions.innerHTML = icons.moreHorizontal;
    this.el.btnCloseOutline.innerHTML = icons.x;
    this.el.btnBannerDismiss.innerHTML = icons.x;
    this.el.emptyStateIcon.innerHTML = icons.fileText;
    this.el.backlinksChevron.innerHTML = icons.chevronRight;
    this.el.btnAddIcon.innerHTML = `${icons.smile}<span>Add icon</span>`;
    this.el.btnAddCover.innerHTML = `${icons.image}<span>Add cover</span>`;
    this.el.btnAddProperty.innerHTML = `${icons.sliders}<span>Add property</span>`;
  }

  _applyPrefs() {
    const html = document.documentElement;
    html.dataset.theme = this.prefs.theme;
    html.dataset.font = this.prefs.font;
    html.dataset.width = this.prefs.width;
    html.dataset.size = this.prefs.size;
    html.style.setProperty("--sidebar-width", `${this.prefs.sidebarWidth}px`);

    this.el.btnToggleTheme.innerHTML = this.prefs.theme === "dark" ? icons.sun : icons.moon;
    this.el.btnToggleTheme.title =
      this.prefs.theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode";

    this.el.sidebar.classList.toggle("is-collapsed", !!this.prefs.sidebarCollapsed);
    this.el.sidebarExpandBtn.classList.toggle("hidden", !this.prefs.sidebarCollapsed);

    this.el.outlineDrawer.classList.toggle("hidden", !this.prefs.outlineOpen);
    this.el.btnToggleOutline.classList.toggle("is-active", !!this.prefs.outlineOpen);
  }

  _initComponents() {
    this.editor = new BlockEditor({
      container: this.el.blocksContainer,
      bubbleToolbar: this.el.bubbleToolbar,
      slashMenu: this.el.slashMenu,
      wikilinkMenu: this.el.wikilinkMenu,
      contextMenu: this.el.contextMenu,
      onChange: () => this._handleDocumentChanged(),
      onNavigateWikiLink: (target) => this._navigateToWikiLink(target),
      getAllNotes: () => this.sidebar.getFlatNotes(),
      showToast: (msg) => this.showToast(msg),
    });

    this.sidebar = new Sidebar({
      treeContainer: this.el.fileTree,
      favoritesSection: this.el.favoritesSection,
      favoritesList: this.el.favoritesList,
      contextMenu: this.el.contextMenu,
      onSelectNote: (path) => this.openNote(path),
      onCreateNote: (folder) => this.createNewNote(folder),
      onCreateFolder: (parent) => this.createNewFolder(parent),
      onRenameItem: (item, newName) => this.renameItem(item, newName),
      onDuplicateNote: (path) => this.duplicateNote(path),
      onDeleteItem: (item) => this.deleteItem(item),
      onRevealItem: (path) => api.revealInFinder(path),
      onMoveItem: (srcPath, targetFolder) => this.moveNoteToFolder(srcPath, targetFolder),
    });

    this.vaultPicker = new VaultPickerModal({
      modal: this.el.vaultModal,
      onVaultOpened: (treePayload) => this._handleVaultLoaded(treePayload, true),
      showToast: (msg) => this.showToast(msg),
    });

    this.commandPalette = new CommandPalette({
      modal: this.el.commandModal,
      getAllNotes: () => this.sidebar.getFlatNotes(),
      onSelectNote: (path) => this.openNote(path),
      onAction: (id) => this._handleQuickAction(id),
    });
  }

  _bindEvents() {
    // Sidebar collapse & resize
    this.el.sidebarCollapseBtn.addEventListener("click", () => this._toggleSidebar());
    this.el.sidebarExpandBtn.addEventListener("click", () => this._toggleSidebar());
    this._initSidebarResize();

    // Topbar scroll hairline shadow
    this.el.editorScroll.addEventListener("scroll", () => {
      this.el.topbar.classList.toggle("is-scrolled", this.el.editorScroll.scrollTop > 10);
    });

    // Sidebar actions
    this.el.btnOpenSearch.addEventListener("click", () => this.commandPalette.open());
    this.el.btnChooseVault.addEventListener("click", () =>
      this.vaultPicker.open(this.config?.activeVault || "")
    );
    this.el.btnNewNote.addEventListener("click", () => this.createNewNote(""));
    this.el.btnNewRootNote.addEventListener("click", () => this.createNewNote(""));
    this.el.btnNewFolder.addEventListener("click", () => this.createNewFolder(""));
    this.el.btnRefreshVault.addEventListener("click", async () => {
      await this.refreshVault(false);
      this.showToast("Vault synced from disk");
    });
    this.el.btnRevealVault.addEventListener("click", () => api.revealInFinder(""));

    // Vault Switcher Dropdown
    this.el.vaultSwitcherBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      if (!this.el.vaultDropdown.classList.contains("hidden")) {
        this.el.vaultDropdown.classList.add("hidden");
        return;
      }
      this._closeAllPopovers();
      this.config = await api.getConfig();
      openVaultDropdown(this.el.vaultDropdown, this.el.vaultSwitcherBtn, this.config, {
        onSwitchVault: async (path) => {
          const data = await api.openVault(path);
          this._handleVaultLoaded(data, true);
          this.showToast(`Switched to "${data.vaultName}"`);
        },
        onOpenPicker: () => this.vaultPicker.open(this.config?.activeVault || ""),
        onRevealVault: () => api.revealInFinder(""),
      });
    });

    // Sample banner & Empty state buttons
    this.el.btnBannerChooseVault.addEventListener("click", () =>
      this.vaultPicker.open(this.config?.homeDir || "")
    );
    this.el.btnBannerDismiss.addEventListener("click", () => {
      this.prefs.dismissedSampleBanner = true;
      savePrefs(this.prefs);
      this.el.sampleBanner.classList.add("hidden");
    });
    this.el.btnEmptyNewNote.addEventListener("click", () => this.createNewNote(""));
    this.el.btnEmptyOpenVault.addEventListener("click", () =>
      this.vaultPicker.open(this.config?.activeVault || "")
    );

    // Topbar right buttons
    this.el.btnToggleFavorite.addEventListener("click", () => this._toggleFavoriteCurrent());
    this.el.btnToggleOutline.addEventListener("click", () => this._toggleOutline());
    this.el.btnCloseOutline.addEventListener("click", () => this._toggleOutline());
    this.el.btnToggleTheme.addEventListener("click", () => this._toggleTheme());
    this.el.btnPageOptions.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!this.el.pageOptionsPopover.classList.contains("hidden")) {
        this.el.pageOptionsPopover.classList.add("hidden");
        return;
      }
      this._closeAllPopovers();
      openPageOptionsPopover(this.el.pageOptionsPopover, this.el.btnPageOptions, this.prefs, {
        onSetFont: (font) => {
          this.prefs.font = font;
          savePrefs(this.prefs);
          this._applyPrefs();
        },
        onSetSize: (size) => {
          this.prefs.size = size;
          savePrefs(this.prefs);
          this._applyPrefs();
        },
        onSetWidth: (width) => {
          this.prefs.width = width;
          savePrefs(this.prefs);
          this._applyPrefs();
        },
        onAction: (act) => this._handlePageOptionAction(act),
      });
    });

    // Page Title Editing -> Cleanly renames the underlying .md file on blur/Enter
    this.el.pageTitle.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        this._commitTitleRename();
        this.editor.focusFirstBlock();
      }
    });
    this.el.pageTitle.addEventListener("blur", () => this._commitTitleRename());

    // Icon, Cover & Property buttons
    const triggerIconPicker = (anchor) => {
      this._closeAllPopovers();
      openIconPicker(
        this.el.pickerPopover,
        anchor,
        (emoji) => {
          this._setFrontmatterField("icon", emoji);
          this._renderPageHeaderMeta();
          this._handleDocumentChanged(true);
        },
        () => {
          this._removeFrontmatterField("icon");
          this._renderPageHeaderMeta();
          this._handleDocumentChanged(true);
        }
      );
    };
    this.el.btnAddIcon.addEventListener("click", (e) => {
      e.stopPropagation();
      triggerIconPicker(this.el.btnAddIcon);
    });
    this.el.pageIconBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      triggerIconPicker(this.el.pageIconBtn);
    });

    const triggerCoverPicker = (anchor) => {
      this._closeAllPopovers();
      openCoverPicker(
        this.el.pickerPopover,
        anchor,
        (coverId) => {
          this._setFrontmatterField("cover", coverId);
          this._renderPageHeaderMeta();
          this._handleDocumentChanged(true);
        },
        () => {
          this._removeFrontmatterField("cover");
          this._renderPageHeaderMeta();
          this._handleDocumentChanged(true);
        }
      );
    };
    this.el.btnAddCover.addEventListener("click", (e) => {
      e.stopPropagation();
      triggerCoverPicker(this.el.btnAddCover);
    });
    this.el.btnChangeCover.addEventListener("click", (e) => {
      e.stopPropagation();
      triggerCoverPicker(this.el.btnChangeCover);
    });
    this.el.btnRemoveCover.addEventListener("click", () => {
      this._removeFrontmatterField("cover");
      this._renderPageHeaderMeta();
      this._handleDocumentChanged(true);
    });

    this.el.btnAddProperty.addEventListener("click", () => {
      const name = window.prompt("Property name (e.g. tags, status, author, date):", "status");
      if (!name || !name.trim()) return;
      const key = name.trim().toLowerCase().replace(/\s+/g, "_");
      if (!this.frontmatter.some((p) => p.key.toLowerCase() === key)) {
        const isArray = key === "tags";
        this.frontmatter.push({ key, value: isArray ? [] : "", isArray });
      }
      this._renderProperties();
      this._handleDocumentChanged();
    });

    // Click bottom empty canvas space to focus/append a new paragraph
    this.el.canvasBottomSpacer.addEventListener("click", () => {
      this.editor.focusLastBlockOrCreate();
    });

    // Backlinks toggle
    this.el.backlinksToggle.addEventListener("click", () => {
      this.el.backlinksSection.classList.toggle("is-open");
    });

    // Global click-outside dismissal for popovers & context menu
    document.addEventListener("mousedown", (e) => {
      const inside = (el) => el && el.contains(e.target);
      if (!inside(this.el.contextMenu)) this.el.contextMenu.classList.add("hidden");
      if (!inside(this.el.pageOptionsPopover) && !inside(this.el.btnPageOptions)) {
        this.el.pageOptionsPopover.classList.add("hidden");
      }
      if (!inside(this.el.vaultDropdown) && !inside(this.el.vaultSwitcherBtn)) {
        this.el.vaultDropdown.classList.add("hidden");
      }
      if (
        !inside(this.el.pickerPopover) &&
        !inside(this.el.btnAddIcon) &&
        !inside(this.el.pageIconBtn) &&
        !inside(this.el.btnAddCover) &&
        !inside(this.el.btnChangeCover)
      ) {
        this.el.pickerPopover.classList.add("hidden");
      }
    });

    // Global keyboard shortcuts
    document.addEventListener("keydown", (e) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        this.commandPalette.open();
      } else if (mod && e.key.toLowerCase() === "o") {
        e.preventDefault();
        this.vaultPicker.open(this.config?.activeVault || "");
      } else if (mod && e.key.toLowerCase() === "n") {
        e.preventDefault();
        this.createNewNote("");
      } else if (mod && e.key.toLowerCase() === "s") {
        e.preventDefault();
        this.saveCurrentNoteNow();
      } else if (mod && e.key === "\\") {
        e.preventDefault();
        this._toggleSidebar();
      } else if (e.key === "Escape") {
        this._closeAllPopovers();
        this.commandPalette.close();
        this.vaultPicker.close();
      }
    });
  }

  _initSidebarResize() {
    let resizing = false;
    this.el.sidebarResizer.addEventListener("mousedown", (e) => {
      e.preventDefault();
      resizing = true;
      this.el.sidebar.classList.add("is-resizing");
      document.body.style.cursor = "col-resize";
    });
    window.addEventListener("mousemove", (e) => {
      if (!resizing) return;
      const w = Math.max(210, Math.min(400, e.clientX));
      this.prefs.sidebarWidth = w;
      document.documentElement.style.setProperty("--sidebar-width", `${w}px`);
    });
    window.addEventListener("mouseup", () => {
      if (!resizing) return;
      resizing = false;
      this.el.sidebar.classList.remove("is-resizing");
      document.body.style.cursor = "";
      savePrefs(this.prefs);
    });
  }

  _closeAllPopovers() {
    this.el.contextMenu.classList.add("hidden");
    this.el.pageOptionsPopover.classList.add("hidden");
    this.el.pickerPopover.classList.add("hidden");
    this.el.vaultDropdown.classList.add("hidden");
  }

  async _boot() {
    try {
      this.config = await api.getConfig();
      const treePayload = await api.getTree();
      await this._handleVaultLoaded(treePayload, true);
    } catch (err) {
      this.showToast(`Failed to connect to local server: ${err.message}`);
    }
  }

  async refreshVault(autoExpand = false) {
    this.config = await api.getConfig();
    const treePayload = await api.getTree();
    await this._handleVaultLoaded(treePayload, autoExpand, true);
  }

  async _handleVaultLoaded(treePayload, autoExpand = false, keepActive = false) {
    this.treeData = treePayload;
    this.config = await api.getConfig();

    const displayName = treePayload.isSampleVault
      ? "Local Notes"
      : treePayload.vaultName || "Local Notes";
    this.el.vaultName.textContent = displayName;
    this.el.vaultAvatar.textContent = displayName.charAt(0).toUpperCase();
    this.el.vaultSubtitle.textContent = treePayload.isSampleVault
      ? "Sample Knowledge Base"
      : treePayload.isObsidianVault
      ? "Obsidian Vault"
      : "Local Folder";
    this.el.vaultStats.textContent = `${treePayload.noteCount} ${
      treePayload.noteCount === 1 ? "page" : "pages"
    }`;

    // Show gentle sample vault banner only when viewing sample vault and not dismissed
    const showBanner = treePayload.isSampleVault && !this.prefs.dismissedSampleBanner;
    this.el.sampleBanner.classList.toggle("hidden", !showBanner);

    this.sidebar.setData({
      tree: treePayload.tree,
      favorites: treePayload.favorites,
      activePath: keepActive ? this.activeNotePath : null,
      autoExpandAll: autoExpand,
    });

    const allNotes = this.sidebar.getFlatNotes();

    if (keepActive && this.activeNotePath && allNotes.some((n) => n.path === this.activeNotePath)) {
      this._updateFavoriteButton();
      return;
    }

    if (allNotes.length > 0) {
      // Prefer Welcome note if present, otherwise first note
      const preferred =
        allNotes.find((n) => n.stem.toLowerCase().includes("welcome")) || allNotes[0];
      await this.openNote(preferred.path);
    } else {
      this.activeNotePath = null;
      this.el.documentView.classList.add("hidden");
      this.el.emptyState.classList.remove("hidden");
      this.el.breadcrumbs.innerHTML = `<span class="crumb-item is-current">${displayName}</span>`;
      this.el.wordCountPill.textContent = "0 words";
      this._renderOutline();
    }
  }

  async openNote(relPath) {
    if (this.isDirty && this.activeNotePath) {
      await this.saveCurrentNoteNow();
    }

    try {
      const note = await api.getNote(relPath);
      this.activeNotePath = note.path;
      this.activeNoteStem = note.stem;
      this.backlinks = note.backlinks || [];

      const parsed = parseMarkdownDocument(note.content);
      this.frontmatter = parsed.frontmatter;

      this.el.emptyState.classList.add("hidden");
      this.el.documentView.classList.remove("hidden");

      // Display title: frontmatter `title` if explicitly present, else filename stem
      const fmTitle = this._getFrontmatterValue("title");
      this.el.pageTitle.textContent = fmTitle || note.stem;

      this._renderPageHeaderMeta();
      this._renderProperties();
      this.editor.setBlocks(parsed.blocks);
      this._renderBreadcrumbs(note.path);
      this._renderBacklinks();
      this._renderOutline();
      this._updateWordCount();
      this._updateFavoriteButton();
      this._setSaveStatus("Saved");

      this.sidebar.setActivePath(note.path);
      this.el.editorScroll.scrollTop = 0;
      requestAnimationFrame(() => {
        this.el.editorScroll.scrollTop = 0;
        this.el.topbar.classList.remove("is-scrolled");
      });
      document.title = `${this.el.pageTitle.textContent || "Untitled"} — Local Notes`;
    } catch (err) {
      this.showToast(`Could not open note: ${err.message}`);
    }
  }

  /* ========================================================================
     Frontmatter & Page Header Rendering
     ======================================================================== */
  _getFrontmatterValue(key) {
    const found = this.frontmatter.find((p) => p.key.toLowerCase() === key.toLowerCase());
    return found ? found.value : "";
  }

  _setFrontmatterField(key, value) {
    const existing = this.frontmatter.find((p) => p.key.toLowerCase() === key.toLowerCase());
    if (existing) {
      existing.value = value;
      existing.isArray = Array.isArray(value);
    } else {
      this.frontmatter.unshift({ key, value, isArray: Array.isArray(value) });
    }
  }

  _removeFrontmatterField(key) {
    this.frontmatter = this.frontmatter.filter((p) => p.key.toLowerCase() !== key.toLowerCase());
  }

  _renderPageHeaderMeta() {
    const icon = this._getFrontmatterValue("icon");
    const cover = this._getFrontmatterValue("cover");

    if (icon) {
      this.el.pageIconBtn.textContent = icon;
      this.el.pageIconBtn.classList.remove("hidden");
      this.el.btnAddIcon.classList.add("hidden");
    } else {
      this.el.pageIconBtn.classList.add("hidden");
      this.el.btnAddIcon.classList.remove("hidden");
    }

    // Reset cover classes
    COVER_PRESETS.forEach((c) => this.el.pageCover.classList.remove(`cover-${c.id}`));
    if (cover && COVER_PRESETS.some((c) => c.id === cover)) {
      this.el.pageCover.classList.add(`cover-${cover}`);
      this.el.pageCover.classList.remove("hidden");
      this.el.btnAddCover.classList.add("hidden");
    } else {
      this.el.pageCover.classList.add("hidden");
      this.el.btnAddCover.classList.remove("hidden");
    }
  }

  _renderProperties() {
    const hiddenKeys = new Set(["icon", "cover", "title"]);
    const visibleProps = this.frontmatter.filter((p) => !hiddenKeys.has(p.key.toLowerCase()));

    if (visibleProps.length === 0) {
      this.el.pageProperties.classList.add("hidden");
      return;
    }

    this.el.pageProperties.classList.remove("hidden");
    this.el.pageProperties.innerHTML = "";

    visibleProps.forEach((prop) => {
      const row = document.createElement("div");
      row.className = "prop-row";

      const keyIcon =
        prop.key.toLowerCase() === "tags"
          ? icons.tag
          : prop.key.toLowerCase().includes("date") || prop.key.toLowerCase() === "updated"
          ? icons.calendar
          : icons.alignLeft;

      const keyEl = document.createElement("div");
      keyEl.className = "prop-key";
      keyEl.innerHTML = `${keyIcon}<span>${prop.key}</span>`;

      const valCell = document.createElement("div");
      valCell.className = "prop-value-cell";

      if (prop.isArray || prop.key.toLowerCase() === "tags") {
        prop.isArray = true;
        if (!Array.isArray(prop.value)) {
          prop.value = prop.value ? [String(prop.value)] : [];
        }
        prop.value.forEach((tag, tIdx) => {
          const chip = document.createElement("span");
          chip.className = "tag-chip";
          chip.innerHTML = `<span>${tag}</span>`;
          const rm = document.createElement("button");
          rm.type = "button";
          rm.className = "tag-chip-remove";
          rm.textContent = "×";
          rm.title = "Remove tag";
          rm.addEventListener("click", () => {
            prop.value.splice(tIdx, 1);
            this._renderProperties();
            this._handleDocumentChanged();
          });
          chip.appendChild(rm);
          valCell.appendChild(chip);
        });

        const addTag = document.createElement("input");
        addTag.type = "text";
        addTag.className = "tag-add-input";
        addTag.placeholder = "+ Add tag";
        addTag.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            const val = addTag.value.trim().replace(/^#/, "");
            if (val && !prop.value.includes(val)) {
              prop.value.push(val);
              this._renderProperties();
              this._handleDocumentChanged();
            }
            addTag.value = "";
          }
        });
        valCell.appendChild(addTag);
      } else {
        const input = document.createElement("input");
        input.type = "text";
        input.className = "prop-input";
        input.value = prop.value || "";
        input.placeholder = "Empty";
        input.addEventListener("input", () => {
          prop.value = input.value;
          this._handleDocumentChanged();
        });
        valCell.appendChild(input);
      }

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "icon-btn icon-btn--xs prop-delete-btn";
      delBtn.title = "Remove property";
      delBtn.innerHTML = icons.x;
      delBtn.addEventListener("click", () => {
        this.frontmatter = this.frontmatter.filter((p) => p !== prop);
        this._renderProperties();
        this._handleDocumentChanged();
      });

      row.appendChild(keyEl);
      row.appendChild(valCell);
      row.appendChild(delBtn);
      this.el.pageProperties.appendChild(row);
    });
  }

  _renderBreadcrumbs(relPath) {
    const parts = relPath.split("/");
    const vaultName = this.treeData?.isSampleVault
      ? "Sample Vault"
      : this.treeData?.vaultName || "Vault";
    const items = [`<button type="button" class="crumb-item" data-crumb-vault>${vaultName}</button>`];

    parts.forEach((part, idx) => {
      items.push(`<span class="crumb-sep">/</span>`);
      const isLast = idx === parts.length - 1;
      const display = isLast ? this.el.pageTitle.textContent || part.replace(/\.md$/i, "") : part;
      items.push(
        `<span class="crumb-item ${isLast ? "is-current" : ""}">${display}</span>`
      );
    });
    this.el.breadcrumbs.innerHTML = items.join("");
    this.el.breadcrumbs.querySelector("[data-crumb-vault]")?.addEventListener("click", () => {
      this.vaultPicker.open(this.config?.activeVault || "");
    });
  }

  _renderOutline() {
    const headings = this.editor.getHeadings();
    this.el.outlineList.innerHTML = "";
    if (!headings.length) {
      this.el.outlineList.innerHTML = `<div class="outline-empty">Add headings to generate an automatic table of contents.</div>`;
      return;
    }
    headings.forEach((h) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `outline-item level-${h.level}`;
      btn.textContent = h.text;
      btn.addEventListener("click", () => this.editor.scrollToBlock(h.id));
      this.el.outlineList.appendChild(btn);
    });
  }

  _renderBacklinks() {
    if (!this.backlinks || this.backlinks.length === 0) {
      this.el.backlinksSection.classList.add("hidden");
      return;
    }
    this.el.backlinksSection.classList.remove("hidden");
    this.el.backlinksSection.classList.add("is-open");
    this.el.backlinksCount.textContent = String(this.backlinks.length);
    this.el.backlinksList.innerHTML = "";

    this.backlinks.forEach((bl) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "backlink-card";
      card.innerHTML = `
        <div class="backlink-card-title">
          <span class="backlink-card-icon">${bl.icon || icons.fileText}</span>
          <span>${bl.title}</span>
        </div>
        <div class="backlink-card-snippet">${bl.snippet}</div>
      `;
      card.addEventListener("click", () => this.openNote(bl.path));
      this.el.backlinksList.appendChild(card);
    });
  }

  _updateWordCount() {
    const count = this.editor.getWordCount();
    this.el.wordCountPill.textContent = `${count} ${count === 1 ? "word" : "words"}`;
  }

  _updateFavoriteButton() {
    const favs = this.treeData?.favorites || [];
    const isFav = this.activeNotePath && favs.includes(this.activeNotePath);
    this.el.btnToggleFavorite.classList.toggle("is-favorited", !!isFav);
    this.el.btnToggleFavorite.title = isFav ? "Remove from favorites" : "Add to favorites";
  }

  _setSaveStatus(label, state = "") {
    this.el.saveStatus.textContent = label;
    this.el.saveStatus.className = `save-status ${state}`;
  }

  /* ========================================================================
     Saving, Renaming & Vault File Operations
     ======================================================================== */
  _handleDocumentChanged(refreshSidebarAfter = false) {
    if (!this.activeNotePath) return;
    this.isDirty = true;
    this._setSaveStatus("Saving…", "is-saving");
    this._updateWordCount();
    this._renderOutline();

    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(async () => {
      await this.saveCurrentNoteNow();
      if (refreshSidebarAfter) {
        await this.refreshVault(false);
      }
    }, 420);
  }

  async saveCurrentNoteNow() {
    if (!this.activeNotePath) return;
    clearTimeout(this.saveTimer);
    const markdown = serializeMarkdownDocument(this.frontmatter, this.editor.getBlocks());
    try {
      await api.saveNote(this.activeNotePath, markdown);
      this.isDirty = false;
      this._setSaveStatus("Saved");
    } catch (err) {
      this._setSaveStatus("Save failed", "is-error");
      this.showToast(`Error saving file: ${err.message}`);
    }
  }

  async _commitTitleRename() {
    if (!this.activeNotePath) return;
    const rawTitle = this.el.pageTitle.textContent.trim();
    const cleanTitle = rawTitle || "Untitled";
    if (!rawTitle) this.el.pageTitle.textContent = cleanTitle;

    // If frontmatter explicitly had a `title` property, update it too
    if (this._getFrontmatterValue("title")) {
      this._setFrontmatterField("title", cleanTitle);
    }

    if (cleanTitle === this.activeNoteStem) return;

    const dir = this.activeNotePath.includes("/")
      ? this.activeNotePath.slice(0, this.activeNotePath.lastIndexOf("/"))
      : "";
    const safeFile = cleanTitle.replace(/[<>:"/\\|?*]/g, "").trim() || "Untitled";
    const newRel = dir ? `${dir}/${safeFile}.md` : `${safeFile}.md`;

    try {
      await this.saveCurrentNoteNow();
      const res = await api.renameItem(this.activeNotePath, newRel);
      this.activeNotePath = res.path;
      this.activeNoteStem = res.stem;
      this._renderBreadcrumbs(res.path);
      document.title = `${cleanTitle} — Local Notes`;
      await this.refreshVault(false);
    } catch (err) {
      this.showToast(err.message || "Could not rename note");
      this.el.pageTitle.textContent = this.activeNoteStem;
    }
  }

  async createNewNote(folder = "", title = "Untitled") {
    if (this.isDirty) await this.saveCurrentNoteNow();
    try {
      const created = await api.createNote({ folder, title, content: "" });
      await this.refreshVault(false);
      await this.openNote(created.path);
      this.el.pageTitle.focus();
      const range = document.createRange();
      range.selectNodeContents(this.el.pageTitle);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (err) {
      this.showToast(err.message);
    }
  }

  async createNewFolder(parent = "") {
    const name = window.prompt("New folder name:", "Notes");
    if (!name || !name.trim()) return;
    try {
      await api.createFolder({ parent, name: name.trim() });
      await this.refreshVault(false);
      this.showToast(`Created folder "${name.trim()}"`);
    } catch (err) {
      this.showToast(err.message);
    }
  }

  async renameItem(item, newName) {
    const dir = item.path.includes("/") ? item.path.slice(0, item.path.lastIndexOf("/")) : "";
    const targetName = item.type === "note" ? `${newName}.md` : newName;
    const newPath = dir ? `${dir}/${targetName}` : targetName;
    try {
      const res = await api.renameItem(item.path, newPath);
      if (this.activeNotePath === item.path) {
        this.activeNotePath = res.path;
        this.activeNoteStem = res.stem;
        this.el.pageTitle.textContent = res.stem;
        this._renderBreadcrumbs(res.path);
      }
      await this.refreshVault(false);
    } catch (err) {
      this.showToast(err.message);
      this.sidebar.render();
    }
  }

  async moveNoteToFolder(srcPath, targetFolder) {
    const filename = srcPath.split("/").pop();
    const newPath = targetFolder ? `${targetFolder}/${filename}` : filename;
    if (srcPath === newPath) return;
    try {
      const res = await api.renameItem(srcPath, newPath);
      if (this.activeNotePath === srcPath) {
        this.activeNotePath = res.path;
        this._renderBreadcrumbs(res.path);
      }
      await this.refreshVault(false);
      this.showToast(`Moved to ${targetFolder || "vault root"}`);
    } catch (err) {
      this.showToast(err.message);
    }
  }

  async duplicateNote(path) {
    try {
      const dup = await api.duplicateNote(path);
      await this.refreshVault(false);
      await this.openNote(dup.path);
      this.showToast(`Duplicated "${dup.stem}"`);
    } catch (err) {
      this.showToast(err.message);
    }
  }

  async deleteItem(item) {
    const label = item.title || item.name || item.path;
    const ok = window.confirm(`Move "${label}" to Trash?`);
    if (!ok) return;
    try {
      await api.deleteItem(item.path);
      if (this.activeNotePath === item.path || this.activeNotePath?.startsWith(item.path + "/")) {
        this.activeNotePath = null;
      }
      await this.refreshVault(false);
      this.showToast(`Moved "${label}" to Trash`);
    } catch (err) {
      this.showToast(err.message);
    }
  }

  async _navigateToWikiLink(targetName) {
    const clean = targetName.replace(/\.md$/i, "").trim().toLowerCase();
    const all = this.sidebar.getFlatNotes();
    const found =
      all.find((n) => n.stem.toLowerCase() === clean) ||
      all.find((n) => (n.title || "").toLowerCase() === clean) ||
      all.find((n) => n.path.replace(/\.md$/i, "").toLowerCase() === clean);

    if (found) {
      await this.openNote(found.path);
    } else {
      await this.createNewNote("", targetName.trim());
      this.showToast(`Created linked page "${targetName.trim()}"`);
    }
  }

  async _toggleFavoriteCurrent() {
    if (!this.activeNotePath) return;
    try {
      const res = await api.toggleFavorite(this.activeNotePath);
      this.treeData.favorites = res.favorites;
      this.sidebar.setData({
        tree: this.treeData.tree,
        favorites: res.favorites,
        activePath: this.activeNotePath,
      });
      this._updateFavoriteButton();
      this.showToast(res.favorite ? "Added to favorites" : "Removed from favorites");
    } catch (err) {
      this.showToast(err.message);
    }
  }

  _toggleSidebar() {
    this.prefs.sidebarCollapsed = !this.prefs.sidebarCollapsed;
    savePrefs(this.prefs);
    this._applyPrefs();
  }

  _toggleOutline() {
    this.prefs.outlineOpen = !this.prefs.outlineOpen;
    savePrefs(this.prefs);
    this._applyPrefs();
  }

  _toggleTheme() {
    this.prefs.theme = this.prefs.theme === "dark" ? "light" : "dark";
    savePrefs(this.prefs);
    this._applyPrefs();
  }

  _handleQuickAction(actionId) {
    if (actionId === "new-note") this.createNewNote("");
    else if (actionId === "open-vault") this.vaultPicker.open(this.config?.activeVault || "");
    else if (actionId === "toggle-theme") this._toggleTheme();
    else if (actionId === "toggle-width") {
      this.prefs.width = this.prefs.width === "full" ? "normal" : "full";
      savePrefs(this.prefs);
      this._applyPrefs();
    }
  }

  async _handlePageOptionAction(act) {
    if (!this.activeNotePath) return;
    if (act === "copy-md") {
      const md = serializeMarkdownDocument(this.frontmatter, this.editor.getBlocks());
      await navigator.clipboard.writeText(md).catch(() => {});
      this.showToast("Copied Markdown to clipboard");
    } else if (act === "duplicate") {
      await this.duplicateNote(this.activeNotePath);
    } else if (act === "reveal") {
      await api.revealInFinder(this.activeNotePath);
    } else if (act === "delete") {
      await this.deleteItem({ path: this.activeNotePath, title: this.el.pageTitle.textContent });
    }
  }

  showToast(message) {
    const toast = document.createElement("div");
    toast.className = "toast";
    toast.textContent = message;
    this.el.toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transition = "opacity 220ms ease";
      setTimeout(() => toast.remove(), 240);
    }, 2400);
  }
}

window.addEventListener("DOMContentLoaded", () => {
  window.__localNotes = new LocalNotesApp();
});
