/**
 * The AI chat's catalogue - provider presets, context blocks and quick prompts.
 *
 * Safe to import from the browser: nothing in here touches a key, the database
 * or the disk. The server half lives next to it (providers.ts, adapters.ts,
 * context.ts).
 *
 * Added 2026-11-08 at their request: "Connecting LLM, This could be through API key
 * or Using Local LLM like Olama or LM studio ... make this app self sustain
 * without even Claude code as well. Both options will be available."
 */

export type LlmKindId = "ANTHROPIC" | "OPENAI_COMPATIBLE" | "OLLAMA" | "AGENT_CLI";

export type ProviderPreset = {
  id: string;
  label: string;
  kind: LlmKindId;
  baseUrl: string;
  /** False for a model server on this PC. */
  needsKey: boolean;
  /** Runs on this PC - nothing leaves the machine. */
  local: boolean;
  /** The model a new connection suggests. Blank where the list should decide. */
  model: string;
  contextWindow: number;
  /** Where to get a key, or how to get the server running. */
  setupUrl?: string;
  /** The usual name of the key's environment variable. */
  keyEnv?: string;
  blurb: string;
  /** An agent CLI on this PC (AGENT_CLI): no address and no key - it uses its own sign-in. */
  agent?: boolean;
};

/*
 * 127.0.0.1 rather than localhost for the two local servers, on purpose. Node
 * resolves "localhost" to ::1 first, and Ollama and LM Studio listen on IPv4
 * only by default, so "localhost" fails with ECONNREFUSED while the same
 * address works in a browser - the most common way a local setup "does not work".
 */
export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: "anthropic",
    label: "Anthropic (Claude API)",
    kind: "ANTHROPIC",
    baseUrl: "https://api.anthropic.com",
    needsKey: true,
    local: false,
    model: "claude-sonnet-5-5",
    contextWindow: 200000,
    setupUrl: "https://console.anthropic.com/settings/keys",
    keyEnv: "ANTHROPIC_API_KEY",
    blurb: "Claude through the API. Paid per token, separate from a Claude subscription.",
  },
  {
    id: "openai",
    label: "OpenAI",
    kind: "OPENAI_COMPATIBLE",
    baseUrl: "https://api.openai.com/v1",
    needsKey: true,
    local: false,
    model: "",
    contextWindow: 128000,
    setupUrl: "https://platform.openai.com/api-keys",
    keyEnv: "OPENAI_API_KEY",
    blurb: "GPT models. Paid per token.",
  },
  {
    id: "gemini",
    label: "Google Gemini",
    kind: "OPENAI_COMPATIBLE",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    needsKey: true,
    local: false,
    model: "",
    contextWindow: 1000000,
    setupUrl: "https://aistudio.google.com/apikey",
    keyEnv: "GEMINI_API_KEY",
    blurb: "Gemini through Google's OpenAI-compatible endpoint. Has a free tier with rate limits.",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    kind: "OPENAI_COMPATIBLE",
    baseUrl: "https://openrouter.ai/api/v1",
    needsKey: true,
    local: false,
    model: "",
    contextWindow: 128000,
    setupUrl: "https://openrouter.ai/keys",
    keyEnv: "OPENROUTER_API_KEY",
    blurb: "One key for hundreds of models from every vendor, some of them free.",
  },
  {
    id: "groq",
    label: "Groq",
    kind: "OPENAI_COMPATIBLE",
    baseUrl: "https://api.groq.com/openai/v1",
    needsKey: true,
    local: false,
    model: "",
    contextWindow: 128000,
    setupUrl: "https://console.groq.com/keys",
    keyEnv: "GROQ_API_KEY",
    blurb: "Open models served very fast. Free tier with rate limits.",
  },
  {
    id: "mistral",
    label: "Mistral",
    kind: "OPENAI_COMPATIBLE",
    baseUrl: "https://api.mistral.ai/v1",
    needsKey: true,
    local: false,
    model: "",
    contextWindow: 128000,
    setupUrl: "https://console.mistral.ai/api-keys",
    keyEnv: "MISTRAL_API_KEY",
    blurb: "Mistral's own models, hosted in the EU.",
  },
  {
    id: "ollama",
    label: "Ollama (on this PC)",
    kind: "OLLAMA",
    baseUrl: "http://127.0.0.1:11434",
    needsKey: false,
    local: true,
    model: "",
    contextWindow: 16384,
    setupUrl: "https://ollama.com/download",
    blurb: "Free and private: the model runs on this PC. Pull one first, e.g. `ollama pull qwen3:8b`.",
  },
  {
    /* 2026-11-22, queue item 2b: their own Claude Code, started headless per
       message with the Waypoint MCP server as its only tools (lib/agents). */
    id: "claude-code",
    label: "Claude Code (installed on this PC)",
    kind: "AGENT_CLI",
    baseUrl: "",
    needsKey: false,
    local: false,
    model: "",
    contextWindow: 200000,
    setupUrl: "https://claude.com/claude-code",
    agent: true,
    blurb:
      "Your own Claude Code on your own sign-in - a Claude subscription or your own API key. It works on the board through the app's tools.",
  },
  {
    id: "lmstudio",
    label: "LM Studio (on this PC)",
    kind: "OPENAI_COMPATIBLE",
    baseUrl: "http://127.0.0.1:1234/v1",
    needsKey: false,
    local: true,
    model: "",
    contextWindow: 8192,
    setupUrl: "https://lmstudio.ai",
    blurb: "Free and private. Load a model, then start the server on the Developer tab.",
  },
  {
    id: "custom",
    label: "Other OpenAI-compatible server",
    kind: "OPENAI_COMPATIBLE",
    baseUrl: "http://127.0.0.1:8000/v1",
    needsKey: false,
    local: false,
    model: "",
    contextWindow: 32000,
    blurb: "Anything that speaks the OpenAI chat API: vLLM, llama.cpp, LocalAI, DeepSeek, Together.",
  },
];

