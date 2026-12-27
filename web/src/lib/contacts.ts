import type { ContactStage, ContactKind, ContactChannel } from "@prisma/client";
import { daysLeft, endOfTodayUtc, todayUtc } from "./dates";

/**
 * The network - labels, palette and the follow-up rule.
 *
 * The board's equivalent of this file is `constants.ts`; this is deliberately
 * separate because outreach is a different pipeline with a different shape. A
 * job moves through a funnel that ends in a decision someone else makes; a
 * conversation ends when they stop chasing it, which is a decision they make, and
 * the whole point of `nextFollowUpAt` is that the app makes it on a date rather
 * than by forgetting.
 */

export const STAGE_META: Record<
  ContactStage,
  { label: string; short: string; dot: string; chip: string; order: number; hint: string }
> = {
  TO_CONTACT: {
    label: "To contact",
    short: "To contact",
    dot: "bg-slate-400",
    chip: "bg-slate-500/15 text-slate-300 ring-slate-500/30",
    order: 0,
    hint: "Researched, nothing sent yet.",
  },
  REQUEST_SENT: {
    label: "Request sent",
    short: "Sent",
    dot: "bg-blue-400",
    chip: "bg-blue-500/15 text-blue-300 ring-blue-500/30",
    order: 1,
    hint: "Connection request sent, with no note - the free-account tactic.",
  },
  CONNECTED: {
    label: "Connected",
    short: "Connected",
    dot: "bg-cyan-400",
    chip: "bg-cyan-500/15 text-cyan-300 ring-cyan-500/30",
    order: 2,
    hint: "They accepted. Now send the real message - no limit on a first-degree one.",
  },
  MESSAGED: {
    label: "Messaged",
    short: "Messaged",
    dot: "bg-amber-400",
    chip: "bg-amber-500/15 text-amber-300 ring-amber-500/30",
    order: 3,
    hint: "The message has gone. Follow up in 4-7 days.",
  },
  REPLIED: {
    label: "Replied",
    short: "Replied",
    dot: "bg-purple-400",
    chip: "bg-purple-500/15 text-purple-300 ring-purple-500/30",
    order: 4,
    hint: "They answered - the only stage that proves the channel works.",
  },
  CALL_BOOKED: {
    label: "Call booked",
    short: "Call",
    dot: "bg-pink-400",
    chip: "bg-pink-500/15 text-pink-300 ring-pink-500/30",
    order: 5,
    hint: "A call or a coffee in the diary. Prepare it like an interview.",
  },
  REFERRED: {
    label: "Referred",
    short: "Referred",
    dot: "bg-emerald-400",
    chip: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30",
    order: 6,
    hint: "They put their name forward, or opened a door. Thank them, and say what happened.",
  },
  NO_REPLY: {
    label: "No reply",
    short: "No reply",
    dot: "bg-stone-500",
    chip: "bg-stone-500/15 text-stone-400 ring-stone-500/30",
    order: 7,
    hint: "Chased and heard nothing. Stop after three - the playbook says so.",
  },
  CLOSED: {
    label: "Closed",
    short: "Closed",
    dot: "bg-neutral-600",
    chip: "bg-neutral-600/15 text-neutral-500 ring-neutral-600/30",
    order: 8,
    hint: "Finished, either way. Nothing is owed.",
  },
};

export const STAGE_ORDER: ContactStage[] = (
  Object.keys(STAGE_META) as ContactStage[]
).sort((a, b) => STAGE_META[a].order - STAGE_META[b].order);

/** Conversations that are still alive - the ones worth a number on a tile. */
export const LIVE_STAGES: ContactStage[] = [
  "TO_CONTACT",
  "REQUEST_SENT",
  "CONNECTED",
  "MESSAGED",
  "REPLIED",
  "CALL_BOOKED",
];

/**
 * Stages where chasing is over.
 *
 * A follow-up date left behind on one of these would keep counting for ever,
 * so the due query excludes them rather than trusting the date alone.
 */
export const SETTLED_STAGES: ContactStage[] = ["NO_REPLY", "CLOSED", "REFERRED"];

/**
 * Who they are, and what that is worth.
 *
 * The reply rates are from docs/outreach-playbook.md and they are the reason
 * the tier is shown on the card at all: an alumni ask and a cold message to a
 * stranger are not the same act, and the app should not let them look the same.
 */
export const KIND_META: Record<
  ContactKind,
  { label: string; chip: string; blurb: string }
