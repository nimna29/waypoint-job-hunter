import {
  Book,
  Briefcase,
  Code2,
  Coffee,
  Ear,
  Handshake,
  HelpCircle,
  Library,
  Mail,
  MessageSquare,
  Phone,
  PhoneCall,
  Shapes,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  User,
  Users,
} from "lucide-react";
import type { PracticeCardKind, PracticeRating, PracticeTrack } from "@prisma/client";

/**
 * Deck icons are named in the content files, so the whitelist lives here rather
 * than a dynamic import - a typo in a JSON file falls back to a book instead of
 * crashing the page.
 */
const ICONS = {
  Book,
  Briefcase,
  Code2,
  Coffee,
  Ear,
  Handshake,
  HelpCircle,
  Library,
  Mail,
  MessageSquare,
  Phone,
  PhoneCall,
  Shapes,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  User,
  Users,
} as const;

export function deckIcon(name: string | null | undefined) {
  return ICONS[(name ?? "") as keyof typeof ICONS] ?? Book;
}

/* ------------------------------------------------------------------ tracks */

export const TRACKS = {
  interview: {
    enum: "INTERVIEW" as PracticeTrack,
    label: "Interviews",
    heading: "Interview practice",
    blurb:
      "What you say to a hiring manager. Answer shapes, your own stories, and the questions that come up every time.",
  },
  general: {
    enum: "GENERAL" as PracticeTrack,
    label: "General English",
    heading: "Professional and polite English",
    blurb:
      "The English around the job. Phone calls, meetings, requests, and what British understatement actually means.",
  },
} as const;

export type TrackSlug = keyof typeof TRACKS;

export function isTrackSlug(value: string): value is TrackSlug {
  return value === "interview" || value === "general";
}

export function trackSlugOf(track: PracticeTrack): TrackSlug {
  return track === "INTERVIEW" ? "interview" : "general";
}

/* ------------------------------------------------------------------- kinds */

export const KIND_META: Record<
  PracticeCardKind,
  { label: string; chip: string; cue: string; verb: string }
> = {
  QUESTION: {
    label: "Question",
    chip: "bg-sky-500/10 text-sky-300 ring-sky-500/20",
    cue: "Answer it out loud, then check yourself against the beats.",
    verb: "Answer it",
  },
  PHRASE: {
    label: "Phrase",
    chip: "bg-violet-500/10 text-violet-300 ring-violet-500/20",
    cue: "Say the phrase from memory. This one is about recall, word for word.",
    verb: "Say it",
  },
  SCENARIO: {
    label: "Scenario",
    chip: "bg-amber-500/10 text-amber-300 ring-amber-500/20",
    cue: "Play out your side of the exchange, in full.",
    verb: "Play it out",
  },
  DECODER: {
    label: "What it means",
    chip: "bg-emerald-500/10 text-emerald-300 ring-emerald-500/20",
    cue: "Say what they actually mean, and what you would do about it.",
    verb: "Decode it",
  },
};

/* ----------------------------------------------------------------- ratings */

export const RATINGS: {
  value: PracticeRating;
  label: string;
  hint: string;
  className: string;
  key: string;
}[] = [
  {
    value: "AGAIN",
    label: "Again",
    hint: "Could not produce it. Comes back before this session ends.",
    className: "bg-rose-500/10 text-rose-300 ring-rose-500/30 hover:bg-rose-500/20",
    key: "1",
  },
  {
    value: "HARD",
    label: "Hard",
    hint: "Got there, but it was a struggle.",
    className: "bg-amber-500/10 text-amber-300 ring-amber-500/30 hover:bg-amber-500/20",
    key: "2",
  },
  {
    value: "GOOD",
    label: "Good",
    hint: "Said it properly.",
    className: "bg-sky-500/10 text-sky-300 ring-sky-500/30 hover:bg-sky-500/20",
    key: "3",
  },
  {
    value: "EASY",
    label: "Easy",
    hint: "Said it without thinking.",
    className: "bg-emerald-500/10 text-emerald-300 ring-emerald-500/30 hover:bg-emerald-500/20",
    key: "4",
  },
];
