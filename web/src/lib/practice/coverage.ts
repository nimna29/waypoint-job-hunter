/**
 * Marking a spoken answer without a human listening to it.
 *
 * The runner can capture what the user actually said - through the browser's own
 * speech recognition, or typed from memory - and this decides which of a card's
 * key points made it into the answer. It is deliberately a DETERMINISTIC
 * keyword check and not a model judging the answer, for the same reason the ATS
 * simulator is deterministic: the same input must always give the same number,
 * or a before-and-after on a week of practice means nothing.
 *
 * It is honest about what it is. A key point is "hit" when most of its content
 * words appear in what was said, which catches the real failure mode - forgetting
 * a whole beat of the answer - and cannot judge whether a sentence was any good.
 * The UI says so; the self-rating buttons are what actually drive the schedule.
 */

/** Words too common to carry meaning. Kept small on purpose - over-stripping hides real misses. */
const STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "but", "if", "so", "as", "of", "at", "by", "for", "from", "in",
  "into", "on", "to", "with", "is", "am", "are", "was", "were", "be", "been", "being", "do",
  "does", "did", "have", "has", "had", "it", "its", "this", "that", "these", "those", "i", "my",
  "me", "we", "our", "us", "you", "your", "they", "them", "their", "he", "she", "his", "her",
  "not", "no", "than", "then", "there", "here", "very", "just", "also", "which", "what", "when",
  "who", "how", "why", "will", "would", "can", "could", "should", "about", "one", "up", "out",
]);

/**
 * Down to comparable letters. British and American spellings of the same word
 * are NOT reconciled here - the CV work has its own British-English rules, and
 * a spoken answer never sees a spell-checker anyway.
 */
export function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^a-z0-9'\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Crude singular form. Enough to match "migrations" against "migration". */
function stem(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && word.endsWith("es") && !word.endsWith("ses")) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

export function contentWords(text: string): string[] {
  return normalise(text)
    .split(" ")
    .filter((w) => w.length > 1 && !STOPWORDS.has(w))
    .map(stem);
}

export type PointResult = {
  text: string;
  hit: boolean;
  /** 0-1, how much of the point was found. Shown as a tooltip on a partial hit. */
  score: number;
};

export type AnswerCheck = {
  /** Fraction of key points hit, 0-1. Null when the card has no key points. */
  coverage: number | null;
  points: PointResult[];
  /** Overlap with the written model answer, 0-1. The recall measure for PHRASE cards. */
  similarity: number;
  /** Content words in the model answer that never appeared. Capped for display. */
  missing: string[];
  wordCount: number;
};

/** A point counts as hit when this much of its content survives into the answer. */
const HIT_THRESHOLD = 0.6;

export function checkAnswer(
  spoken: string,
  card: { answer: string; keyPoints?: string[] },
): AnswerCheck {
  const said = new Set(contentWords(spoken));
  const wordCount = normalise(spoken).split(" ").filter(Boolean).length;

  const points: PointResult[] = (card.keyPoints ?? []).map((text) => {
    const words = contentWords(text);
    if (words.length === 0) return { text, hit: false, score: 0 };
    const found = words.filter((w) => said.has(w)).length;
    const score = found / words.length;
    return { text, hit: score >= HIT_THRESHOLD, score };
  });

  const answerWords = contentWords(card.answer);
  const answerSet = [...new Set(answerWords)];
  const overlap = answerSet.filter((w) => said.has(w));
  const similarity = answerSet.length === 0 ? 0 : overlap.length / answerSet.length;

  return {
    coverage: points.length === 0 ? null : points.filter((p) => p.hit).length / points.length,
    points,
    similarity,
    missing: answerSet.filter((w) => !said.has(w)).slice(0, 24),
    wordCount,
  };
}

/**
 * The one-line verdict under the check. Worded so it never claims to have judged
 * the answer - only whether the beats were there.
 */
export function verdictOf(check: AnswerCheck): { label: string; tone: string } {
  const value = check.coverage ?? check.similarity;
  if (check.wordCount < 4) return { label: "Not much to go on", tone: "text-fg-faint" };
  if (value >= 0.85) return { label: "All the beats were there", tone: "text-emerald-300" };
  if (value >= 0.6) return { label: "Most of the beats were there", tone: "text-sky-300" };
  if (value >= 0.35) return { label: "Some beats missing", tone: "text-amber-300" };
  return { label: "Most beats missing", tone: "text-rose-300" };
}