export const presetOf = (id: string | null | undefined) =>
  PROVIDER_PRESETS.find((p) => p.id === id) ?? PROVIDER_PRESETS[PROVIDER_PRESETS.length - 1];

/** A provider as the browser sees it - never the key, only whether there is one. */
export type PublicProvider = {
  id: string;
  name: string;
  kind: LlmKindId;
  preset: string;
  baseUrl: string;
  hasKey: boolean;
  /** The last four characters, so they can tell two keys apart. */
  keyHint: string | null;
  apiKeyEnv: string | null;
  /** The key is set but cannot be decrypted - web/.llm-secret changed or went missing. */
  keyUnreadable: boolean;
  model: string;
  contextWindow: number;
  maxTokens: number | null;
  temperature: number | null;
  isDefault: boolean;
  enabled: boolean;
  local: boolean;
  lastTestAt: string | null;
  lastTestOk: boolean | null;
  lastTestNote: string | null;
};

/* ------------------------------------------------------------------ context */

/**
 * What the model is told before the conversation starts. Each block is a
 * switch on the chat, so a small local model with an 8k window can run with
 * the job alone while a cloud model gets the whole evidence bank.
 *
 * `files` are read from disk, falling back to the vault copy in the database.
 */
export type ContextBlockId = "job" | "constraints" | "cv" | "voice" | "rubric" | "board";

export type ContextBlockMeta = {
  id: ContextBlockId;
  label: string;
  blurb: string;
  /** Only offered on a chat that is linked to a job. */
  jobOnly?: boolean;
};

export const CONTEXT_BLOCKS: ContextBlockMeta[] = [
  {
    id: "job",
    label: "This job",
    blurb: "The advert, the fit assessment, the status and the notes on the job page.",
    jobOnly: true,
  },
  {
    id: "constraints",
    label: "Candidate profile",
    blurb: "profile/candidate-profile.md - who you are, what you can and cannot apply for.",
  },
  {
    id: "cv",
    label: "CV evidence bank",
    blurb: "profile/master-cv.md - every claim you can defend. Large, about 27k tokens.",
  },
  {
    id: "voice",
    label: "Writing voice",
    blurb: "profile/writing-voice.md - how your CVs and letters are written. About 14k tokens.",
  },
  {
    id: "rubric",
    label: "Scoring rubric",
    blurb: "How a job is scored: your job-fit-scoring skill if you have one, else the app's built-in rubric, with the Other or Abroad rules for those jobs.",
    jobOnly: true,
  },
  {
    id: "board",
    label: "The board",
    blurb: "The Apply next list and the newest untriaged jobs, one line each.",
  },
];

/** What a new chat starts with. The CV is on for a job: almost every job question needs it. */
/**
 * A connection that starts on the short context: a model on this PC (a small
 * window), or an agent CLI, which reads the evidence bank itself through the
 * get_profile tool when it needs it rather than being sent it every message.
 */
export const startsLight = (p: { local: boolean; kind: LlmKindId } | null | undefined) =>
  Boolean(p && (p.local || p.kind === "AGENT_CLI"));

export function defaultContext(hasJob: boolean, local: boolean): ContextBlockId[] {
  if (hasJob) return local ? ["job", "constraints"] : ["job", "constraints", "cv"];
  /* No board by default (2026-11-09, their words: "No need to select the entire
     board everytime"). One job is attached from the picker instead, and the
     "What should I apply to first?" prompt switches the board on itself. */
  return local ? ["constraints"] : ["constraints", "cv"];
}

/** The blocks that only mean something with a job attached. */
export const JOB_ONLY_BLOCKS = new Set<string>(
  ["job", "rubric"] satisfies ContextBlockId[],
);

