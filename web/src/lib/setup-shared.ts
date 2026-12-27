/**
 * Settings > Setup - the parts the browser needs too: the steps, the
 * profile files and the example each one starts from. Server code is in
 * lib/setup.ts.
 *
 * The examples are deliberately someone else's (Jane Smith, Acme Ltd) and
 * every line to replace is in [square brackets], so a file saved with an
 * example still in it is easy to spot - Setup counts them.
 */

export type StepId = "you" | "search" | "cv" | "evidence" | "rules" | "other" | "voice" | "ai" | "backups";

export type SetupStatus = {
  done: Record<StepId, boolean>;
  count: number;
  total: number;
  complete: boolean;
  dismissed: boolean;
};

export type SetupFileKey = "evidence" | "rules" | "other" | "voice";

/** The optional steps - each can be confirmed as it is, without writing anything. */
export const OPTIONAL_STEPS = ["other", "voice", "ai", "backups"] as const;
export type OptionalStepId = (typeof OPTIONAL_STEPS)[number];

const EVIDENCE = `# CV evidence bank

Every claim you can defend at interview - more than will ever fit on one CV.
When the app tailors a CV or writes a letter it may only use what is written
here, so give it detail: what you did yourself, the tools, the numbers, the
dates. Replace every line in [square brackets].

## Contact
- Email: [jane.smith@example.com]
- Phone: [+44 7700 900123]
- LinkedIn or website: [linkedin.com/in/example]
- Location: [Leeds, England]

## Profile
[Two or three sentences on who you are and what you are looking for.]

## Experience

### [Web Developer] - [Acme Ltd] - [Sep 2023 - present]
- [Built the booking API in Node.js and PostgreSQL, used by 40 staff a day.]
- [Cut the monthly report from two days to an hour by scripting it in Python.]

### [Sales Assistant] - [Example Retail] - [2021 - 2023]
- [Trained four new starters; handled the till and stock counts.]

## Education

### [BSc Computer Science] - [University of Example] - [2018 - 2021]
- [Final-year project: a room-booking app for the students' union. Grade: 2:1.]

## Projects

### [Project name] - [2025]
- [What it does, the stack, your part, and a result.]

## Skills
- [Languages: Python, JavaScript, SQL]
- [Tools: Git, Docker, Linux, Azure]

## Certifications
- [ITIL 4 Foundation (2024)]

## Awards, publications and volunteering
- [Anything else you can talk about.]
`;

const RULES = `# Candidate profile

Who you are, and what you can and cannot apply for. The AI reads this before
it scores a job or writes anything for you, so plain facts beat polish.
Replace every line in [square brackets] and delete what does not apply.

## About you
- Name: [Jane Smith]
- Lives in: [Leeds, England]
- Education: [BSc Computer Science, University of Example, 2021]
- Experience in one line: [three years as a web developer at Acme Ltd]

## Right to work
- [Citizen / work visa until June 2030 / needs visa sponsorship]

## Where you will work
- Places: [Leeds, Sheffield, York]
- Remote, hybrid or on site: [any / hybrid, at most two days in the office]
- Willing to move: [yes, anywhere in the UK / no]

## Roles you want
- [Web developer, front-end developer, software developer]

## Hard limits - rule these jobs out
- [In the office more than three days a week]
- [Needs a qualification, licence or clearance I do not have: name it here]
- [Pays less than £30,000]

## Anything else the AI should know
- [One month's notice. Prefers smaller companies.]
`;

const OTHER = `# Other jobs

The second side of the board: work outside your main career that you would
take as well - a backup plan, or the job that pays the bills while you look.
The AI reads this, as well as your candidate profile, before it scores a job
on the Other side. Replace every line in [square brackets] and delete what does
not apply.

## Why this side
- [Weekend work alongside my main job.]

## What you can evidence
- [Sales assistant, Example Retail, 2021 - 2023: tills, stock counts, helping
  customers, training new starters.]
- [Food hygiene level 2.]

## The jobs you want, in order
1. [Retail]
2. [Cafes and hospitality]
3. [Warehouse and distribution]

## Hard limits - rule these jobs out
- [Weekdays before 6pm.]
- [Night shifts.]
- [Door-to-door or commission-only sales.]

## Pay
- [At least £13 an hour.]

## Getting there
- [Within 10 miles of Leeds, by train or bicycle.]
`;

const VOICE = `# Writing voice

How your CVs, letters and messages should sound. The AI follows this whenever
it writes for you. Keep what is true for you and delete the rest.

## Tone
- [British / American] English, plain words, short sentences.
- Confident, never boastful - the evidence does the selling.
- Polite to the reader without grovelling.

## Always
- Lead with what you did, then the result.
- Name the tools, the numbers and the dates.

## Never
- Words that read as machine-written: delve, leverage, passionate about,
  thrilled, seamlessly, proven track record, hit the ground running, synergy,
  in today's fast-paced world.
- Em or en dashes - use a plain hyphen.

## A sample of your own writing
[Paste a paragraph or two that you wrote yourself - an email, a report, a
cover letter you were happy with. The AI matches its rhythm and its words.]
`;

export const SETUP_FILES: Record<SetupFileKey, { path: string; starter: string }> = {
  evidence: { path: "profile/master-cv.md", starter: EVIDENCE },
  rules: { path: "profile/candidate-profile.md", starter: RULES },
  other: { path: "profile/other-jobs-profile.md", starter: OTHER },
  voice: { path: "profile/writing-voice.md", starter: VOICE },
};

const norm = (s: string) => s.replace(/\r\n/g, "\n").trim();

/** Still the untouched example? */
export const isStarter = (key: SetupFileKey, text: string) => norm(text) === norm(SETUP_FILES[key].starter);

/** How many [example] lines are left to replace. Markdown links "[x](y)" are not counted. */
export const placeholdersLeft = (text: string) => (text.match(/\[[^\]\n]{2,}\](?!\()/g) ?? []).length;
