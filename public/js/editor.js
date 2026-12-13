/**
 * Local Notes — Notion-Grade WYSIWYG Block Editor
 * Zero visible markdown syntax, instant triggers, slash commands, bubble toolbar,
 * drag-and-drop block reordering, interactive tables, callouts, and wiki-links.
 */

import { icons } from "./icons.js";
import { api } from "./api.js";
import { genId, inlineMarkdownToHtml, domToInlineMarkdown } from "./markdown.js";

const SLASH_COMMANDS = [
  { id: "paragraph", title: "Text", desc: "Plain body paragraph", icon: "T", keywords: "text paragraph plain" },
  { id: "heading1", title: "Heading 1", desc: "Large section heading", icon: "H1", keywords: "h1 title large heading" },
  { id: "heading2", title: "Heading 2", desc: "Medium section heading", icon: "H2", keywords: "h2 subtitle medium heading" },
  { id: "heading3", title: "Heading 3", desc: "Small section heading", icon: "H3", keywords: "h3 small heading" },
  { id: "todo", title: "To-do list", desc: "Track tasks with checkboxes", svg: icons.checkSquare, keywords: "todo checkbox task checklist" },
  { id: "bullet", title: "Bulleted list", desc: "Clean unordered list", svg: icons.list, keywords: "bullet list ul unordered" },
  { id: "numbered", title: "Numbered list", desc: "Ordered sequence of steps", svg: icons.listOrdered, keywords: "numbered ordered ol steps" },
  { id: "callout", title: "Callout", desc: "Highlight an insight or tip", svg: icons.lightbulb, keywords: "callout note tip info warning box" },
  { id: "quote", title: "Quote", desc: "Capture an editorial quotation", svg: icons.quote, keywords: "quote blockquote citation" },
  { id: "toggle", title: "Toggle list", desc: "Collapsible section for details", svg: icons.chevronRight, keywords: "toggle collapse accordion details" },
  { id: "code", title: "Code block", desc: "Formatted code with copy button", svg: icons.code, keywords: "code snippet programming pre" },
  { id: "table", title: "Table", desc: "Editable structured grid", svg: icons.table, keywords: "table grid columns rows" },
  { id: "divider", title: "Divider", desc: "Subtle horizontal rule", svg: icons.minus, keywords: "divider hr line separator" },
];

const CALLOUT_VARIANTS = ["note", "tip", "info", "warning"];
const CALLOUT_ICONS = {
  note: icons.bookmark,
  tip: icons.lightbulb,
  info: icons.info,
  warning: icons.alertTriangle,
};

const PLACEHOLDERS = {
  paragraph: "Type '/' for commands…",
  heading1: "Heading 1",
  heading2: "Heading 2",
  heading3: "Heading 3",
  bullet: "List item",
  numbered: "List item",
  todo: "To-do",
  quote: "Empty quote",
  callout: "Write a callout…",
  toggle: "Toggle heading",
};

export class BlockEditor {
  constructor({
    container,
    bubbleToolbar,
    slashMenu,
    wikilinkMenu,
    contextMenu,
    onChange,
    onNavigateWikiLink,
    getAllNotes,
    showToast,
  }) {
    this.container = container;
    this.bubbleToolbar = bubbleToolbar;
    this.slashMenu = slashMenu;
    this.wikilinkMenu = wikilinkMenu;
    this.contextMenu = contextMenu;
    this.onChange = onChange;
    this.onNavigateWikiLink = onNavigateWikiLink;
    this.getAllNotes = getAllNotes;
    this.showToast = showToast;

    this.blocks = [];
    this.dragSourceId = null;

    // Slash menu state
    this.slashState = null; // { blockId, filter, selectedIndex }
    // Wikilink menu state
    this.wikiState = null; // { blockId, filter, selectedIndex }

    this._bindGlobalEvents();
  }

  setBlocks(blocks) {
    this.blocks = (blocks && blocks.length ? blocks : [{ id: genId(), type: "paragraph", text: "" }]).map(
      (b) => ({ ...b, id: b.id || genId() })
    );
    this.closeMenus();
    this.renderAll();
  }

  getBlocks() {
    return this.blocks;
  }