> = {
  ALUMNI: {
    label: "Alumni",
    chip: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30",
    blurb: "Your own university's alumni. Replies at 40-55% - the strongest ask there is.",
  },
  HIRING_MANAGER: {
    label: "Hiring manager",
    chip: "bg-sky-500/15 text-sky-300 ring-sky-500/30",
    blurb: "Owns the team and the vacancy. Can fast-track, or create a role.",
  },
  ENGINEER: {
    label: "Engineer on the team",
    chip: "bg-indigo-500/15 text-indigo-300 ring-indigo-500/30",
    blurb: "The honest answer about what the work is actually like.",
  },
  INTERNAL_RECRUITER: {
    label: "Internal recruiter",
    chip: "bg-violet-500/15 text-violet-300 ring-violet-500/30",
    blurb: "Talent acquisition inside the company. Routes a CV past the ATS.",
  },
  AGENCY: {
    label: "Agency consultant",
    chip: "bg-amber-500/15 text-amber-300 ring-amber-500/30",
    blurb: "One relationship covers many clients. The fastest channel with no UK network.",
  },
  FRIEND: {
    label: "Someone you know",
    chip: "bg-teal-500/15 text-teal-300 ring-teal-500/30",
    blurb: "An existing relationship. Ask directly.",
  },
  EVENT: {
    label: "Met at an event",
    chip: "bg-rose-500/15 text-rose-300 ring-rose-500/30",
    blurb: "A meetup, a careers fair, an industry event. Follow up within two days.",
  },
  COMPANY: {
    label: "Company",
    chip: "bg-orange-500/15 text-orange-300 ring-orange-500/30",
    blurb:
      "A company, not a person. Research it here, then find the engineer or hiring manager inside it and give them a card of their own.",
  },
  OTHER: {
    label: "Other",
    chip: "bg-zinc-500/10 text-fg-subtle ring-zinc-500/25",
    blurb: "",
  },
};

export const CHANNEL_META: Record<ContactChannel, string> = {
  LINKEDIN: "LinkedIn",
  EMAIL: "Email",
  PHONE: "Phone",
  IN_PERSON: "In person",
  REFERRAL: "Introduced by someone",
  OTHER: "Other",
};

/* ------------------------------------------------------------- follow-ups */

export type FollowUpFields = {
  stage: ContactStage;
  archived: boolean;
  nextFollowUpAt?: Date | string | null;
};

/**
 * A nudge they owe somebody today or earlier.
 *
 * Three conditions, and all three are load-bearing: archived threads are not
 * work, a settled stage means the chasing is deliberately over, and a contact
 * with no date set is simply not on a cadence - which is a valid state, not an
 * oversight to nag about.
 */
export function followUpDue(c: FollowUpFields, now = new Date()) {
  if (c.archived || SETTLED_STAGES.includes(c.stage) || !c.nextFollowUpAt) return false;
  return new Date(c.nextFollowUpAt).getTime() <= endOfTodayUtc(now).getTime();
}

/** Due, and the day has already passed. Drives the red count, not the amber. */
export function followUpOverdue(c: FollowUpFields, now = new Date()) {
  if (!followUpDue(c, now)) return false;
  return new Date(c.nextFollowUpAt!).getTime() < todayUtc(now).getTime();
}

/**
 * Days until the next follow-up. Negative when it is late, null when there is
 * no cadence running on this contact.
 */
export function followUpDaysLeft(c: FollowUpFields, now = new Date()) {
  if (c.archived || SETTLED_STAGES.includes(c.stage) || !c.nextFollowUpAt) return null;
  return daysLeft(c.nextFollowUpAt, now);
}

/**
 * The Prisma filter behind the "Follow up" tile and the `?due=1` view.
 *
 * Kept here rather than written out at each call site so the tile's number and
 * the list it links to can never disagree, which is the one bug a counter like
 * this is guaranteed to grow.
 */
export function followUpDueWhere(now = new Date()) {
  return {
    archived: false,
    stage: { notIn: SETTLED_STAGES },
    nextFollowUpAt: { lte: endOfTodayUtc(now) },
  };
}

/** The same filter for the ones whose day has already passed. */
export function followUpOverdueWhere(now = new Date()) {
  return { ...followUpDueWhere(now), nextFollowUpAt: { lt: todayUtc(now) } };
}

/**
 * The default cadence: 5 days, the middle of the playbook's 4-7.
 *
 * Returned as a yyyy-mm-dd string because that is what a date input wants and
 * converting in the component is how a day gets lost to a timezone.
 */
export function defaultFollowUpDate(now = new Date(), days = 5) {
  const d = new Date(now);
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** A name reduced to initials for the avatar circle on a card. */
export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
