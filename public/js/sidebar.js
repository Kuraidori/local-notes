/**
 * Local Notes — Sidebar File Tree, Favorites, Drag-and-Drop & Context Menus
 */

import { icons } from "./icons.js";

export class Sidebar {
  constructor({
    treeContainer,
    favoritesSection,
    favoritesList,
    contextMenu,
    onSelectNote,
    onCreateNote,
    onCreateFolder,
    onRenameItem,
    onDuplicateNote,
    onDeleteItem,
    onRevealItem,
    onMoveItem,
  }) {
    this.treeContainer = treeContainer;
    this.favoritesSection = favoritesSection;
    this.favoritesList = favoritesList;
    this.contextMenu = contextMenu;

    this.onSelectNote = onSelectNote;
    this.onCreateNote = onCreateNote;
    this.onCreateFolder = onCreateFolder;
    this.onRenameItem = onRenameItem;
    this.onDuplicateNote = onDuplicateNote;
    this.onDeleteItem = onDeleteItem;
    this.onRevealItem = onRevealItem;
    this.onMoveItem = onMoveItem;

    this.tree = [];
    this.flatNotes = [];
    this.favorites = [];
    this.activePath = null;
    this.expandedFolders = new Set();
    this.dragPath = null;
  }

  setData({ tree, favorites, activePath, autoExpandAll = false }) {
    this.tree = tree || [];
    this.favorites = favorites || [];
    this.activePath = activePath;
    this.flatNotes = [];

    const collect = (nodes, depth = 0) => {
      for (const n of nodes) {
        if (n.type === "folder") {
          if (autoExpandAll && depth < 2) {
            this.expandedFolders.add(n.path);
          }
          collect(n.children || [], depth + 1);
        } else {
          this.flatNotes.push(n);
        }
      }
    };
    collect(this.tree);

    // Ensure folders containing activePath are expanded
    if (activePath && activePath.includes("/")) {
      const parts = activePath.split("/");
      let acc = "";
      for (let i = 0; i < parts.length - 1; i++) {
        acc = acc ? `${acc}/${parts[i]}` : parts[i];
        this.expandedFolders.add(acc);
      }
    }

    this.render();
  }

  setActivePath(path) {
    this.activePath = path;
    if (path && path.includes("/")) {
      const parts = path.split("/");
      let acc = "";
      for (let i = 0; i < parts.length - 1; i++) {
        acc = acc ? `${acc}/${parts[i]}` : parts[i];
        this.expandedFolders.add(acc);
      }
    }
    this.render();
  }

  getFlatNotes() {
    return this.flatNotes;
  }

  render() {
    this._renderFavorites();
    this.treeContainer.innerHTML = "";
    if (!this.tree.length) {
      const hint = document.createElement("div");
      hint.className = "tree-empty-hint";
      hint.textContent = "This folder has no Markdown notes yet. Click New Page above to begin.";
      this.treeContainer.appendChild(hint);
      return;
    }
    this._renderNodes(this.tree, this.treeContainer, 0);
  }

  _renderFavorites() {
    const noteByPath = new Map(this.flatNotes.map((n) => [n.path, n]));
    const favNotes = this.favorites.map((p) => noteByPath.get(p)).filter(Boolean);
    if (!favNotes.length) {
      this.favoritesSection.classList.add("hidden");
      return;
    }
    this.favoritesSection.classList.remove("hidden");
    this.favoritesList.innerHTML = "";

    favNotes.forEach((note) => {
      const row = document.createElement("div");
      row.className = `tree-row ${note.path === this.activePath ? "is-active" : ""}`;
      row.innerHTML = `
        <span class="tree-icon">${note.icon || icons.fileText}</span>
        <span class="tree-label">${this._escape(note.title || note.stem)}</span>
      `;
      row.addEventListener("click", () => this.onSelectNote(note.path));
      this.favoritesList.appendChild(row);
    });
  }

  _renderNodes(nodes, container, depth) {
    for (const node of nodes) {
      if (node.type === "folder") {
        this._renderFolderNode(node, container, depth);
      } else {
        this._renderNoteNode(node, container, depth);
      }
    }
  }

