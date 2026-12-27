"use client";

import { useEditor, EditorContent, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import Placeholder from "@tiptap/extension-placeholder";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bold, Italic, Strikethrough, Code, Heading1, Heading2, Heading3,
  List, ListOrdered, ListChecks, Quote, Minus, Link2, Undo2, Redo2, Check, Loader2,
  ChevronRight,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ToggleExtensions } from "@/lib/editor/toggle";
import { NOTES_REPLACED } from "@/lib/app-events";

type SaveState = "idle" | "saving" | "saved" | "error";

type Outline = { pos: number; level: number; text: string }[];

/**
 * A heading rail down the left of the notes.
 *
 * Notes on a job with an assessment running against it are long - one passed
 * 17,000 characters once PLAN, TASKS and NOTES were syncing into it,
 * and scrolling to find "what is blocked" is exactly the wrong thing to be doing
 * with a timer running. The rail lists every heading and jumps to it.
 *
 * It renders nothing below three headings, so short notes keep the full width.
 */
function OutlineRail({ editor }: { editor: Editor }) {
  const [outline, setOutline] = useState<Outline>([]);
  const [activePos, setActivePos] = useState<number | null>(null);

  // Rebuild whenever the document changes. The sync script rewrites the notes
  // under the editor, so this cannot be computed once at mount.
  useEffect(() => {
    const build = () => {
      const found: Outline = [];
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === "heading") {
          const text = node.textContent.trim();
          if (text) found.push({ pos, level: (node.attrs.level as number) ?? 1, text });
        }
        return true;
      });
      setOutline(found);
    };
    build();
    editor.on("update", build);
    return () => {
      editor.off("update", build);
    };
  }, [editor]);

  // Mark the heading the reader is currently under: the last one whose top has
  // passed a third of the way down the viewport.
  useEffect(() => {
    if (outline.length === 0) return;
    const onScroll = () => {
      const line = window.innerHeight / 3;
      let current: number | null = null;
      for (const h of outline) {
        const el = editor.view.nodeDOM(h.pos) as HTMLElement | null;
        if (!el?.getBoundingClientRect) continue;
        if (el.getBoundingClientRect().top <= line) current = h.pos;
      }
      setActivePos(current);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [editor, outline]);

  if (outline.length < 3) return null;

  const jump = (pos: number) => {
    const el = editor.view.nodeDOM(pos) as HTMLElement | null;
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <nav
      aria-label="Notes outline"
      className="sticky top-20 hidden max-h-[calc(100vh-6rem)] w-52 shrink-0 self-start overflow-y-auto rounded-xl border border-line bg-surface @2xl:block"
    >
      <div className="px-2 py-3">
        <p className="px-2 pb-2 text-2xs font-medium uppercase tracking-wider text-fg-subtle">
          Outline
        </p>
        {outline.map((h) => (
          <button
            key={h.pos}
            onClick={() => jump(h.pos)}
            title={h.text}
            className={cn(
              "block w-full truncate rounded px-2 py-1 text-left text-xs leading-snug transition-colors",
              h.level === 1 && "font-medium",
              h.level === 2 && "pl-3",
              h.level >= 3 && "pl-5 text-2xs",
              h.pos === activePos
                ? "bg-white/[0.07] text-fg"
                : "text-fg-subtle hover:bg-white/[0.04] hover:text-fg",
            )}
          >
            {h.text}
          </button>
        ))}
      </div>
    </nav>
  );
}

function ToolbarButton({
  onClick, active, disabled, title, children,
}: {
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      /* An icon on its own says nothing to a screen reader, and aria-pressed is
         what tells it the formatting is currently on. */
      aria-label={title}
      aria-pressed={active}
      className={cn(
        "grid h-7 w-7 place-items-center rounded-chip text-fg-subtle transition",
        "hover:bg-white/5 hover:text-fg disabled:opacity-30",
        active && "bg-accent/20 text-accent-soft",
      )}
    >
      {children}
    </button>
  );
}

function Toolbar({ editor }: { editor: Editor }) {
  const addLink = useCallback(() => {
    const prev = editor.getAttributes("link").href as string | undefined;
    const url = window.prompt("Link URL", prev ?? "https://");
    if (url === null) return;
    if (url === "") {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return;
    }
    editor.chain().focus().extendMarkRange("link").setLink({ href: url }).run();
  }, [editor]);

  return (
    <div className="flex flex-wrap items-center gap-0.5 border-b border-line px-2 py-1.5">
      <ToolbarButton title="Bold" onClick={() => editor.chain().focus().toggleBold().run()} active={editor.isActive("bold")}>
        <Bold size={14} />
      </ToolbarButton>
      <ToolbarButton title="Italic" onClick={() => editor.chain().focus().toggleItalic().run()} active={editor.isActive("italic")}>
        <Italic size={14} />
      </ToolbarButton>
      <ToolbarButton title="Strikethrough" onClick={() => editor.chain().focus().toggleStrike().run()} active={editor.isActive("strike")}>
        <Strikethrough size={14} />
      </ToolbarButton>
      <ToolbarButton title="Inline code" onClick={() => editor.chain().focus().toggleCode().run()} active={editor.isActive("code")}>
        <Code size={14} />
      </ToolbarButton>

      <span className="mx-1 h-4 w-px bg-line" />

      <ToolbarButton title="Heading 1" onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()} active={editor.isActive("heading", { level: 1 })}>
        <Heading1 size={14} />
      </ToolbarButton>
      <ToolbarButton title="Heading 2" onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} active={editor.isActive("heading", { level: 2 })}>
        <Heading2 size={14} />
      </ToolbarButton>
      <ToolbarButton title="Heading 3" onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()} active={editor.isActive("heading", { level: 3 })}>
        <Heading3 size={14} />
      </ToolbarButton>

      <span className="mx-1 h-4 w-px bg-line" />

      <ToolbarButton title="Bullet list" onClick={() => editor.chain().focus().toggleBulletList().run()} active={editor.isActive("bulletList")}>
        <List size={14} />
      </ToolbarButton>
      <ToolbarButton title="Numbered list" onClick={() => editor.chain().focus().toggleOrderedList().run()} active={editor.isActive("orderedList")}>
        <ListOrdered size={14} />
      </ToolbarButton>
      <ToolbarButton title="Checklist" onClick={() => editor.chain().focus().toggleTaskList().run()} active={editor.isActive("taskList")}>
        <ListChecks size={14} />
      </ToolbarButton>
      <ToolbarButton title="Quote" onClick={() => editor.chain().focus().toggleBlockquote().run()} active={editor.isActive("blockquote")}>
        <Quote size={14} />
      </ToolbarButton>
      {/* Collapsible section. Wraps the selection when there is one, so
          "make this bit a toggle" works the way they would expect. */}
      <ToolbarButton title="Toggle section" onClick={() => editor.chain().focus().setToggle().run()} active={editor.isActive("toggle")}>
        <ChevronRight size={14} />
      </ToolbarButton>
      <ToolbarButton title="Divider" onClick={() => editor.chain().focus().setHorizontalRule().run()}>
        <Minus size={14} />
      </ToolbarButton>
      <ToolbarButton title="Link" onClick={addLink} active={editor.isActive("link")}>
        <Link2 size={14} />
      </ToolbarButton>

      <span className="mx-1 h-4 w-px bg-line" />

      <ToolbarButton title="Undo" onClick={() => editor.chain().focus().undo().run()} disabled={!editor.can().undo()}>
        <Undo2 size={14} />
      </ToolbarButton>
      <ToolbarButton title="Redo" onClick={() => editor.chain().focus().redo().run()} disabled={!editor.can().redo()}>
        <Redo2 size={14} />
      </ToolbarButton>
    </div>
  );
}