  getHeadings() {
    return this.blocks
      .filter((b) => b.type === "heading1" || b.type === "heading2" || b.type === "heading3")
      .map((b) => ({
        id: b.id,
        level: Number(b.type.replace("heading", "")),
        text: (b.text || "").replace(/[*_`~]/g, "").trim() || "Untitled heading",
      }));
  }

  getWordCount() {
    const text = this.blocks
      .map((b) => {
        if (b.type === "table") return (b.rows || []).flat().join(" ");
        return [b.title || "", b.text || "", b.body || ""].join(" ");
      })
      .join(" ")
      .replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, "$2")
      .replace(/\[\[([^\]]+)\]\]/g, "$1")
      .replace(/[*_`~#]/g, "")
      .trim();
    return text ? text.split(/\s+/).length : 0;
  }

  scrollToBlock(blockId) {
    const el = this.container.querySelector(`.block-wrapper[data-id="${blockId}"]`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.style.background = "var(--accent-soft)";
      setTimeout(() => {
        el.style.background = "";
      }, 900);
    }
  }

  focusLastBlockOrCreate() {
    const last = this.blocks[this.blocks.length - 1];
    if (last && last.type === "paragraph" && !last.text) {
      this.focusBlock(last.id, true);
      return;
    }
    const newBlock = { id: genId(), type: "paragraph", text: "" };
    this.blocks.push(newBlock);
    this.renderAll();
    this.focusBlock(newBlock.id, false);
    this.emitChange();
  }

  focusFirstBlock() {
    if (this.blocks.length > 0) {
      this.focusBlock(this.blocks[0].id, false);
    }
  }

  emitChange() {
    if (this.onChange) this.onChange(this.blocks);
  }

  closeMenus() {
    this.slashState = null;
    this.wikiState = null;
    this.slashMenu.classList.add("hidden");
    this.wikilinkMenu.classList.add("hidden");
    this.bubbleToolbar.classList.add("hidden");
  }

  renderAll() {
    this.container.innerHTML = "";
    const numCounters = {};

    this.blocks.forEach((block, index) => {
      if (block.type !== "numbered") {
        Object.keys(numCounters).forEach((k) => delete numCounters[k]);
      }
      let numDisplay = 1;
      if (block.type === "numbered") {
        const lvl = block.indent || 0;
        numCounters[lvl] = (numCounters[lvl] || 0) + 1;
        Object.keys(numCounters).forEach((k) => {
          if (Number(k) > lvl) delete numCounters[k];
        });
        numDisplay = numCounters[lvl];
      }

      const wrapper = this._buildBlockElement(block, index, numDisplay);
      this.container.appendChild(wrapper);
    });
  }

  _updateNumberedLabels() {
    const numCounters = {};
    this.blocks.forEach((block) => {
      if (block.type !== "numbered") {
        Object.keys(numCounters).forEach((k) => delete numCounters[k]);
        return;
      }
      const lvl = block.indent || 0;
      numCounters[lvl] = (numCounters[lvl] || 0) + 1;
      Object.keys(numCounters).forEach((k) => {
        if (Number(k) > lvl) delete numCounters[k];
      });
      const label = this.container.querySelector(
        `.block-wrapper[data-id="${block.id}"] .number-label`
      );
      if (label) label.textContent = `${numCounters[lvl]}.`;
    });
  }

  _buildBlockElement(block, index, numDisplay) {
    const wrapper = document.createElement("div");
    wrapper.className = "block-wrapper";
    wrapper.dataset.id = block.id;
    wrapper.dataset.type = block.type;

    // Left Hover Gutter (+ and Drag Handle)
    const gutter = document.createElement("div");
    gutter.className = "block-gutter";
    gutter.contentEditable = "false";

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "gutter-btn";
    addBtn.title = "Insert block below";
    addBtn.innerHTML = icons.plus;
    addBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const idx = this.blocks.findIndex((b) => b.id === block.id);
      const nb = { id: genId(), type: "paragraph", text: "" };
      this.blocks.splice(idx + 1, 0, nb);
      this.renderAll();
      this.focusBlock(nb.id, false);
      const editable = this._getEditableEl(nb.id);
      if (editable) {
        this._openSlashMenu(nb.id, "", editable);
      }
      this.emitChange();
    });

    const handleBtn = document.createElement("button");
    handleBtn.type = "button";
    handleBtn.className = "gutter-btn gutter-handle";
    handleBtn.title = "Drag to move · Click for options";
    handleBtn.draggable = true;
    handleBtn.innerHTML = icons.grip;

    handleBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this._openBlockContextMenu(block.id, handleBtn);
    });

    handleBtn.addEventListener("dragstart", (e) => {
      this.dragSourceId = block.id;
      wrapper.classList.add("is-dragging");
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", block.id);
    });
    handleBtn.addEventListener("dragend", () => {
      this.dragSourceId = null;
      this.container
        .querySelectorAll(".is-dragging, .drop-before, .drop-after")
        .forEach((el) => el.classList.remove("is-dragging", "drop-before", "drop-after"));
    });

    gutter.appendChild(addBtn);
    gutter.appendChild(handleBtn);
    wrapper.appendChild(gutter);

    // Drag-and-drop drop targets on wrapper
    wrapper.addEventListener("dragover", (e) => {
      if (!this.dragSourceId || this.dragSourceId === block.id) return;
      e.preventDefault();
      const rect = wrapper.getBoundingClientRect();
      const before = e.clientY < rect.top + rect.height / 2;
      wrapper.classList.toggle("drop-before", before);
      wrapper.classList.toggle("drop-after", !before);
    });
    wrapper.addEventListener("dragleave", () => {
      wrapper.classList.remove("drop-before", "drop-after");
    });
    wrapper.addEventListener("drop", (e) => {
      if (!this.dragSourceId || this.dragSourceId === block.id) return;
      e.preventDefault();
      const rect = wrapper.getBoundingClientRect();
      const before = e.clientY < rect.top + rect.height / 2;
      wrapper.classList.remove("drop-before", "drop-after");
      this._moveBlock(this.dragSourceId, block.id, before);
    });

    // Block Body
    const body = document.createElement("div");
    body.className = "block-body";

    switch (block.type) {
      case "divider":
        body.appendChild(this._renderDivider(block));
        break;
      case "code":
        body.appendChild(this._renderCodeBlock(block));
        break;
      case "callout":
        body.appendChild(this._renderCallout(block));
        break;
      case "toggle":
        body.appendChild(this._renderToggle(block));
        break;
      case "table":
        body.appendChild(this._renderTable(block));
        break;
      case "image":
        body.appendChild(this._renderImage(block));
        break;
      case "bullet":
      case "numbered":
      case "todo":
        body.appendChild(this._renderListBlock(block, numDisplay));
        break;
      case "quote":
        body.appendChild(this._renderQuote(block));
        break;
      default:
        body.appendChild(this._createEditable(block));
        break;
    }

    wrapper.appendChild(body);
    return wrapper;
  }

  _createEditable(block, field = "text", placeholderOverride = null) {
    const el = document.createElement("div");
    el.className = "block-editable";
    el.contentEditable = "true";
    el.spellcheck = true;
    el.dataset.field = field;
    el.dataset.placeholder = placeholderOverride ?? (PLACEHOLDERS[block.type] || "");
    el.innerHTML = inlineMarkdownToHtml(block[field] || "");
    this._syncEmptyClass(el);

    el.addEventListener("input", () => this._handleEditableInput(block, el, field));
    el.addEventListener("keydown", (e) => this._handleEditableKeydown(e, block, el, field));
    el.addEventListener("click", (e) => this._handleEditableClick(e));
    el.addEventListener("paste", (e) => this._handlePaste(e, block, el));

    return el;
  }

  _syncEmptyClass(el) {
    const isEmpty = !el.textContent.trim() && !el.querySelector(".wikilink-chip");
    el.classList.toggle("is-empty", isEmpty);
  }

  _renderListBlock(block, numDisplay) {
    const row = document.createElement("div");
    row.className = `list-block ${block.type === "todo" ? "todo-block" : ""} ${
      block.checked ? "is-checked" : ""
    }`;
    row.dataset.indent = String(block.indent || 0);
    row.style.paddingLeft = `${(block.indent || 0) * 24}px`;

    const marker = document.createElement("div");
    marker.className = "list-marker";
    marker.contentEditable = "false";

    if (block.type === "bullet") {
      marker.innerHTML = `<span class="bullet-dot"></span>`;
    } else if (block.type === "numbered") {
      marker.innerHTML = `<span class="number-label">${numDisplay}.</span>`;
    } else if (block.type === "todo") {
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.className = "todo-checkbox";
      cb.checked = !!block.checked;
      cb.addEventListener("change", () => {
        block.checked = cb.checked;
        row.classList.toggle("is-checked", block.checked);
        this.emitChange();
      });
      marker.appendChild(cb);
    }

    row.appendChild(marker);
    row.appendChild(this._createEditable(block));
    return row;
  }

  _renderQuote(block) {
    const q = document.createElement("div");
    q.className = "quote-block";
    q.appendChild(this._createEditable(block));
    return q;
  }

  _renderCallout(block) {
    const card = document.createElement("div");
    card.className = "callout-block";
    card.dataset.variant = block.variant || "note";

    const iconBtn = document.createElement("button");
    iconBtn.type = "button";
    iconBtn.className = "callout-icon-btn";
    iconBtn.title = "Click to cycle callout style (Note / Tip / Info / Warning)";
    iconBtn.innerHTML = CALLOUT_ICONS[block.variant || "note"] || icons.bookmark;
    iconBtn.addEventListener("click", () => {
      const nextIdx = (CALLOUT_VARIANTS.indexOf(block.variant || "note") + 1) % CALLOUT_VARIANTS.length;
      block.variant = CALLOUT_VARIANTS[nextIdx];
      card.dataset.variant = block.variant;
      iconBtn.innerHTML = CALLOUT_ICONS[block.variant];
      this.emitChange();
    });

    const content = document.createElement("div");
    content.className = "callout-content";

    const titleEl = this._createEditable(block, "title", "Callout title (optional)");
    titleEl.classList.add("callout-title");
    const bodyEl = this._createEditable(block, "text", "Write something helpful…");
    bodyEl.classList.add("callout-body");

    content.appendChild(titleEl);
    content.appendChild(bodyEl);
    card.appendChild(iconBtn);
    card.appendChild(content);
    return card;
  }

  _renderToggle(block) {
    const wrap = document.createElement("div");
    wrap.className = `toggle-block ${block.open !== false ? "is-open" : ""}`;

    const headRow = document.createElement("div");
    headRow.className = "toggle-header-row";

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "toggle-btn";
    btn.innerHTML = icons.chevronRight;
    btn.addEventListener("click", () => {
      block.open = block.open === false;
      wrap.classList.toggle("is-open", block.open);
    });

    const titleEl = this._createEditable(block, "text", "Toggle heading");
    headRow.appendChild(btn);
    headRow.appendChild(titleEl);

    const bodyEl = this._createEditable(block, "body", "Hidden toggle details…");
    bodyEl.classList.add("toggle-body");

    wrap.appendChild(headRow);
    wrap.appendChild(bodyEl);
    return wrap;
  }

  _renderCodeBlock(block) {
    const box = document.createElement("div");
    box.className = "code-block";

    const header = document.createElement("div");
    header.className = "code-header";

    const langInput = document.createElement("input");
    langInput.type = "text";
    langInput.className = "code-lang-input";
    langInput.value = block.language || "";
    langInput.placeholder = "plain text";
    langInput.addEventListener("input", () => {
      block.language = langInput.value.trim();
      this.emitChange();
    });

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "code-copy-btn";
    copyBtn.innerHTML = `${icons.copy}<span>Copy</span>`;
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(block.text || "");
        copyBtn.innerHTML = `${icons.check}<span>Copied</span>`;
        setTimeout(() => {
          copyBtn.innerHTML = `${icons.copy}<span>Copy</span>`;
        }, 1600);
      } catch {
        this.showToast("Could not copy to clipboard");
      }
    });

    header.appendChild(langInput);
    header.appendChild(copyBtn);

    const pre = document.createElement("pre");
    pre.className = "code-editor";
    pre.contentEditable = "true";
    pre.spellcheck = false;
    pre.textContent = block.text || "";

    pre.addEventListener("input", () => {
      block.text = pre.textContent;
      this.emitChange();
    });
    pre.addEventListener("keydown", (e) => {
      if (e.key === "Tab") {
        e.preventDefault();
        document.execCommand("insertText", false, "  ");
      } else if (e.key === "Backspace" && !pre.textContent) {
        e.preventDefault();
        this._deleteBlock(block.id);
      } else if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        this._insertParagraphAfter(block.id);
      }
    });

    box.appendChild(header);
    box.appendChild(pre);
    return box;
  }

  _renderDivider(block) {
    const div = document.createElement("div");
    div.className = "divider-block";
    div.tabIndex = 0;
    div.innerHTML = `<div class="divider-line"></div>`;
    div.addEventListener("keydown", (e) => {
      if (e.key === "Backspace" || e.key === "Delete") {
        e.preventDefault();
        this._deleteBlock(block.id);
      } else if (e.key === "Enter") {
        e.preventDefault();
        this._insertParagraphAfter(block.id);
      }
    });
    return div;
  }

  _renderTable(block) {
    if (!block.rows || block.rows.length === 0) {
      block.rows = [
        ["Column 1", "Column 2", "Column 3"],
        ["", "", ""],
      ];
    }
    const wrap = document.createElement("div");
    wrap.className = "table-block";

    const table = document.createElement("table");
    table.className = "md-table";

    block.rows.forEach((rowData, rIdx) => {
      const tr = document.createElement("tr");
      rowData.forEach((cellVal, cIdx) => {
        const cell = document.createElement(rIdx === 0 ? "th" : "td");
        cell.contentEditable = "true";
        cell.innerHTML = inlineMarkdownToHtml(cellVal);
        cell.addEventListener("input", () => {
          block.rows[rIdx][cIdx] = domToInlineMarkdown(cell);
          this.emitChange();
        });
        cell.addEventListener("keydown", (e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            if (rIdx === block.rows.length - 1) {
              block.rows.push(Array(block.rows[0].length).fill(""));
              this.renderAll();
              this.emitChange();
            }
          }
        });
        tr.appendChild(cell);
      });
      table.appendChild(tr);
    });

    const controls = document.createElement("div");
    controls.className = "table-controls";
    const mkBtn = (label, fn) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "table-ctrl-btn";
      b.textContent = label;
      b.addEventListener("click", fn);
      return b;
    };
    controls.appendChild(
      mkBtn("+ Row", () => {
        block.rows.push(Array(block.rows[0].length).fill(""));
        this.renderAll();
        this.emitChange();
      })
    );
    controls.appendChild(
      mkBtn("+ Column", () => {
        block.rows.forEach((r, idx) => r.push(idx === 0 ? `Column ${r.length + 1}` : ""));
        this.renderAll();
        this.emitChange();
      })
    );
    if (block.rows.length > 2) {
      controls.appendChild(
        mkBtn("− Row", () => {
          block.rows.pop();
          this.renderAll();
          this.emitChange();
        })
      );
    }
    if (block.rows[0].length > 1) {
      controls.appendChild(
        mkBtn("− Column", () => {
          block.rows.forEach((r) => r.pop());
          this.renderAll();
          this.emitChange();
        })
      );
    }

    wrap.appendChild(table);
    wrap.appendChild(controls);
    return wrap;
  }

  _renderImage(block) {
    const figure = document.createElement("figure");
    figure.className = "image-block";

    const img = document.createElement("img");
    const isRemote = /^https?:\/\//i.test(block.src || "");
    img.src = isRemote ? block.src : api.assetUrl(block.src || "");
    img.alt = block.alt || "";
    img.loading = "lazy";

    const caption = document.createElement("figcaption");
    caption.className = "image-caption";
    caption.contentEditable = "true";
    caption.textContent = block.alt || "";
    caption.addEventListener("input", () => {
      block.alt = caption.textContent.trim();
      this.emitChange();
    });

    figure.appendChild(img);
    figure.appendChild(caption);
    return figure;
  }

  /* ========================================================================
     Input, Markdown Auto-Convert, Slash Menu & Wikilink Handling
     ======================================================================== */
  _handleEditableInput(block, el, field) {
    this._syncEmptyClass(el);
    const plainText = el.textContent || "";

    // 1. Auto-convert Markdown block prefixes when typing on a paragraph
    if (field === "text" && block.type === "paragraph") {
      if (this._tryBlockAutoConvert(block, plainText)) {
        return;
      }
    }

    // 2. Check Slash Command trigger ("/" at start of empty paragraph)
    if (field === "text" && block.type === "paragraph") {
      if (plainText.startsWith("/") && !plainText.includes("\n")) {
        const filter = plainText.slice(1).trim();
        this._openSlashMenu(block.id, filter, el);
      } else if (this.slashState && this.slashState.blockId === block.id) {
        this.slashState = null;
        this.slashMenu.classList.add("hidden");
      }
    }

    // 3. Check Wiki-link trigger ("[[query")
    const wikiMatch = plainText.match(/\[\[([^\]\n]*)$/);
    if (wikiMatch) {
      this._openWikilinkMenu(block.id, wikiMatch[1], el);
    } else if (this.wikiState && this.wikiState.blockId === block.id) {
      this.wikiState = null;
      this.wikilinkMenu.classList.add("hidden");
    }

    // 4. Inline markdown auto-format (**bold**, *italic*, `code`, ~~strike~~, ==highlight==)
    if (this._tryInlineAutoFormat(el)) {
      block[field] = domToInlineMarkdown(el);
      this.emitChange();
      return;
    }

    block[field] = domToInlineMarkdown(el);
    this.emitChange();
  }

  _tryBlockAutoConvert(block, text) {
    const normalized = text.replace(/\u00A0/g, " ");
    const rules = [
      { re: /^#\s(.*)$/, type: "heading1" },
      { re: /^##\s(.*)$/, type: "heading2" },
      { re: /^###\s(.*)$/, type: "heading3" },
      { re: /^[-*]\s\[([ xX])\]\s(.*)$/, type: "todo", isTodo: true },
      { re: /^\[\]\s(.*)$/, type: "todo", checked: false },
      { re: /^\[[xX]\]\s(.*)$/, type: "todo", checked: true },
      { re: /^[-*+]\s(.*)$/, type: "bullet" },
      { re: /^1\.\s(.*)$/, type: "numbered" },
      { re: /^>\s(.*)$/, type: "quote" },
    ];

    if (/^---$/.test(normalized.trim())) {
      block.type = "divider";
      block.text = "";
      const idx = this.blocks.findIndex((b) => b.id === block.id);
      const nb = { id: genId(), type: "paragraph", text: "" };
      this.blocks.splice(idx + 1, 0, nb);
      this.renderAll();
      this.focusBlock(nb.id, false);
      this.emitChange();
      return true;
    }

    const codeFence = normalized.match(/^```([a-zA-Z0-9_-]*)\s$/);
    if (codeFence) {
      block.type = "code";
      block.language = codeFence[1] || "";
      block.text = "";
      this.renderAll();
      this.focusBlock(block.id, false);
      this.emitChange();
      return true;
    }

    for (const rule of rules) {
      const m = normalized.match(rule.re);
      if (m) {
        block.type = rule.type;
        if (rule.isTodo) {
          block.checked = m[1].toLowerCase() === "x";
          block.text = m[2];
        } else {
          if (rule.checked !== undefined) block.checked = rule.checked;
          block.text = m[1];
        }
        if (rule.type === "bullet" || rule.type === "numbered" || rule.type === "todo") {
          block.indent = 0;
        }
        this.renderAll();
        this.focusBlock(block.id, true);
        this.emitChange();
        return true;
      }
    }
    return false;
  }

  _tryInlineAutoFormat(el) {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !sel.isCollapsed) return false;
    const node = sel.anchorNode;
    if (!node || node.nodeType !== Node.TEXT_NODE) return false;
    const offset = sel.anchorOffset;
    const before = node.textContent.slice(0, offset);

    const patterns = [
      { re: /\*\*([^*\n]+)\*\*$/, tag: "strong" },
      { re: /~~([^~\n]+)~~$/, tag: "s" },
      { re: /==([^=\n]+)==$/, tag: "mark" },
      { re: /`([^`\n]+)`$/, tag: "code" },
      { re: /(?:^|[^*])\*([^*\n]+)\*$/, tag: "em", keepPrefix: true },
    ];

    for (const p of patterns) {
      const m = before.match(p.re);
      if (!m) continue;
      const fullMatch = m[0];
      const innerText = m[1];
      const leadChar = p.keepPrefix && fullMatch[0] !== "*" ? fullMatch[0] : "";
      const startIdx = before.length - fullMatch.length + leadChar.length;

      const textBefore = node.textContent.slice(0, startIdx);
      const textAfter = node.textContent.slice(offset);

      const formatted = document.createElement(p.tag);
      formatted.textContent = innerText;

      const parent = node.parentNode;
      if (textBefore) parent.insertBefore(document.createTextNode(textBefore), node);
      parent.insertBefore(formatted, node);
      const trailingSpace = document.createTextNode(textAfter || "\u00A0");
      parent.insertBefore(trailingSpace, node);
      parent.removeChild(node);

      // Place caret right after formatted element
      const range = document.createRange();
      range.setStart(trailingSpace, textAfter ? 0 : 1);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
      return true;
    }
    return false;
  }

  _handleEditableKeydown(e, block, el, field) {
    // Handle Slash Menu keyboard navigation
    if (this.slashState && this.slashState.blockId === block.id) {
      const filtered = this._getFilteredSlashItems(this.slashState.filter);
      if (e.key === "ArrowDown") {
        e.preventDefault();
        this.slashState.selectedIndex = (this.slashState.selectedIndex + 1) % Math.max(filtered.length, 1);
        this._renderSlashMenuItems();
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        this.slashState.selectedIndex =
          (this.slashState.selectedIndex - 1 + Math.max(filtered.length, 1)) % Math.max(filtered.length, 1);
        this._renderSlashMenuItems();
        return;
      }
      if (e.key === "Enter" && filtered.length > 0) {
        e.preventDefault();
        this._applySlashCommand(block.id, filtered[this.slashState.selectedIndex].id);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        this.slashState = null;
        this.slashMenu.classList.add("hidden");
        return;
      }
    }

    // Handle Wikilink Menu keyboard navigation
    if (this.wikiState && this.wikiState.blockId === block.id) {
      const matches = this._getFilteredWikiNotes(this.wikiState.filter);
      if (e.key === "ArrowDown") {
        e.preventDefault();
        this.wikiState.selectedIndex = (this.wikiState.selectedIndex + 1) % Math.max(matches.length, 1);
        this._renderWikilinkMenuItems();
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        this.wikiState.selectedIndex =
          (this.wikiState.selectedIndex - 1 + Math.max(matches.length, 1)) % Math.max(matches.length, 1);
        this._renderWikilinkMenuItems();
        return;
      }
      if (e.key === "Enter" && matches.length > 0) {
        e.preventDefault();
        this._insertWikiLinkIntoBlock(block, el, field, matches[this.wikiState.selectedIndex].title);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        this.wikiState = null;
        this.wikilinkMenu.classList.add("hidden");
        return;
      }
    }

    // Formatting shortcuts (⌘B, ⌘I, ⌘E, ⌘⇧S)
    if (e.metaKey || e.ctrlKey) {
      const k = e.key.toLowerCase();
      if (k === "b") {
        e.preventDefault();
        this.applyInlineFormat("bold");
        return;
      }
      if (k === "i") {
        e.preventDefault();
        this.applyInlineFormat("italic");
        return;
      }
      if (k === "e") {
        e.preventDefault();
        this.applyInlineFormat("code");
        return;
      }
      if (e.shiftKey && k === "s") {
        e.preventDefault();
        this.applyInlineFormat("strike");
        return;
      }
    }

    // Tab / Shift+Tab nesting for lists
    if (e.key === "Tab" && ["bullet", "numbered", "todo"].includes(block.type)) {
      e.preventDefault();
      const delta = e.shiftKey ? -1 : 1;
      block.indent = Math.max(0, Math.min(3, (block.indent || 0) + delta));
      const row = el.closest(".list-block");
      if (row) {
        row.dataset.indent = String(block.indent);
        row.style.paddingLeft = `${block.indent * 24}px`;
      }
      if (block.type === "numbered") this._updateNumberedLabels();
      this.emitChange();
      return;
    }

    // Enter key behavior (Notion-like block splitting)
    if (e.key === "Enter" && !e.shiftKey) {
      if (block.type === "callout" && field === "title") {
        e.preventDefault();
        const bodyEl = el.parentElement.querySelector(".callout-body");
        if (bodyEl) bodyEl.focus();
        return;
      }
      if (block.type === "toggle" && field === "text") {
        e.preventDefault();
        block.open = true;
        el.closest(".toggle-block")?.classList.add("is-open");
        const bodyEl = el.closest(".toggle-block")?.querySelector(".toggle-body");
        if (bodyEl) bodyEl.focus();
        return;
      }

      e.preventDefault();
      const idx = this.blocks.findIndex((b) => b.id === block.id);

      // Empty list/todo/quote -> convert to plain paragraph
      if (
        ["bullet", "numbered", "todo", "quote"].includes(block.type) &&
        !(block.text || "").trim()
      ) {
        block.type = "paragraph";
        delete block.indent;
        delete block.checked;
        this.renderAll();
        this.focusBlock(block.id, false);
        this.emitChange();
        return;
      }

      // Split text at caret position
      const { beforeHtml, afterHtml } = this._splitElementAtCaret(el);
      const tmpBefore = document.createElement("div");
      tmpBefore.innerHTML = beforeHtml;
      const tmpAfter = document.createElement("div");
      tmpAfter.innerHTML = afterHtml;

      block[field] = domToInlineMarkdown(tmpBefore);
      const afterMd = domToInlineMarkdown(tmpAfter);

      const nextType = ["bullet", "numbered", "todo"].includes(block.type)
        ? block.type
        : "paragraph";
      const newBlock = {
        id: genId(),
        type: nextType,
        text: afterMd,
        ...(nextType === "todo" ? { checked: false } : {}),
        ...(block.indent ? { indent: block.indent } : {}),
      };
      this.blocks.splice(idx + 1, 0, newBlock);
      this.renderAll();
      this.focusBlock(newBlock.id, false);
      this.emitChange();
      return;
    }

    // Backspace at start of block
    if (e.key === "Backspace" && field === "text" && this._isCaretAtStart(el)) {
      const idx = this.blocks.findIndex((b) => b.id === block.id);

      // Unindent list first if indented
      if (["bullet", "numbered", "todo"].includes(block.type) && (block.indent || 0) > 0) {
        e.preventDefault();
        block.indent -= 1;
        this.renderAll();
        this.focusBlock(block.id, false);
        this.emitChange();
        return;
      }

      // Convert non-paragraph block back to paragraph
      if (block.type !== "paragraph") {
        e.preventDefault();
        block.type = "paragraph";
        delete block.indent;
        delete block.checked;
        this.renderAll();
        this.focusBlock(block.id, false);
        this.emitChange();
        return;
      }

      // Merge with previous block
      if (idx > 0) {
        e.preventDefault();
        const prev = this.blocks[idx - 1];
        if (["divider", "code", "table", "image"].includes(prev.type)) {
          if (!(block.text || "").trim()) {
            this.blocks.splice(idx, 1);
            this.renderAll();
            this.emitChange();
          }
          return;
        }
        const prevLen = (prev.text || "").length;
        prev.text = (prev.text || "") + (block.text || "");
        this.blocks.splice(idx, 1);
        this.renderAll();
        this.focusBlock(prev.id, true);
        // If merged text existed, keep smooth UX at end of previous
        if (prevLen >= 0) this.emitChange();
      }
      return;
    }

    // ArrowUp / ArrowDown across adjacent blocks
    if (e.key === "ArrowUp" && this._isCaretAtStart(el)) {
      const idx = this.blocks.findIndex((b) => b.id === block.id);
      if (idx > 0) {
        e.preventDefault();
        this.focusBlock(this.blocks[idx - 1].id, true);
      }
    } else if (e.key === "ArrowDown" && this._isCaretAtEnd(el)) {
      const idx = this.blocks.findIndex((b) => b.id === block.id);
      if (idx < this.blocks.length - 1) {
        e.preventDefault();
        this.focusBlock(this.blocks[idx + 1].id, false);
      }
    }
  }

  _handleEditableClick(e) {
    const chip = e.target.closest(".wikilink-chip");
    if (chip) {
      e.preventDefault();
      e.stopPropagation();
      const target = chip.dataset.target;
      if (target && this.onNavigateWikiLink) {
        this.onNavigateWikiLink(target);
      }
      return;
    }
    const link = e.target.closest("a.md-link");
    if (link) {
      e.preventDefault();
      const href = link.dataset.href || link.getAttribute("href");
      if (href && /^https?:\/\//i.test(href)) {
        window.open(href, "_blank", "noopener");
      } else if (href && this.onNavigateWikiLink) {
        this.onNavigateWikiLink(href.replace(/\.md$/i, ""));
      }
    }
  }

  _handlePaste(e, block, el) {
    const text = e.clipboardData?.getData("text/plain");
    if (!text) return;
    e.preventDefault();
    const lines = text.replace(/\r\n/g, "\n").split("\n");
    if (lines.length === 1) {
      document.execCommand("insertText", false, text);
      return;
    }
    // Multi-line paste -> split cleanly into blocks
    const idx = this.blocks.findIndex((b) => b.id === block.id);
    const first = lines[0];
    document.execCommand("insertText", false, first);
    block.text = domToInlineMarkdown(el);

    const newBlocks = lines
      .slice(1)
      .filter((l) => l.trim().length > 0)
      .map((l) => ({ id: genId(), type: "paragraph", text: l }));
    this.blocks.splice(idx + 1, 0, ...newBlocks);
    this.renderAll();
    const lastId = newBlocks.length ? newBlocks[newBlocks.length - 1].id : block.id;
    this.focusBlock(lastId, true);
    this.emitChange();
  }

  /* ========================================================================
     Slash Menu
     ======================================================================== */
  _openSlashMenu(blockId, filter, anchorEl) {
    this.slashState = { blockId, filter, selectedIndex: 0 };
    this._renderSlashMenuItems();
    const rect = anchorEl.getBoundingClientRect();
    const menuH = 340;
    const top =
      rect.bottom + menuH > window.innerHeight
        ? Math.max(12, rect.top - menuH - 6)
        : rect.bottom + 6;
    this.slashMenu.style.left = `${Math.min(rect.left, window.innerWidth - 300)}px`;
    this.slashMenu.style.top = `${top}px`;
    this.slashMenu.classList.remove("hidden");
  }

  _getFilteredSlashItems(filter) {
    const q = (filter || "").toLowerCase();
    if (!q) return SLASH_COMMANDS;
    return SLASH_COMMANDS.filter(
      (c) => c.title.toLowerCase().includes(q) || c.keywords.includes(q)
    );
  }

  _renderSlashMenuItems() {
    if (!this.slashState) return;
    const items = this._getFilteredSlashItems(this.slashState.filter);
    if (this.slashState.selectedIndex >= items.length) {
      this.slashState.selectedIndex = 0;
    }

    if (items.length === 0) {
      this.slashMenu.innerHTML = `<div class="menu-section-label">No matching blocks</div>`;
      return;
    }

    this.slashMenu.innerHTML = `<div class="menu-section-label">Basic blocks</div>`;
    items.forEach((item, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `menu-item ${idx === this.slashState.selectedIndex ? "is-selected" : ""}`;
      btn.innerHTML = `
        <span class="slash-item-icon">${item.svg || item.icon}</span>
        <span class="slash-item-text">
          <span class="slash-item-title">${item.title}</span>
          <span class="slash-item-desc">${item.desc}</span>
        </span>
      `;
      btn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        this._applySlashCommand(this.slashState.blockId, item.id);
      });
      this.slashMenu.appendChild(btn);
    });
  }

  _applySlashCommand(blockId, type) {
    const block = this.blocks.find((b) => b.id === blockId);
    if (!block) return;

    this.slashState = null;
    this.slashMenu.classList.add("hidden");

    block.type = type;
    block.text = "";
    if (type === "todo") block.checked = false;
    if (type === "callout") {
      block.variant = "tip";
      block.title = "";
    }
    if (type === "toggle") {
      block.body = "";
      block.open = true;
    }
    if (type === "code") block.language = "";
    if (type === "table") {
      block.rows = [
        ["Column 1", "Column 2", "Column 3"],
        ["", "", ""],
      ];
    }

    if (type === "divider") {
      const idx = this.blocks.findIndex((b) => b.id === blockId);
      const nb = { id: genId(), type: "paragraph", text: "" };
      this.blocks.splice(idx + 1, 0, nb);
      this.renderAll();
      this.focusBlock(nb.id, false);
    } else {
      this.renderAll();
      this.focusBlock(block.id, false);
    }
    this.emitChange();
  }

  /* ========================================================================
     Wikilink Autocomplete ([[...)
     ======================================================================== */
  _openWikilinkMenu(blockId, filter, anchorEl) {
    this.wikiState = { blockId, filter, selectedIndex: 0 };
    this._renderWikilinkMenuItems();
    const rect = anchorEl.getBoundingClientRect();
    this.wikilinkMenu.style.left = `${Math.min(rect.left + 20, window.innerWidth - 300)}px`;
    this.wikilinkMenu.style.top = `${Math.min(rect.bottom + 6, window.innerHeight - 280)}px`;
    this.wikilinkMenu.classList.remove("hidden");
  }

  _getFilteredWikiNotes(filter) {
    const q = (filter || "").toLowerCase().trim();
    const all = this.getAllNotes ? this.getAllNotes() : [];
    const matched = q
      ? all.filter((n) => n.title.toLowerCase().includes(q))
      : all.slice(0, 8);
    if (q && !matched.some((n) => n.title.toLowerCase() === q)) {
      matched.push({ title: filter.trim(), isNew: true });
    }
    return matched.slice(0, 8);
  }

  _renderWikilinkMenuItems() {
    if (!this.wikiState) return;
    const notes = this._getFilteredWikiNotes(this.wikiState.filter);
    this.wikilinkMenu.innerHTML = `<div class="menu-section-label">Link to page</div>`;
    notes.forEach((n, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `menu-item ${idx === this.wikiState.selectedIndex ? "is-selected" : ""}`;
      btn.innerHTML = `
        <span class="menu-icon-sm">${n.icon || icons.fileText}</span>
        <span class="slash-item-text">
          <span class="slash-item-title">${n.isNew ? `Create "${n.title}"` : n.title}</span>
        </span>
      `;
      btn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        const blk = this.blocks.find((b) => b.id === this.wikiState.blockId);
        const editable = this._getEditableEl(this.wikiState.blockId);
        if (blk && editable) {
          this._insertWikiLinkIntoBlock(blk, editable, "text", n.title);
        }
      });
      this.wikilinkMenu.appendChild(btn);
    });
  }

  _insertWikiLinkIntoBlock(block, el, field, targetTitle) {
    const md = domToInlineMarkdown(el);
    const updated = md.replace(/\[\[[^\]\n]*$/, `[[${targetTitle}]] `);
    block[field] = updated;
    this.wikiState = null;
    this.wikilinkMenu.classList.add("hidden");
    el.innerHTML = inlineMarkdownToHtml(updated);
    this._syncEmptyClass(el);
    this._placeCaretAtEnd(el);
    this.emitChange();
  }

  /* ========================================================================
     Floating Formatting Toolbar (Bubble Menu)
     ======================================================================== */
  _bindGlobalEvents() {
    document.addEventListener("selectionchange", () => {
      requestAnimationFrame(() => this._updateBubbleToolbar());
    });

    this.bubbleToolbar.addEventListener("mousedown", (e) => {
      e.preventDefault(); // Keep text selection alive!
      const btn = e.target.closest("[data-cmd]");
      if (btn) {
        this.applyInlineFormat(btn.dataset.cmd);
      }
    });

    document.addEventListener("mousedown", (e) => {
      if (!this.slashMenu.contains(e.target)) {
        this.slashState = null;
        this.slashMenu.classList.add("hidden");
      }
      if (!this.wikilinkMenu.contains(e.target)) {
        this.wikiState = null;
        this.wikilinkMenu.classList.add("hidden");
      }
    });
  }

  _updateBubbleToolbar() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) {
      this.bubbleToolbar.classList.add("hidden");
      return;
    }
    const anchor = sel.anchorNode;
    const editable =
      anchor && (anchor.nodeType === 1 ? anchor : anchor.parentElement)?.closest(".block-editable");
    if (!editable || !this.container.contains(editable)) {
      this.bubbleToolbar.classList.add("hidden");
      return;
    }
    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (!rect || rect.width === 0) {
      this.bubbleToolbar.classList.add("hidden");
      return;
    }

    this.bubbleToolbar.classList.remove("hidden");
    const tbRect = this.bubbleToolbar.getBoundingClientRect();
    const left = Math.max(
      12,
      Math.min(rect.left + rect.width / 2 - tbRect.width / 2, window.innerWidth - tbRect.width - 12)
    );
    const top = Math.max(12, rect.top - tbRect.height - 9);
    this.bubbleToolbar.style.left = `${left}px`;
    this.bubbleToolbar.style.top = `${top}px`;
  }

  applyInlineFormat(cmd) {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const anchor = sel.anchorNode;
    const editable =
      anchor && (anchor.nodeType === 1 ? anchor : anchor.parentElement)?.closest(".block-editable");
    if (!editable) return;

    if (cmd === "bold") {
      document.execCommand("bold");
    } else if (cmd === "italic") {
      document.execCommand("italic");
    } else if (cmd === "strike") {
      document.execCommand("strikeThrough");
    } else if (cmd === "code" || cmd === "highlight") {
      const tagName = cmd === "code" ? "code" : "mark";
      const range = sel.getRangeAt(0);
      const existing = range.commonAncestorContainer.parentElement?.closest(tagName);
      if (existing && editable.contains(existing)) {
        const textNode = document.createTextNode(existing.textContent);
        existing.parentNode.replaceChild(textNode, existing);
      } else {
        const wrapper = document.createElement(tagName);
        wrapper.textContent = range.toString();
        range.deleteContents();
        range.insertNode(wrapper);
      }
    } else if (cmd === "link") {
      const range = sel.getRangeAt(0);
      const selectedText = range.toString();
      const url = window.prompt("Enter URL or note title:", "https://");
      if (!url || !url.trim()) return;
      const clean = url.trim();
      if (/^https?:\/\//i.test(clean)) {
        const a = document.createElement("a");
        a.className = "md-link";
        a.href = clean;
        a.dataset.href = clean;
        a.textContent = selectedText || clean;
        range.deleteContents();
        range.insertNode(a);
      } else {
        const chip = document.createElement("span");
        chip.className = "wikilink-chip";
        chip.contentEditable = "false";
        chip.dataset.target = clean;
        chip.dataset.alias = selectedText && selectedText !== clean ? selectedText : "";
        chip.textContent = selectedText || clean;
        range.deleteContents();
        range.insertNode(chip);
      }
    }

    const blockWrapper = editable.closest(".block-wrapper");
    const block = this.blocks.find((b) => b.id === blockWrapper?.dataset.id);
    if (block) {
      const field = editable.dataset.field || "text";
      block[field] = domToInlineMarkdown(editable);
      this.emitChange();
    }
    this.bubbleToolbar.classList.add("hidden");
  }

  /* ========================================================================
     Block Handle Context Menu & Block Manipulation
     ======================================================================== */
  _openBlockContextMenu(blockId, anchorBtn) {
    const block = this.blocks.find((b) => b.id === blockId);
    const idx = this.blocks.findIndex((b) => b.id === blockId);
    if (!block) return;

    const menu = this.contextMenu;
    menu.innerHTML = "";

    const addHeader = (text) => {
      const h = document.createElement("div");
      h.className = "menu-section-label";
      h.textContent = text;
      menu.appendChild(h);
    };
    const addDivider = () => {
      const d = document.createElement("div");
      d.className = "menu-divider";
      menu.appendChild(d);
    };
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

    addHeader("Turn into");
    const turnOptions = [
      { type: "paragraph", label: "Text", icon: icons.alignLeft },
      { type: "heading1", label: "Heading 1", icon: icons.hash },
      { type: "heading2", label: "Heading 2", icon: icons.hash },
      { type: "todo", label: "To-do list", icon: icons.checkSquare },
      { type: "bullet", label: "Bulleted list", icon: icons.list },
      { type: "callout", label: "Callout", icon: icons.lightbulb },
      { type: "quote", label: "Quote", icon: icons.quote },
    ];
    turnOptions.forEach((opt) => {
      if (opt.type === block.type) return;
      addItem({
        label: opt.label,
        icon: opt.icon,
        onClick: () => {
          block.type = opt.type;
          if (opt.type === "todo" && block.checked === undefined) block.checked = false;
          if (opt.type === "callout" && !block.variant) block.variant = "note";
          this.renderAll();
          this.focusBlock(block.id, true);
          this.emitChange();
        },
      });
    });

    addDivider();
    if (idx > 0) {
      addItem({
        label: "Move up",
        icon: icons.arrowUp,
        onClick: () => this._moveBlock(block.id, this.blocks[idx - 1].id, true),
      });
    }
    if (idx < this.blocks.length - 1) {
      addItem({
        label: "Move down",
        icon: icons.arrowDown,
        onClick: () => this._moveBlock(block.id, this.blocks[idx + 1].id, false),
      });
    }
    addItem({
      label: "Duplicate",
      icon: icons.copy,
      onClick: () => {
        const clone = JSON.parse(JSON.stringify(block));
        clone.id = genId();
        this.blocks.splice(idx + 1, 0, clone);
        this.renderAll();
        this.emitChange();
      },
    });
    addItem({
      label: "Delete block",
      icon: icons.trash,
      danger: true,
      onClick: () => this._deleteBlock(block.id),
    });

    const rect = anchorBtn.getBoundingClientRect();
    menu.classList.remove("hidden");
    const mRect = menu.getBoundingClientRect();
    menu.style.left = `${Math.min(rect.left, window.innerWidth - mRect.width - 12)}px`;
    menu.style.top = `${Math.min(rect.bottom + 4, window.innerHeight - mRect.height - 12)}px`;
  }

  _moveBlock(sourceId, targetId, insertBefore) {
    const srcIdx = this.blocks.findIndex((b) => b.id === sourceId);
    if (srcIdx === -1) return;
    const [item] = this.blocks.splice(srcIdx, 1);
    let tgtIdx = this.blocks.findIndex((b) => b.id === targetId);
    if (tgtIdx === -1) {
      this.blocks.push(item);
    } else {
      if (!insertBefore) tgtIdx += 1;
      this.blocks.splice(tgtIdx, 0, item);
    }
    this.renderAll();
    this.emitChange();
  }

  _deleteBlock(blockId) {
    const idx = this.blocks.findIndex((b) => b.id === blockId);
    if (idx === -1) return;
    this.blocks.splice(idx, 1);
    if (this.blocks.length === 0) {
      this.blocks.push({ id: genId(), type: "paragraph", text: "" });
    }
    this.renderAll();
    const focusIdx = Math.max(0, idx - 1);
    this.focusBlock(this.blocks[focusIdx].id, true);
    this.emitChange();
  }

  _insertParagraphAfter(blockId) {
    const idx = this.blocks.findIndex((b) => b.id === blockId);
    const nb = { id: genId(), type: "paragraph", text: "" };
    this.blocks.splice(idx + 1, 0, nb);
    this.renderAll();
    this.focusBlock(nb.id, false);
    this.emitChange();
  }

  /* ========================================================================
     Caret & Focus Helpers
     ======================================================================== */
  _getEditableEl(blockId) {
    const wrapper = this.container.querySelector(`.block-wrapper[data-id="${blockId}"]`);
    if (!wrapper) return null;
    return wrapper.querySelector(".block-editable, .code-editor, td[contenteditable], th[contenteditable]");
  }

  focusBlock(blockId, toEnd = false) {
    const el = this._getEditableEl(blockId);
    if (!el) return;
    el.focus();
    if (toEnd) {
      this._placeCaretAtEnd(el);
    } else {
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(true);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
  }

  _placeCaretAtEnd(el) {
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }

  _isCaretAtStart(el) {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !sel.isCollapsed) return false;
    const range = sel.getRangeAt(0);
    const preRange = document.createRange();
    preRange.selectNodeContents(el);
    preRange.setEnd(range.startContainer, range.startOffset);
    return preRange.toString().length === 0;
  }

  _isCaretAtEnd(el) {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !sel.isCollapsed) return false;
    const range = sel.getRangeAt(0);
    const postRange = document.createRange();
    postRange.selectNodeContents(el);
    postRange.setStart(range.endContainer, range.endOffset);
    return postRange.toString().length === 0;
  }

  _splitElementAtCaret(el) {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) {
      return { beforeHtml: el.innerHTML, afterHtml: "" };
    }
    const range = sel.getRangeAt(0);

    const beforeRange = document.createRange();
    beforeRange.selectNodeContents(el);
    beforeRange.setEnd(range.startContainer, range.startOffset);

    const afterRange = document.createRange();
    afterRange.selectNodeContents(el);
    afterRange.setStart(range.endContainer, range.endOffset);

    const beforeDiv = document.createElement("div");
    beforeDiv.appendChild(beforeRange.cloneContents());
    const afterDiv = document.createElement("div");
    afterDiv.appendChild(afterRange.cloneContents());

    return { beforeHtml: beforeDiv.innerHTML, afterHtml: afterDiv.innerHTML };
  }
}