  _renderFolderNode(folder, container, depth) {
    const isOpen = this.expandedFolders.has(folder.path);
    const wrap = document.createElement("div");

    const row = document.createElement("div");
    row.className = "tree-row";
    row.style.paddingLeft = `${8 + depth * 14}px`;
    row.dataset.folderPath = folder.path;

    const chevron = document.createElement("span");
    chevron.className = `tree-chevron ${isOpen ? "is-open" : ""}`;
    chevron.innerHTML = icons.chevronRight;

    const icon = document.createElement("span");
    icon.className = "tree-icon";
    icon.innerHTML = isOpen ? icons.folderOpen : icons.folder;

    const label = document.createElement("span");
    label.className = "tree-label";
    label.textContent = folder.name;

    const actions = document.createElement("div");
    actions.className = "tree-row-actions";

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "icon-btn icon-btn--xs";
    addBtn.title = `New page inside ${folder.name}`;
    addBtn.innerHTML = icons.plus;
    addBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.expandedFolders.add(folder.path);
      this.onCreateNote(folder.path);
    });

    const moreBtn = document.createElement("button");
    moreBtn.type = "button";
    moreBtn.className = "icon-btn icon-btn--xs";
    moreBtn.title = "Folder options";
    moreBtn.innerHTML = icons.moreHorizontal;
    moreBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this._openItemContextMenu(folder, moreBtn, row, label);
    });

    actions.appendChild(addBtn);
    actions.appendChild(moreBtn);

    row.appendChild(chevron);
    row.appendChild(icon);
    row.appendChild(label);
    row.appendChild(actions);

    row.addEventListener("click", () => {
      if (this.expandedFolders.has(folder.path)) {
        this.expandedFolders.delete(folder.path);
      } else {
        this.expandedFolders.add(folder.path);
      }
      this.render();
    });

    row.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      this._openItemContextMenu(folder, { getBoundingClientRect: () => ({ left: e.clientX, bottom: e.clientY }) }, row, label);
    });

    // Drop target for moving notes into folders
    row.addEventListener("dragover", (e) => {
      if (!this.dragPath || this.dragPath === folder.path) return;
      e.preventDefault();
      row.classList.add("is-drop-target");
    });
    row.addEventListener("dragleave", () => row.classList.remove("is-drop-target"));
    row.addEventListener("drop", (e) => {
      e.preventDefault();
      row.classList.remove("is-drop-target");
      if (this.dragPath && this.dragPath !== folder.path) {
        this.onMoveItem(this.dragPath, folder.path);
      }
      this.dragPath = null;
    });

    wrap.appendChild(row);

    const childrenEl = document.createElement("div");
    childrenEl.className = `tree-children ${isOpen ? "" : "is-collapsed"}`;
    if (folder.children && folder.children.length) {
      this._renderNodes(folder.children, childrenEl, depth + 1);
    }
    wrap.appendChild(childrenEl);
    container.appendChild(wrap);
  }

  _renderNoteNode(note, container, depth) {
    const row = document.createElement("div");
    row.className = `tree-row ${note.path === this.activePath ? "is-active" : ""}`;
    row.style.paddingLeft = `${8 + depth * 14}px`;
    row.draggable = true;
    row.dataset.notePath = note.path;

    const spacer = document.createElement("span");
    spacer.className = "tree-spacer";

    const icon = document.createElement("span");
    icon.className = "tree-icon";
    icon.innerHTML = note.icon || icons.fileText;

    const label = document.createElement("span");
    label.className = "tree-label";
    label.textContent = note.title || note.stem;

    const actions = document.createElement("div");
    actions.className = "tree-row-actions";

    const moreBtn = document.createElement("button");
    moreBtn.type = "button";
    moreBtn.className = "icon-btn icon-btn--xs";
    moreBtn.title = "Page options";
    moreBtn.innerHTML = icons.moreHorizontal;
    moreBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this._openItemContextMenu(note, moreBtn, row, label);
    });
    actions.appendChild(moreBtn);

    row.appendChild(spacer);
    row.appendChild(icon);
    row.appendChild(label);
    row.appendChild(actions);

    row.addEventListener("click", () => this.onSelectNote(note.path));
    row.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      this._openItemContextMenu(note, { getBoundingClientRect: () => ({ left: e.clientX, bottom: e.clientY }) }, row, label);
    });

    row.addEventListener("dragstart", (e) => {
      this.dragPath = note.path;
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", note.path);
    });
    row.addEventListener("dragend", () => {
      this.dragPath = null;
    });

    container.appendChild(row);
  }

  _openItemContextMenu(item, anchor, rowEl, labelEl) {
    const menu = this.contextMenu;
    menu.innerHTML = "";

    const addItem = ({ label, icon, danger = false, onClick }) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `menu-item ${danger ? "is-danger" : ""}`;
      btn.innerHTML = `<span class="menu-icon-sm">${icon}</span><span>${label}</span>`;
      btn.addEventListener("click", () => {
        menu.classList.add("hidden");
        onClick();
      });
      menu.appendChild(btn);
    };

    if (item.type === "folder") {
      addItem({
        label: "New page inside",
        icon: icons.filePlus,
        onClick: () => {
          this.expandedFolders.add(item.path);
          this.onCreateNote(item.path);
        },
      });
      addItem({
        label: "New subfolder",
        icon: icons.folderPlus,
        onClick: () => {
          this.expandedFolders.add(item.path);
          this.onCreateFolder(item.path);
        },
      });
    } else {
      addItem({
        label: "Duplicate page",
        icon: icons.copy,
        onClick: () => this.onDuplicateNote(item.path),
      });
    }

    addItem({
      label: "Rename",
      icon: icons.edit,
      onClick: () => this._startInlineRename(item, labelEl),
    });

    addItem({
      label: "Reveal in Finder",
      icon: icons.externalLink,
      onClick: () => this.onRevealItem(item.path),
    });

    const div = document.createElement("div");
    div.className = "menu-divider";
    menu.appendChild(div);

    addItem({
      label: "Move to Trash",
      icon: icons.trash,
      danger: true,
      onClick: () => this.onDeleteItem(item),
    });

    const rect = anchor.getBoundingClientRect();
    menu.classList.remove("hidden");
    const mRect = menu.getBoundingClientRect();
    menu.style.left = `${Math.min(rect.left, window.innerWidth - mRect.width - 12)}px`;
    menu.style.top = `${Math.min(rect.bottom + 4, window.innerHeight - mRect.height - 12)}px`;
  }

  _startInlineRename(item, labelEl) {
    const currentBase = item.type === "note" ? item.stem : item.name;
    const input = document.createElement("input");
    input.type = "text";
    input.className = "tree-rename-input";
    input.value = currentBase;

    labelEl.replaceWith(input);
    input.focus();
    input.select();

    let committed = false;
    const finish = (save) => {
      if (committed) return;
      committed = true;
      const nextName = input.value.trim();
      if (save && nextName && nextName !== currentBase) {
        this.onRenameItem(item, nextName);
      } else {
        this.render();
      }
    };

    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") finish(true);
      if (e.key === "Escape") finish(false);
    });
    input.addEventListener("blur", () => finish(true));
  }

  _escape(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }
}
