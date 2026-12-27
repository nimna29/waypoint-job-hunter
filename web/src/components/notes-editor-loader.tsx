"use client";

import dynamic from "next/dynamic";

/**
 * TipTap plus ProseMirror is by far the heaviest thing on the job page (~110 kB).
 * Loading it lazily and client-only keeps the first paint fast and stops the
 * editor being server-rendered, which is also one less source of hydration
 * mismatch. The skeleton reserves the same height so nothing jumps.
 */
const NotionEditor = dynamic(
  () => import("./notion-editor").then((m) => m.NotionEditor),
  {
    ssr: false,
    loading: () => (
      <div className="overflow-hidden rounded-xl border border-line bg-surface">
        <div className="h-10 border-b border-line" />
        <div className="space-y-2.5 px-4 py-4">
          <div className="h-3 w-2/5 animate-pulse rounded bg-white/5" />
          <div className="h-3 w-4/5 animate-pulse rounded bg-white/5" />
          <div className="h-3 w-3/5 animate-pulse rounded bg-white/5" />
        </div>
      </div>
    ),
  },
);

/** Notes on a job: saves to the job, and takes pasted screenshots as files. */
export function NotesEditorLoader({
  jobId,
  initialContent,
}: {
  jobId: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  initialContent: any;
}) {
  return (
    <NotionEditor
      saveUrl={`/api/jobs/${jobId}`}
      uploadUrl={`/api/jobs/${jobId}/attachments`}
      initialContent={initialContent}
    />
  );
}

/**
 * Notes on a network contact - the same editor, saving to the person instead.
 *
 * No `uploadUrl`: attachments hang off a job, and a contact has none, so a
 * pasted image is declined rather than dropped into a note that would then be
 * quietly missing it. The placeholder says what this note is for, because a
 * blank page is the reason research ends up in their head instead of the app.
 */
export function ContactNotesLoader({
  contactId,
  initialContent,
}: {
  contactId: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  initialContent: any;
}) {
  return (
    <NotionEditor
      saveUrl={`/api/contacts/${contactId}`}
      placeholder="What the company does, what their LinkedIn says, who else works there, what you said and what they said back…"
      initialContent={initialContent}
    />
  );
}

/**
 * Notes on a certificate - study notes, voucher codes, what the exam was like.
 *
 * Same editor again, saving to the certificate. No `uploadUrl` for the same
 * reason a contact has none: attachments hang off a job, so a pasted screenshot
 * is declined rather than silently lost.
 */
export function CertNotesLoader({
  certId,
  initialContent,
}: {
  certId: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  initialContent: any;
}) {
  return (
    <NotionEditor
      saveUrl={`/api/certifications/${certId}`}
      placeholder="Where you got to, what the practice questions were like, the voucher code and when it expires, what to revise the night before…"
      initialContent={initialContent}
    />
  );
}

/**
 * Notes on a research dossier - the dossier itself.
 *
 * No `uploadUrl`, for the reason a contact has none: attachments hang off a
 * job. A saved page worth keeping goes on the job the dossier is linked to.
 */
export function ResearchNotesLoader({
  researchId,
  initialContent,
}: {
  researchId: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  initialContent: any;
}) {
  return (
    <NotionEditor
      saveUrl={`/api/research/${researchId}`}
      placeholder="What they do, how they hire, what the graduate roles ask for, who you have met there, the questions to ask and the stories to tell…"
      initialContent={initialContent}
    />
  );
}
