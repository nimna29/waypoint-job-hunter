/**
 * Small, dependency-free markdown renderer for job descriptions.
 *
 * Input is HTML-escaped BEFORE any markdown is applied, so a scraped or pasted
 * job description can never inject markup. Supports the subset that job posts
 * actually use: headings, bold/italic, inline code, fenced code, links, bullet
 * and numbered lists, blockquotes, horizontal rules, pipe tables.
 */

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function inline(s: string) {
  return (
    s
      // inline code first so its contents are not further formatted
      .replace(/`([^`]+)`/g, (_m, c) => `<code>${c}</code>`)
      // links [text](url) - only http(s) and mailto survive
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g,
        '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
      // bare urls
      .replace(/(^|[\s(])((?:https?:\/\/)[^\s<)]+)/g,
        '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>')
  );
}

export function renderMarkdown(src: string | null | undefined): string {
  if (!src) return "";
  const lines = escapeHtml(src.replace(/\r\n/g, "\n")).split("\n");
  const out: string[] = [];

  let inCode = false;
  let listType: "ul" | "ol" | null = null;
  let para: string[] = [];
  let table: string[][] | null = null;

  const flushPara = () => {
    if (para.length) {
      out.push(`<p>${inline(para.join(" "))}</p>`);
      para = [];
    }
  };
  const flushList = () => {
    if (listType) {
      out.push(`</${listType}>`);
      listType = null;
    }
  };
  const flushTable = () => {
    if (!table || table.length === 0) {
      table = null;
      return;
    }
    const [head, ...body] = table;
    const th = head.map((c) => `<th>${inline(c)}</th>`).join("");
    const rows = body
      .map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`)
      .join("");
    out.push(`<table><thead><tr>${th}</tr></thead><tbody>${rows}</tbody></table>`);
    table = null;
  };
  const flushAll = () => {
    flushPara();
    flushList();
    flushTable();
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.trimEnd();

    // fenced code
    if (/^\s*```/.test(line)) {
      if (inCode) {
        out.push("</code></pre>");
        inCode = false;
      } else {
        flushAll();
        out.push("<pre><code>");
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      out.push(raw + "\n");
      continue;
    }

    // pipe table
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const cells = line.trim().slice(1, -1).split("|").map((c) => c.trim());
      // skip the |---|---| separator row
      if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;
      flushPara();
      flushList();
      table = table ?? [];
      table.push(cells);
      continue;
    }
    flushTable();

    // blank line
    if (!line.trim()) {
      flushPara();
      flushList();
      continue;
    }

    // horizontal rule
    if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line)) {
      flushAll();
      out.push("<hr />");
      continue;
    }

    // heading
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      flushAll();
      const level = Math.min(h[1].length + 1, 6); // demote: page owns h1
      out.push(`<h${level}>${inline(h[2])}</h${level}>`);
      continue;
    }

    // blockquote
    const bq = line.match(/^&gt;\s?(.*)$/);
    if (bq) {
      flushAll();
      out.push(`<blockquote>${inline(bq[1])}</blockquote>`);
      continue;
    }

    // bullet list
    const ul = line.match(/^\s*[-*•]\s+(.*)$/);
    if (ul) {
      flushPara();
      flushTable();
      if (listType !== "ul") {
        flushList();
        out.push("<ul>");
        listType = "ul";
      }
      out.push(`<li>${inline(ul[1])}</li>`);
      continue;
    }

    // numbered list
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (ol) {
      flushPara();
      flushTable();
      if (listType !== "ol") {
        flushList();
        out.push("<ol>");
        listType = "ol";
      }
      out.push(`<li>${inline(ol[1])}</li>`);
      continue;
    }

    flushList();
    para.push(line.trim());
  }

  if (inCode) out.push("</code></pre>");
  flushAll();

  return out.join("\n");
}

/** Strip markdown to plain text (for previews and summaries). */
export function markdownToText(src: string | null | undefined, max = 240) {
  if (!src) return "";
  const t = src
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*_`|-]/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > max ? t.slice(0, max).replace(/\s\S*$/, "") + "…" : t;
}
