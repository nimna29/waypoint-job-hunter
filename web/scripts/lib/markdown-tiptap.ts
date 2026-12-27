/**
 * Moved to src/lib/markdown-tiptap.ts on 2026-11-08, so that the app itself can
 * write notes (the AI chat's "Save to notes") with exactly the conversion the
 * note scripts use. Re-exported here so every script keeps its import.
 */
export * from "../../src/lib/markdown-tiptap";
