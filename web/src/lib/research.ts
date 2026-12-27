import type { ResearchKind, ResearchStatus } from "@prisma/client";
import { daysLeft } from "./dates";

/**
 * The Research tab - labels, palette and the "ready by" countdown.
 *
 * Separate from `contacts.ts` because a dossier is not a conversation: it has
 * no follow-up cadence and nobody is waiting on it. What it has instead is a
 * date it must be ready by - an interview, a careers fair, the week a company
 * opens its graduate roles - and that date is the one thing this tab sorts on.
 */

export const STATUS_META: Record<
  ResearchStatus,
  { label: string; dot: string; chip: string; order: number; hint: string }
> = {
  TO_DO: {
    label: "To research",
    dot: "bg-slate-400",
    chip: "bg-slate-500/15 text-slate-300 ring-slate-500/30",
    order: 0,
    hint: "Worth the time, not started.",
  },
  RESEARCHING: {
    label: "Researching",
    dot: "bg-amber-400",
    chip: "bg-amber-500/15 text-amber-300 ring-amber-500/30",
    order: 1,
    hint: "In progress. The notes are the working copy.",
  },
  READY: {
    label: "Ready",
    dot: "bg-emerald-400",
    chip: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30",
    order: 2,
    hint: "Enough to apply with, or to walk into the interview with.",
  },
  DONE: {
    label: "Done",
    dot: "bg-neutral-500",
    chip: "bg-neutral-600/15 text-neutral-400 ring-neutral-600/30",
    order: 3,
    hint: "Used - the interview happened or the window closed. Kept for next time.",
  },
};

export const STATUS_ORDER: ResearchStatus[] = ["TO_DO", "RESEARCHING", "READY", "DONE"];

export const KIND_META: Record<ResearchKind, { label: string; chip: string; blurb: string }> = {
  COMPANY: {
    label: "Company",
    chip: "bg-orange-500/10 text-orange-300 ring-orange-500/25",
    blurb: "An employer: what they do, how they hire, what they ask for, who is inside.",
  },
  INTERVIEW: {
    label: "Interview",
    chip: "bg-purple-500/10 text-purple-300 ring-purple-500/25",
    blurb: "One interview: the format, the people, the likely questions and the stories to tell.",
  },
  EVENT: {
    label: "Event",
    chip: "bg-sky-500/10 text-sky-300 ring-sky-500/25",
    blurb: "A careers fair, a meetup or an open day: who will be there and what to ask them.",
  },
  TOPIC: {
    label: "Topic",
    chip: "bg-zinc-500/10 text-fg-subtle ring-zinc-500/25",
    blurb: "A sector, a technology or a type of role worth understanding before applying.",
  },
};

export const KIND_ORDER: ResearchKind[] = ["COMPANY", "INTERVIEW", "EVENT", "TOPIC"];

/** Whole days until `readyBy`, negative once it has passed. Null with no date. */
export function readyDaysLeft(r: { readyBy: Date | string | null; status: ResearchStatus }) {
  if (!r.readyBy || r.status === "DONE") return null;
  return daysLeft(r.readyBy);
}

/** "https://www.acme.com/careers" -> "acme.com". */
export function host(u: string | null) {
  if (!u) return null;
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return u;
  }
}
