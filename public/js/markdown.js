/**
 * Local Notes — Clean Markdown <-> Structured Block AST Engine
 * Preserves Obsidian compatibility (YAML frontmatter, [[wikilinks]], > [!callout], tables, tasks).
 */

let blockCounter = 0;
export function genId() {
  blockCounter += 1;
  return `blk_${Date.now().toString(36)}_${blockCounter}`;
}

export function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Convert inline Markdown string into rich editable HTML (zero raw markdown syntax shown).
 */
export function inlineMarkdownToHtml(md) {
  if (!md) return "";
  // Stash inline code spans and [[wikilinks]] BEFORE escaping so `&`, `*`, `_` inside them are escaped exactly once
  const tokens = [];
  const stash = (html) => {
    const idx = tokens.length;
    tokens.push(html);
    return `\uE000TOK${idx}\uE001`;
  };

  let text = String(md).replace(/`([^`\n]+)`/g, (_, inner) =>
    stash(`<code>${escapeHtml(inner)}</code>`)
  );

  // Obsidian [[wikilinks]] and [[target|alias]]
  text = text.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target, alias) => {
    const cleanTarget = target.trim();
    const cleanAlias = alias ? alias.trim() : "";
    const label = cleanAlias || cleanTarget;
    return stash(
      `<span class="wikilink-chip" contenteditable="false" data-target="${escapeHtml(cleanTarget)}" data-alias="${escapeHtml(cleanAlias)}">${escapeHtml(label)}</span>`
    );
  });

  // Escape remaining raw HTML characters
  text = escapeHtml(text);

  // Standard markdown links [label](url)
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => {
    return `<a class="md-link" href="${href}" data-href="${href}">${label}</a>`;
  });

  // Bold + Italic ***text***
  text = text.replace(/\*\*\*([^*\n]+)\*\*\*/g, "<strong><em>$1</em></strong>");
  // Bold **text** or __text__
  text = text.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  text = text.replace(/__([^_\n]+)__/g, "<strong>$1</strong>");
  // Highlight ==text==
  text = text.replace(/==([^=\n]+)==/g, "<mark>$1</mark>");
  // Strikethrough ~~text~~
  text = text.replace(/~~([^~\n]+)~~/g, "<s>$1</s>");
  // Italic *text*
  text = text.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");

  // Restore stashed code & wikilink tokens
  text = text.replace(/\uE000TOK(\d+)\uE001/g, (_, idx) => tokens[Number(idx)] || "");
  return text;
}

/**
 * Convert an editable DOM element's contents back into clean inline Markdown.
 */
export function domToInlineMarkdown(root) {
  if (!root) return "";

  function walk(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      return node.textContent.replace(/\u00A0/g, " ");
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return "";

    const tag = node.tagName.toLowerCase();
    if (node.classList && node.classList.contains("wikilink-chip")) {
      const target = node.dataset.target || node.textContent.trim();
      const alias = node.dataset.alias || "";
      return alias && alias !== target ? `[[${target}|${alias}]]` : `[[${target}]]`;
    }
    if (tag === "br") return "\n";

    let inner = "";
    for (const child of node.childNodes) {
      inner += walk(child);
    }

    if (!inner) return "";
    if (tag === "strong" || tag === "b") return `**${inner}**`;
    if (tag === "em" || tag === "i") return `*${inner}*`;
    if (tag === "s" || tag === "del" || tag === "strike") return `~~${inner}~~`;
    if (tag === "code") return `\`${inner}\``;
    if (tag === "mark") return `==${inner}==`;
    if (tag === "a") {
      const href = node.dataset.href || node.getAttribute("href") || "";
      return href ? `[${inner}](${href})` : inner;
    }
    return inner;
  }

  let out = "";
  for (const child of root.childNodes) {
    out += walk(child);
  }
  // Remove trailing phantom line break that browsers insert in contenteditable
  return out.replace(/\n$/, "");
}

