/**
 * Browser events that let one part of a page tell another that data changed,
 * without a reload. Kept here so neither side has to import the other.
 */

/** A chat was created, renamed, archived, deleted or answered. */
export const CHATS_CHANGED = "jh:chats-changed";

/**
 * A job's notes were rewritten on the server (the AI chat's "Save to notes").
 * detail: { saveUrl, notesJson }. An open editor with that saveUrl swaps its
 * content, so its next autosave cannot overwrite the note that was just added.
 */
export const NOTES_REPLACED = "jh:notes-replaced";