/** The usual four-characters-a-token rule. Labelled "about" wherever it is shown. */
export const estimateTokens = (s: string) => Math.ceil(s.length / 4);

export const formatTokens = (n: number) =>
  n >= 10000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);

/* ------------------------------------------------------------ quick prompts */

export type QuickPrompt = {
  label: string;
  prompt: string;
  /** Context blocks this prompt switches on before it is sent. */
  needs?: ContextBlockId[];
  /** Put it in the box for them to finish, rather than sending it. */
  fillOnly?: boolean;
};

/* ------------------------------------------------------------- the CV build */

/**
 * The tailored CV, built by the app - 2026-11-09. Their words, after Gemma wrote a
 * whole CV as text and the app did nothing with it: "the entire process should
 * be automated". The model does NOT retype the CV: Gemma's attempt dropped half
 * the skills and got their email address wrong. It writes the one part tailoring
 * changes - the PROFILE paragraph - and picks which of their CVs to start from;
 * the app builds the Word file from their own template with `cv:build`, so every
 * job, date, skill and contact detail stays exactly as they wrote it.
 */
export const CV_BASES = {
  general: "the software development CV",
  cyber: "the cybersecurity CV",
  balanced: "the balanced CV, development and security equally",
} as const;

export const CV_MAX_WORDS = 84;

export const CV_PROMPT = [
  "Tailor my CV for this job. The app builds the Word file from my own CV template and keeps every job, date, skill and contact detail exactly as they are, so do NOT write out the whole CV. Write two things only.",
  "",
  "1. A new PROFILE paragraph: at most 84 words, in the first person like the PROFILE in my CV evidence bank, in the English your rules name, plain hyphens only, the advertised job title used verbatim, the advert's own terms only where my CV genuinely evidences them, and nothing I could not defend in an interview. Lead with what is true of me and not of every other applicant - never open with 'I am writing', 'Currently pursuing' or a list of adjectives.",
  '2. Which of my CVs to start from: "general" (software development), "cyber" (security roles) or "balanced" (both, or unclear).',
  "",
  'Show the paragraph with its word count, give one line on why that CV, then end with exactly one fenced json block: {"cvProfile": "the paragraph", "cvBase": "general"}',
].join("\n");

export type CvDraft = {
  profile: string;
  base: string | null;
  /** "json" when the model followed the contract; "heading" when it wrote a whole CV and the PROFILE section was lifted out. */
  from: "json" | "heading";
};

const stripMd = (s: string) =>
  s
    .replace(/\*\*|__|`/g, "")
    .replace(/(^|\s)[*_]([^*_]+)[*_](?=\s|[.,;:]|$)/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();

const PROFILE_HEADING =
  /^(?:#{1,6}[ \t]*|\*\*)(?:PROFILE|Profile|PROFESSIONAL PROFILE|Professional Profile|PERSONAL PROFILE|Personal Profile)(?:\*\*)?[ \t]*:?[ \t]*\n+([\s\S]+?)(?=\n[ \t]*\n|\n#{1,6}\s|$)/m;

/**
 * The CV profile in a reply, if there is one. The json block wins; failing
 * that, a reply that wrote a whole CV in markdown has its PROFILE section's
 * paragraph taken, so a free-typed "make me a CV" still ends in a Word file.
 */
export function findCvDraft(text: string): CvDraft | null {
  const blocks = [...text.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/g)].map((m) => m[1]);
  for (const raw of blocks.reverse()) {
    try {
      const j = JSON.parse(raw) as Record<string, unknown>;
      const p = j.cvProfile;
      if (typeof p === "string" && p.trim().split(/\s+/).length >= 15) {
        return { profile: stripMd(p), base: typeof j.cvBase === "string" ? j.cvBase : null, from: "json" };
      }
    } catch {
      /* not this block */
    }
  }
  const m = text.match(PROFILE_HEADING);
  if (m) {
    const p = stripMd(m[1]);
    const n = p.split(" ").length;
    if (n >= 15 && n <= 250) return { profile: p, base: null, from: "heading" };
  }
  return null;
}

/** What the CV build route answers - shared by the server and the chat. */
export type CvBuildResult = {
  ok: boolean;
  base: string;
  profileWords: number;
  filename: string | null;
  attachmentId: string | null;
  pages: number | null;
  fill: number | null;
  ats: { score: number; band: string } | null;
  /** Required terms from the advert that the built CV never says. */
  missing: string[];
  /** Worth a look before sending: a claim not in the evidence bank, the title missing, and so on. */
  warnings: string[];
  /** What was left out to keep it within the page limit, in order. */
  trimmed: string[];
  error: string | null;
};

/*
 * Each prompt carries the rule that a Claude Code session would have read from
 * CLAUDE.md, because a model in the chat has not read it. The cover letter one
 * asks first and drafts second: rule 14, "for a cover letter, ask - never imagine".
 */
export const JOB_PROMPTS: QuickPrompt[] = [
  {
    label: "Score this job",
    needs: ["job", "constraints", "cv", "rubric"],
    prompt:
      "Score this job against my CV as the hiring manager would, following the scoring rubric exactly: check the hard gates first, score the six dimensions, compute the weighted total and apply any cap. Explain your reasoning briefly, then end your reply with the Step 4 output as one fenced ```json block containing fitScore, fitVerdict, fitBreakdown (role, stack, seniority, eligibility, value, winprob, each with score and note), fitRationale, strengths, gaps, redFlags, keywordsToMirror, requiresSecurityClearance, visaSponsorship and drivingLicence.",
  },
  {
    label: "Strengths and gaps",
    needs: ["job", "cv"],
    prompt:
      "Map each stated requirement in this advert to the evidence in my CV. Give a short table: requirement, my evidence (or none), and how strong the match is. Then name the two gaps an interviewer is most likely to probe and how I can answer them honestly.",
  },
  {
    label: "Draft a cover letter",
    needs: ["job", "cv", "voice"],
    prompt:
      "I want a cover letter for this job. Before you draft anything, read the advert for details only I can supply - a reference number, where I saw the advert, a named contact, salary expectations, or a question the letter must answer - and ask me for all of them in one message. If there are none, say so and draft the letter: formal and polite, plain hyphens only, no claim that is not in my CV, and never an opening like 'I am writing to apply'.",
  },
  {
    label: "Build my CV",
    needs: ["job", "cv", "voice"],
    prompt: CV_PROMPT,
  },
  {
    label: "Interview questions",
    needs: ["job", "cv"],
    prompt:
      "List the ten questions this employer is most likely to ask me at interview, given the advert and my CV. For each, give the shape of a strong answer built only from my real evidence. Where only I can supply the story, say so instead of inventing one.",
  },
  {
    label: "Answer an application question",
    needs: ["job", "cv", "voice"],
    fillOnly: true,
    prompt:
      "Answer this application question for me in formal and polite, plain hyphens only, using only evidence from my CV. Keep it under the word limit if one is given and give the character count at the end.\n\nQuestion: ",
  },
];

