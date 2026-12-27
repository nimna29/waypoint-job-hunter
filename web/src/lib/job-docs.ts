/**
 * Which generated Word file a job should offer, and which one it should not.
 *
 * Both the dashboard row and the job-page header answer the same question -
 * "give me the CV and the letter I am about to attach to this application" -
 * so the rule for picking them lives in one place rather than in two
 * components that can drift apart.
 */

/**
 * The old yellow review copy of a CV, kept as a filter and nothing more.
 *
 * `cv:build --highlight` was removed on 2026-09-03, so no new marked copy is
 * ever produced. Files built before that are still attached to their jobs, and
 * this is what keeps one out of the CV button - a CV covered in yellow
 * highlight reaching an employer is the one mistake these buttons must not
 * make possible. Those files remain under Files on the job page.
 */
export const isMarkedCopy = (filename: string) => /_HIGHLIGHTED/i.test(filename);

export type GeneratedDoc = {
  id: string;
  kind: string;
  filename: string;
  createdAt: Date;
};

/**
 * The newest of each kind, from a list that may hold several builds of the
 * same document.
 *
 * Rebuilding a CV or rewriting a letter leaves the older versions attached.
 * What they want from a button is the current file, so older builds stay under
 * Files and only the newest of each reaches here. Any legacy marked copy is
 * skipped outright.
 */
export function latestGenerated<T extends GeneratedDoc>(docs: T[]) {
  const newestFirst = [...docs].sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
  );
  const find = (kind: string) =>
    newestFirst.find((d) => d.kind === kind && !isMarkedCopy(d.filename)) ?? null;

  return {
    cv: find("TAILORED_CV"),
    letter: find("COVER_LETTER"),
  };
}