/**
 * JSON with its keys sorted, so two copies of one document compare equal.
 * Postgres stores the notes as jsonb, which hands keys back in its own order,
 * so a plain JSON.stringify of the server copy never matches the editor's.
 */
function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

/**
 * Notion-style notes. Autosaves 900 ms after typing stops.
 *
 * `saveUrl` is PATCHed with `{ notesJson }`, which is the whole contract - the
 * editor belongs to the job page and to a network contact equally, and neither
 * owner is named in here. Pasted or dropped images go to `uploadUrl` when the
 * owner has somewhere to put a file; a contact does not, so images are declined
 * there rather than silently lost.
 */
export function NotionEditor({
  saveUrl,
  uploadUrl,
  placeholder,
  initialContent,
}: {
  /** PATCH endpoint that accepts `{ notesJson }`. */
  saveUrl: string;
  /** POST endpoint taking a `file` form field, or omitted for no image support. */
  uploadUrl?: string;
  placeholder?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  initialContent: any;
}) {
  const [state, setState] = useState<SaveState>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Typed and not yet saved, or the save still in flight. */
  const unsaved = useRef(false);

  const save = useCallback(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    async (json: any) => {
      setState("saving");
      try {
        const res = await fetch(saveUrl, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ notesJson: json }),
        });
        setState(res.ok ? "saved" : "error");
        // Typing that started while this save was in flight is still unsaved.
        if (res.ok && !timer.current) unsaved.current = false;
      } catch {
        setState("error");
      }
    },
    [saveUrl],
  );

  const uploadImage = useCallback(
    async (file: File, editor: Editor) => {
      if (!uploadUrl) return;
      const fd = new FormData();
      fd.append("file", file);
      fd.append("kind", "SCREENSHOT");
      const res = await fetch(uploadUrl, { method: "POST", body: fd });
      if (!res.ok) return;
      const { attachments } = await res.json();
      const att = attachments?.[0];
      if (att) {
        editor.chain().focus().setImage({ src: `/api/attachments/${att.id}`, alt: att.filename }).run();
      }
    },
    [uploadUrl],
  );

  const editor = useEditor({
    immediatelyRender: false,
    // TipTap 3 stopped re-rendering on every transaction. The toolbar reads
    // isActive() and can().undo() during render, so without this its buttons
    // stop following the caret.
    shouldRerenderOnTransaction: true,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        // StarterKit 3 brings Link itself, so it is configured here rather than
        // registered twice.
        link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: "noopener noreferrer", target: "_blank" } },
        // Also new in StarterKit 3, and left out: underline is not part of the
        // notes format (no button, and the markdown converter has no syntax for
        // it), and the trailing node would append a paragraph to every note
        // that ends in a list or a toggle - an edit, so an autosave, on open.
        underline: false,
        trailingNode: false,
      }),
      Image.configure({ inline: false, allowBase64: false }),
      Placeholder.configure({
        placeholder:
          placeholder ??
          "Notes for this application… paste a screenshot, drop a file, or just start typing.",
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      ...ToggleExtensions,
    ],
    content: initialContent ?? "",
    editorProps: {
      attributes: { class: "px-4 py-3" },
      handlePaste(view, event) {
        if (!uploadUrl) return false;
        const items = Array.from(event.clipboardData?.items ?? []);
        const image = items.find((i) => i.type.startsWith("image/"));
        if (image) {
          const file = image.getAsFile();
          if (file && editorRef.current) {
            event.preventDefault();
            void uploadImage(file, editorRef.current);
            return true;
          }
        }
        return false;
      },
      handleDrop(view, event) {
        if (!uploadUrl) return false;
        const files = Array.from((event as DragEvent).dataTransfer?.files ?? []);
        const image = files.find((f) => f.type.startsWith("image/"));
        if (image && editorRef.current) {
          event.preventDefault();
          void uploadImage(image, editorRef.current);
          return true;
        }
        return false;
      },
    },
    onUpdate({ editor }) {
      unsaved.current = true;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = null;
        void save(editor.getJSON());
      }, 900);
    },
  });

  const editorRef = useRef<Editor | null>(null);
  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  /*
   * Pick up notes written on the server while the page was open.
   *
   * The editor read `initialContent` once, at mount, so the header's Refresh
   * re-ran the page and handed it the new notes - a note:add from a Claude Code
   * session, say - and the editor ignored them; only a browser reload showed
   * them (their report, 2026-11-09). Now a newer server copy replaces the
   * document, without firing an update (no autosave echo), and the cursor is
   * put back where it was. Unsaved typing wins: replacing it would throw away
   * what they just wrote, and their save is about to land anyway.
   */
  const serverCopy = useRef<string | null>(null);
  useEffect(() => {
    if (!editor) return;
    const incoming = stableJson(initialContent ?? null);
    if (serverCopy.current === null || serverCopy.current === incoming) {
      serverCopy.current = incoming;
      return;
    }
    serverCopy.current = incoming;
    if (unsaved.current) return;
    if (stableJson(editor.getJSON()) === incoming) return;
    const { from, to } = editor.state.selection;
    editor.commands.setContent(initialContent ?? "", { emitUpdate: false });
    const end = editor.state.doc.content.size;
    editor.commands.setTextSelection({ from: Math.min(from, end), to: Math.min(to, end) });
  }, [editor, initialContent]);

  /* The AI chat appended to these notes on the server. Show the new document
     at once, without firing an update - otherwise the next autosave would
     write the old content back over the note that was just added. */
  useEffect(() => {
    if (!editor) return;
    const onReplaced = (e: Event) => {
      const d = (e as CustomEvent<{ saveUrl: string; notesJson: unknown }>).detail;
      if (d?.saveUrl === saveUrl && d.notesJson) editor.commands.setContent(d.notesJson as never, { emitUpdate: false });
    };
    window.addEventListener(NOTES_REPLACED, onReplaced);
    return () => window.removeEventListener(NOTES_REPLACED, onReplaced);
  }, [editor, saveUrl]);

  if (!editor) {
    return <div className="h-64 animate-pulse rounded-xl border border-line" />;
  }

  return (
    // The rail is a SIBLING of the editor card, not a child of it. The card
    // carries overflow-hidden for its rounded corners, and an ancestor with
    // overflow hidden silently kills position: sticky - the rail scrolled away
    // with the page. Outside the card it sticks against the window as intended.
    <div className="@container flex items-start gap-3">
      <OutlineRail editor={editor} />
      <div className="notion-editor min-w-0 flex-1 overflow-hidden rounded-xl border border-line bg-surface">
        <div className="flex items-center">
          <div className="flex-1">
            <Toolbar editor={editor} />
          </div>
          <div className="flex w-24 items-center justify-end gap-1 border-b border-line px-3 py-1.5 text-2xs text-fg-subtle">
            {state === "saving" && (<><Loader2 size={11} className="animate-spin" /> Saving</>)}
            {state === "saved" && (<><Check size={11} className="text-emerald-400" /> Saved</>)}
            {state === "error" && <span className="text-red-400">Save failed</span>}
          </div>
        </div>
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