export const GENERAL_PROMPTS: QuickPrompt[] = [
  {
    label: "What should I apply to first?",
    needs: ["board", "constraints"],
    prompt:
      "Look at my board and tell me which three jobs to apply to first and why, taking closing dates, fit scores and how competitive each one looks into account.",
  },
  {
    label: "Polish an email",
    needs: ["voice"],
    fillOnly: true,
    prompt:
      "Make this email professional and polite, keeping my meaning and my voice. Plain hyphens only, no grovelling, no 'I hope this email finds you well'.\n\n",
  },
  {
    label: "Prepare for a call",
    needs: ["constraints", "cv"],
    fillOnly: true,
    prompt:
      "I have a call coming up. Help me prepare: what they are likely to ask, what I should ask them, and the three points from my CV I most want to land.\n\nWho it is with and what it is about: ",
  },
];

/* ------------------------------------------------------- the score contract */

export const VERDICTS = ["Exceptional", "Strong", "Good", "Worth a shot", "Marginal", "Skip"] as const;

/**
 * Finds the scoring JSON in an assistant reply, if there is one. The last fenced
 * json block with a numeric fitScore wins, because a model that corrects itself
 * mid-reply means the later one.
 */
export function findScoreJson(text: string): Record<string, unknown> | null {
  const blocks = [...text.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/g)].map((m) => m[1]);
  for (const raw of blocks.reverse()) {
    try {
      const v = JSON.parse(raw);
      if (v && typeof v === "object" && typeof v.fitScore === "number" && v.fitBreakdown) {
        return v as Record<string, unknown>;
      }
    } catch {
      /* not JSON - keep looking */
    }
  }
  return null;
}

/* ---------------------------------------------------------- thinking blocks */

/**
 * Local reasoning models (Qwen 3, DeepSeek R1) often write their thinking
 * inline as <think>...</think>. Split it out so the answer reads cleanly, and
 * so an unclosed <think> while it is still streaming shows as thinking too.
 */
export function splitThinking(text: string): { thinking: string; answer: string } {
  const open = text.indexOf("<think>");
  if (open === -1) return { thinking: "", answer: text };
  const close = text.indexOf("</think>", open);
  if (close === -1) {
    return { thinking: text.slice(open + 7).trim(), answer: text.slice(0, open).trim() };
  }
  const rest = splitThinking(text.slice(close + 8));
  return {
    thinking: [text.slice(open + 7, close).trim(), rest.thinking].filter(Boolean).join("\n\n"),
    answer: (text.slice(0, open) + rest.answer).trim(),
  };
}
