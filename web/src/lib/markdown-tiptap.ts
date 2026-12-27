/**
 * Markdown -> TipTap conversion, shared by the note scripts and the app.
 *
 * Extracted from scripts/add-note.ts on 2026-09-02 so that add-note and
 * sync-assessment-notes convert identically. Nothing else changed - the
 * functions below are byte-for-byte the ones add-note has always used, so a
 * note written by either route renders the same in the editor.
 *
 * The editor has no table node, so tables are flattened to bullet lines, and
 * the `<!-- ... -->` provenance header on a generated file is dropped rather
 * than pasted in.
 *
 * COLLAPSIBLE TOGGLES - added 2026-09-21. `<details>` / `<summary>` blocks
 * become the editor's toggle node. That syntax was chosen over inventing a
 * marker because it already renders as a working collapsible on GitHub and in
 * most markdown viewers, so the working copy in `applications/` stays as
 * readable as the note in the app. See `src/lib/editor/toggle.ts`.
 */

export type Node = Record<string, unknown>;

const URL_RE = /(https?:\/\/[^\s<>()]+[^\s<>().,;:!?])/g;

/** Inline marks: **bold**, *italic*, `code`, [text](url), and bare URLs. */
export function inline(text: string): Node[] {
  if (!text) return [];
  const out: Node[] = [];

  // [text](url) first, so a link label is not chopped up by the URL scanner.
  const linkRe = /\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = linkRe.exec(text))) {
    out.push(...inline(text.slice(last, m.index)));
    out.push({
      type: "text",
      text: m[1],
      marks: [{ type: "link", attrs: { href: m[2] } }],
    });
    last = m.index + m[0].length;
  }
  if (last > 0) {
    out.push(...inline(text.slice(last)));
    return out;
  }

  // Bare URLs.
  last = 0;
  URL_RE.lastIndex = 0;
  while ((m = URL_RE.exec(text))) {
    out.push(...styled(text.slice(last, m.index)));
    out.push({
      type: "text",
      text: m[1],
      marks: [{ type: "link", attrs: { href: m[1] } }],
    });
    last = m.index + m[0].length;
  }
  out.push(...styled(text.slice(last)));
  return out.filter((n) => (n.text as string) !== "");
}

