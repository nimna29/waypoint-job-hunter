import { inline, markdownToTiptap, para, type Node } from "@/lib/markdown-tiptap";
import { tiptapToText } from "@/lib/utils";

/**
 * Append markdown to a TipTap notes document - under a horizontal rule, with a
 * heading and a dated line, exactly as `npm run note:add` does. It never
 * replaces: notes they typed themselves are not the app's to overwrite.
 */
export function appendMarkdown(
  existing: unknown,
  markdown: string,
  opts: { title?: string; footer?: string } = {},
) {
  const stamp = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const added: Node[] = [];
  if (opts.title) added.push({ type: "heading", attrs: { level: 2 }, content: inline(opts.title) });
  added.push(...markdownToTiptap(markdown));
  added.push(para(opts.footer ? `${opts.footer}, ${stamp}.` : `Added ${stamp}.`));

  const doc = existing as { content?: Node[] } | null;
  const prior = Array.isArray(doc?.content) ? doc!.content! : [];
  const content = prior.length ? [...prior, { type: "horizontalRule" }, ...added] : added;
  const next = { type: "doc", content };
  return { doc: next, text: tiptapToText(next), blocks: added.length };
}