/**
 * Parse YAML frontmatter block into structured { frontmatter, body }.
 */
export function parseFrontmatter(rawText) {
  const normalized = rawText.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) {
    return { frontmatter: [], body: normalized };
  }
  const endMatch = normalized.indexOf("\n---", 3);
  if (endMatch === -1) {
    return { frontmatter: [], body: normalized };
  }
  const yamlText = normalized.slice(4, endMatch);
  const body = normalized.slice(endMatch + 4).replace(/^\n+/, "");

  const props = [];
  const lines = yamlText.split("\n");
  let currentListProp = null;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (currentListProp && /^\s*-\s+/.test(rawLine)) {
      const val = rawLine.replace(/^\s*-\s+/, "").trim().replace(/^["']|["']$/g, "");
      if (val) currentListProp.value.push(val);
      continue;
    }
    currentListProp = null;
    const colonIdx = rawLine.indexOf(":");
    if (colonIdx === -1) continue;
    const key = rawLine.slice(0, colonIdx).trim();
    const rawVal = rawLine.slice(colonIdx + 1).trim();

    if (!rawVal) {
      // Potentially a multi-line YAML array (like tags)
      const prop = { key, value: [], isArray: true };
      props.push(prop);
      currentListProp = prop;
    } else if (rawVal.startsWith("[") && rawVal.endsWith("]")) {
      const items = rawVal
        .slice(1, -1)
        .split(",")
        .map((s) => s.trim().replace(/^["']|["']$/g, ""))
        .filter(Boolean);
      props.push({ key, value: items, isArray: true });
    } else {
      const cleanVal = rawVal.replace(/^["']|["']$/g, "");
      props.push({ key, value: cleanVal, isArray: false });
    }
  }

  // Convert empty arrays that weren't actually tags back to empty string
  for (const p of props) {
    if (p.isArray && p.value.length === 0 && p.key.toLowerCase() !== "tags") {
      p.isArray = false;
      p.value = "";
    }
  }

  return { frontmatter: props, body };
}

/**
 * Serialize frontmatter array back into clean YAML.
 */
export function serializeFrontmatter(props) {
  const valid = (props || []).filter((p) => {
    if (!p.key || !p.key.trim()) return false;
    if (p.isArray) return Array.isArray(p.value) && p.value.length > 0;
    return String(p.value || "").trim() !== "";
  });
  if (valid.length === 0) return "";
  const lines = ["---"];
  for (const p of valid) {
    if (p.isArray) {
      lines.push(`${p.key}: [${p.value.join(", ")}]`);
    } else {
      const str = String(p.value);
      const needsQuotes = /[:#\[\]{},&*!|>'"%@`]/.test(str) && !/^[\p{Emoji}\s]+$/u.test(str);
      lines.push(`${p.key}: ${needsQuotes ? `"${str.replace(/"/g, '\\"')}"` : str}`);
    }
  }
  lines.push("---", "");
  return lines.join("\n");
}

function isTableSeparator(line) {
  return /^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/.test(line);
}

function splitTableRow(line) {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);
  return trimmed.split("|").map((cell) => cell.trim());
}

/**
 * Parse Markdown document into { frontmatter, blocks }.
 */
export function parseMarkdownDocument(rawText) {
  const { frontmatter, body } = parseFrontmatter(rawText || "");
  const lines = body.split("\n");
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // 1. Fenced Code Block
    const codeMatch = line.match(/^```([^\s`]*)\s*$/);
    if (codeMatch) {
      const language = codeMatch[1] || "";
      const codeLines = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({
        id: genId(),
        type: "code",
        language,
        text: codeLines.join("\n"),
      });
      continue;
    }

    // 2. Toggle Block (<details><summary>...)
    const detailsMatch = trimmed.match(/^<details(?:\s+open)?>\s*<summary>(.*?)<\/summary>\s*$/i);
    if (detailsMatch) {
      const title = detailsMatch[1].trim();
      const bodyLines = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().toLowerCase().startsWith("</details>")) {
        bodyLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({
        id: genId(),
        type: "toggle",
        text: title,
        body: bodyLines.join("\n").trim(),
        open: true,
      });
      continue;
    }

    // 3. Horizontal Divider
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ id: genId(), type: "divider", text: "" });
      i += 1;
      continue;
    }

    // 4. Headings
    const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      const level = Math.min(headingMatch[1].length, 3);
      blocks.push({
        id: genId(),
        type: `heading${level}`,
        text: headingMatch[2].trim(),
      });
      i += 1;
      continue;
    }

    // 5. Image Block: ![alt](src) or Obsidian ![[image.png]]
    const mdImgMatch = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (mdImgMatch) {
      blocks.push({
        id: genId(),
        type: "image",
        alt: mdImgMatch[1],
        src: mdImgMatch[2].trim(),
        wiki: false,
      });
      i += 1;
      continue;
    }
    const wikiImgMatch = trimmed.match(/^!\[\[([^\]]+)\]\]$/);
    if (wikiImgMatch) {
      blocks.push({
        id: genId(),
        type: "image",
        alt: "",
        src: wikiImgMatch[1].trim(),
        wiki: true,
      });
      i += 1;
      continue;
    }

    // 6. GFM Table
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const header = splitTableRow(line);
      const rows = [header];
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        const row = splitTableRow(lines[i]);
        while (row.length < header.length) row.push("");
        rows.push(row.slice(0, header.length));
        i += 1;
      }
      blocks.push({ id: genId(), type: "table", rows });
      continue;
    }

    // 7. Obsidian Callout > [!variant] Title
    const calloutMatch = line.match(/^>\s*\[!([a-zA-Z]+)\]\s*(.*)$/);
    if (calloutMatch) {
      const rawVar = calloutMatch[1].toLowerCase();
      const variant = ["tip", "info", "warning", "note"].includes(rawVar)
        ? rawVar
        : rawVar === "caution" || rawVar === "danger"
        ? "warning"
        : rawVar === "hint" || rawVar === "success"
        ? "tip"
        : "note";
      const title = calloutMatch[2].trim();
      const calloutLines = [];
      i += 1;
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        calloutLines.push(lines[i].replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push({
        id: genId(),
        type: "callout",
        variant,
        title,
        text: calloutLines.join("\n").trim(),
      });
      continue;
    }

    // 8. Blockquote
    if (/^>\s?/.test(line)) {
      const quoteLines = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push({
        id: genId(),
        type: "quote",
        text: quoteLines.join("\n").trim(),
      });
      continue;
    }

    // 9. Todo Checkbox List (- [ ] or - [x])
    const todoMatch = line.match(/^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/);
    if (todoMatch) {
      const indent = Math.min(Math.floor(todoMatch[1].length / 2), 3);
      blocks.push({
        id: genId(),
        type: "todo",
        checked: todoMatch[2].toLowerCase() === "x",
        indent,
        text: todoMatch[3],
      });
      i += 1;
      continue;
    }

    // 10. Bulleted List
    const bulletMatch = line.match(/^(\s*)[-*+]\s+(.*)$/);
    if (bulletMatch) {
      const indent = Math.min(Math.floor(bulletMatch[1].length / 2), 3);
      blocks.push({
        id: genId(),
        type: "bullet",
        indent,
        text: bulletMatch[2],
      });
      i += 1;
      continue;
    }

    // 11. Numbered List
    const numMatch = line.match(/^(\s*)\d+\.\s+(.*)$/);
    if (numMatch) {
      const indent = Math.min(Math.floor(numMatch[1].length / 2), 3);
      blocks.push({
        id: genId(),
        type: "numbered",
        indent,
        text: numMatch[2],
      });
      i += 1;
      continue;
    }

    // 12. Standard Paragraph (collect consecutive plain lines)
    const paraLines = [line];
    i += 1;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,6}\s|```|>\s?|\s*[-*+]\s|\s*\d+\.\s|(-{3,}|\*{3,}|_{3,})$|<details|!\[)/.test(lines[i]) &&
      !(lines[i].includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push({
      id: genId(),
      type: "paragraph",
      text: paraLines.join("\n"),
    });
  }

  if (blocks.length === 0) {
    blocks.push({ id: genId(), type: "paragraph", text: "" });
  }

  return { frontmatter, blocks };
}

/**
 * Serialize { frontmatter, blocks } back to clean, standard, Obsidian-compatible Markdown.
 */
export function serializeMarkdownDocument(frontmatter, blocks) {
  const fm = serializeFrontmatter(frontmatter);
  const out = [];
  let numberedCounters = {};

  for (let idx = 0; idx < blocks.length; idx++) {
    const b = blocks[idx];
    const prev = idx > 0 ? blocks[idx - 1] : null;
    const isList = (t) => t === "bullet" || t === "numbered" || t === "todo";

    if (b.type !== "numbered") {
      numberedCounters = {};
    }

    // Insert clean blank line between distinct block groups (tight spacing inside lists)
    if (prev && !(isList(prev.type) && prev.type === b.type)) {
      out.push("");
    }

    const pad = "  ".repeat(b.indent || 0);

    switch (b.type) {
      case "heading1":
        out.push(`# ${b.text || ""}`);
        break;
      case "heading2":
        out.push(`## ${b.text || ""}`);
        break;
      case "heading3":
        out.push(`### ${b.text || ""}`);
        break;
      case "bullet":
        out.push(`${pad}- ${b.text || ""}`);
        break;
      case "todo":
        out.push(`${pad}- [${b.checked ? "x" : " "}] ${b.text || ""}`);
        break;
      case "numbered": {
        const lvl = b.indent || 0;
        numberedCounters[lvl] = (numberedCounters[lvl] || 0) + 1;
        // Reset deeper counters
        Object.keys(numberedCounters).forEach((k) => {
          if (Number(k) > lvl) delete numberedCounters[k];
        });
        out.push(`${pad}${numberedCounters[lvl]}. ${b.text || ""}`);
        break;
      }
      case "quote": {
        const qLines = String(b.text || "").split("\n");
        out.push(qLines.map((l) => `> ${l}`).join("\n"));
        break;
      }
      case "callout": {
        const header = `> [!${b.variant || "note"}]${b.title ? " " + b.title : ""}`;
        const bodyLines = String(b.text || "")
          .split("\n")
          .filter((l, idxLine, arr) => l.length > 0 || arr.length > 1)
          .map((l) => `> ${l}`);
        out.push([header, ...bodyLines].join("\n"));
        break;
      }
      case "toggle": {
        out.push(`<details><summary>${b.text || "Toggle"}</summary>\n\n${b.body || ""}\n</details>`);
        break;
      }
      case "code":
        out.push(`\`\`\`${b.language || ""}\n${b.text || ""}\n\`\`\``);
        break;
      case "divider":
        out.push("---");
        break;
      case "image":
        if (b.wiki) {
          out.push(`![[${b.src || ""}]]`);
        } else {
          out.push(`![${b.alt || ""}](${b.src || ""})`);
        }
        break;
      case "table": {
        const rows = b.rows && b.rows.length ? b.rows : [["Column 1", "Column 2"], ["", ""]];
        const colCount = rows[0].length;
        const fmtRow = (r) => `| ${r.map((c) => String(c || "").replace(/\|/g, "\\|")).join(" | ")} |`;
        out.push(fmtRow(rows[0]));
        out.push(`| ${Array(colCount).fill("---").join(" | ")} |`);
        for (let r = 1; r < rows.length; r++) {
          out.push(fmtRow(rows[r]));
        }
        break;
      }
      case "paragraph":
      default:
        out.push(b.text || "");
        break;
    }
  }

  const bodyStr = out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd();
  return (fm + (bodyStr ? bodyStr + "\n" : "")).replace(/^\n+/, "");
}
