---
icon: ⌨️
tags: [reference, shortcuts]
updated: 2026-11-26
---

Everything in Local Notes works through natural typing shortcuts or the `/` slash menu — you never have to stare at asterisks, hashes, or brackets.

## Instant Block Triggers

Start any empty line with these patterns and press **Space**:

| Type This | Becomes |
| --- | --- |
| `# ` | Heading 1 |
| `## ` | Heading 2 |
| `### ` | Heading 3 |
| `- ` or `* ` | Bulleted list |
| `1. ` | Numbered list |
| `[] ` | Interactive to-do checkbox |
| `> ` | Blockquote |
| `---` | Clean horizontal divider |
| ```` ``` ```` | Formatted code block |

## Text Formatting & Navigation

- **Bold text** with `⌘B` or select text to open the floating toolbar
- *Italic emphasis* with `⌘I`
- `Inline code` with `⌘E`
- ~~Strikethrough~~ with `⌘⇧S`
- Open **Quick Search** across your entire vault with `⌘K`
- Create a **New Note** immediately with `⌘N`
- Switch **Vault Folder** anytime with `⌘O`

> [!note] Drag & Drop Organization
> Hover over the left edge of any block to reveal its `+` insert button and `⋮⋮` drag handle. Drag blocks to reorder them, or click the handle to transform a block into another type.

## Code Blocks

```typescript
interface VaultNote {
  path: string;
  title: string;
  tags: string[];
  blocks: Block[];
}

export function formatTitle(filename: string): string {
  return filename.replace(/\.md$/i, "").trim();
}
```

Related: [[Welcome to Local Notes]] · [[Switching to Your Obsidian Vault]]