/** **bold**, *italic*, `code` - applied one mark deep, which is all these notes need. */
function styled(text: string): Node[] {
  if (!text) return [];
  const out: Node[] = [];
  const re = /(\*\*([^*]+)\*\*|(?<!\*)\*([^*]+)\*(?!\*)|`([^`]+)`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ type: "text", text: text.slice(last, m.index) });
    if (m[2] !== undefined) {
      out.push({ type: "text", text: m[2], marks: [{ type: "bold" }] });
    } else if (m[3] !== undefined) {
      out.push({ type: "text", text: m[3], marks: [{ type: "italic" }] });
    } else {
      out.push({ type: "text", text: m[4], marks: [{ type: "code" }] });
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ type: "text", text: text.slice(last) });
  return out;
}

export function para(text: string): Node {
  const content = inline(text.trim());
  return content.length ? { type: "paragraph", content } : { type: "paragraph" };
}

export function markdownToTiptap(md: string): Node[] {
  // HTML comments (the provenance headers on every generated file) are dropped.
  const src = md.replace(/<!--[\s\S]*?-->/g, "");
  const lines = src.split(/\r?\n/);
  const out: Node[] = [];
  let i = 0;

  const listItem = (text: string): Node => ({
    type: "listItem",
    content: [para(text)],
  });

  /**
   * Is this line the wrapped remainder of the list item above it?
   *
   * Markdown lets a list item run over several lines as long as the extra lines
   * are indented. Until 2026-09-21 this converter did not honour that: the
   * indented line fell out of the list loop, became its own paragraph, and the
   * NEXT item started a fresh list - so a hand-wrapped "1. 2. 3." rendered as
   * three separate lists, each numbered 1. Found while writing a
   * phone-screen note, where every numbered list was wrapped at 100 columns.
   */
  const isContinuation = (line: string | undefined): boolean => {
    if (line === undefined) return false;
    if (!/^\s+\S/.test(line)) return false; // must be indented and not blank
    const t = line.trim();
    return !(
      /^[-*]\s+/.test(t) ||
      /^\d+[.)]\s+/.test(t) ||
      t.startsWith("#") ||
      t.startsWith(">") ||
      t.startsWith("```") ||
      t.startsWith("|") ||
      /^(-{3,}|\*{3,}|_{3,})$/.test(t) ||
      /^<\/?details\b[^>]*>$/i.test(t)
    );
  };

  /** Read one list item's text, absorbing any wrapped lines under it. */
  const itemText = (strip: RegExp): string => {
    let text = lines[i].trim().replace(strip, "");
    i++;
    while (isContinuation(lines[i])) {
      text += ` ${lines[i].trim()}`;
      i++;
    }
    return text;
  };

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Collapsible toggle.
    //
    //   <details>
    //   <summary>The title</summary>
    //
    //   any markdown at all, including another <details>
    //
    //   </details>
    //
    // `<details open>` starts expanded; a bare `<details>` starts COLLAPSED,
    // which is the point of writing one - a long note opens tidy and they expand
    // what they want. The body is converted by recursion, so headings, tables,
    // lists and nested toggles all behave the same inside as out.
    if (/^<details\b[^>]*>$/i.test(trimmed)) {
      const open = /\bopen\b/i.test(trimmed);
      i++;

      let summary = "";
      const body: string[] = [];
      let depth = 1;

      while (i < lines.length) {
        const t = lines[i].trim();
        if (/^<details\b[^>]*>$/i.test(t)) depth++;
        if (/^<\/details>$/i.test(t)) {
          depth--;
          if (depth === 0) {
            i++;
            break;
          }
        }
        // Only the FIRST summary belongs to this toggle - one inside a nested
        // <details> is body text and is left for the recursive call.
        const s = /^<summary>(.*)<\/summary>$/i.exec(t);
        if (s && !summary && depth === 1) {
          summary = s[1].trim();
          i++;
          continue;
        }
        body.push(lines[i]);
        i++;
      }

      const inner = markdownToTiptap(body.join("\n"));
      out.push({
        type: "toggle",
        attrs: { open },
        content: [
          {
            type: "toggleSummary",
            content: inline(summary || "Untitled section"),
          },
          {
            // The schema needs at least one block in the body, so an empty
            // toggle still gets a paragraph to put the caret in.
            type: "toggleBody",
            content: inner.length ? inner : [{ type: "paragraph" }],
          },
        ],
      });
      continue;
    }

    // Fenced code block.
    if (trimmed.startsWith("```")) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) body.push(lines[i++]);
      i++;
      out.push({
        type: "codeBlock",
        content: body.length ? [{ type: "text", text: body.join("\n") }] : undefined,
      });
      continue;
    }

    // Horizontal rule.
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      out.push({ type: "horizontalRule" });
      i++;
      continue;
    }

    // Heading. The editor is configured for levels 1-3, so deeper ones clamp.
    const h = /^(#{1,6})\s+(.*)$/.exec(trimmed);
    if (h) {
      out.push({
        type: "heading",
        attrs: { level: Math.min(h[1].length, 3) },
        content: inline(h[2]),
      });
      i++;
      continue;
    }

    // Blockquote - consecutive "> " lines become one quote.
    if (trimmed.startsWith(">")) {
      const body: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        body.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      // Wrapped lines inside one quote are joined; a blank "> " line starts a
      // new paragraph, the same way markdown treats it.
      const paras: string[] = [];
      let buf: string[] = [];
      for (const b of body) {
        if (b.trim()) buf.push(b.trim());
        else if (buf.length) {
          paras.push(buf.join(" "));
          buf = [];
        }
      }
      if (buf.length) paras.push(buf.join(" "));
      out.push({
        type: "blockquote",
        content: paras.length ? paras.map((p) => para(p)) : [para("")],
      });
      continue;
    }

    // Task list - checked before the bullet rule, which would otherwise eat it.
    if (/^[-*]\s+\[[ xX]\]\s+/.test(trimmed)) {
      const items: Node[] = [];
      while (i < lines.length && /^[-*]\s+\[[ xX]\]\s+/.test(lines[i].trim())) {
        const checked = /^[-*]\s+\[[xX]\]/.test(lines[i].trim());
        items.push({
          type: "taskItem",
          attrs: { checked },
          content: [para(itemText(/^[-*]\s+\[[ xX]\]\s+/))],
        });
      }
      out.push({ type: "taskList", content: items });
      continue;
    }

    // Bullet list.
    if (/^[-*]\s+/.test(trimmed)) {
      const items: Node[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(listItem(itemText(/^[-*]\s+/)));
      }
      out.push({ type: "bulletList", content: items });
      continue;
    }

    // Ordered list.
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: Node[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(listItem(itemText(/^\d+[.)]\s+/)));
      }
      out.push({ type: "orderedList", content: items });
      continue;
    }

    // Table. The editor has no table node, so each row becomes a line and the
    // separator row is dropped - readable, and nothing is silently lost.
    if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
      const rows: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        const cells = lines[i]
          .trim()
          .replace(/^\||\|$/g, "")
          .split("|")
          .map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c) || c === "")) {
          rows.push(cells.filter(Boolean).join("  -  "));
        }
        i++;
      }
      out.push({ type: "bulletList", content: rows.map((r) => listItem(r)) });
      continue;
    }

    // Paragraph - consecutive plain lines are joined, as markdown does.
    const body: string[] = [];
    while (i < lines.length) {
      const t = lines[i].trim();
      if (
        !t ||
        t.startsWith("#") ||
        t.startsWith(">") ||
        t.startsWith("```") ||
        t.startsWith("|") ||
        /^[-*]\s+/.test(t) ||
        /^\d+[.)]\s+/.test(t) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(t) ||
        /^<\/?details\b[^>]*>$/i.test(t)
      ) {
        break;
      }
      body.push(t);
      i++;
    }
    out.push(para(body.join(" ")));
  }

  return out;
}

