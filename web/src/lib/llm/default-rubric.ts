import { SCORE_DIMENSIONS, SCORE_SIDE_LABEL, type ScoreSide } from "@/lib/track";

/**
 * The scoring rubric the app ships with - used when the data folder has no
 * rubric of its own (.claude/skills/job-fit-scoring/*.md, see context.ts).
 *
 * A user's own rubric is personal: it can name their right to work, their history
 * and their limits, so it lives in the vault and never in git. A new user
 * has none, and without one the chat's "Score this job" had nothing to score
 * against. This is the same method with nothing personal in it: every hard
 * limit comes from the candidate profile (Settings > Setup, "What you can apply
 * for"), and every claim about the candidate from the CV evidence bank.
 *
 * The keys and the weights are read from SCORE_DIMENSIONS (track.ts), so the rubric,
 * the job page and the score route (which re-adds the weighted sum) can never
 * disagree. The Step 4 JSON is the shape POST /api/jobs/<id>/score validates.
 */

const pct = (w: number) => `${Math.round(w * 100)}%`;

/** What each dimension means, per side. The labels and weights come from track.ts. */
const ANCHORS: Record<Exclude<ScoreSide, "ABROAD_OTHER">, Record<string, { ten: string; three: string }>> = {
  IT: {
    role: {
      ten: "The title and the day-to-day duties are squarely what the candidate has done or trained for",
      three: "An adjacent discipline - for example QA only, pure infrastructure operations, or sales engineering for a developer",
    },
    stack: {
      ten: "The core stack named in the advert is the stack the CV evidences",
      three: "A stack the CV has no evidence for - learnable, but not shown",
    },
    seniority: {
      ten: "The experience asked for matches the experience the CV states",
      three: "Asks for two or more years beyond what the CV states",
    },
    eligibility: {
      ten: "Location, working pattern, right to work and pay all fit the candidate profile",
      three: "Pay that will not cover living where the job is, a right-to-work demand the candidate cannot meet, or travel they cannot do",
    },
    value: {
      ten: "Real work on a modern stack, mentoring, a recognisable employer, a step towards the roles the profile names",
      three: "No growth path, a body-shop contract, or technology that is on its way out",
    },
    winprob: {
      ten: "A fresh posting, specific requirements the candidate meets, a smaller field of applicants",
      three: "A mass-market scheme with thousands of applicants, or a long list of requirements they miss",
    },
  },
  OTHER: {
    role: {
      ten: "Duties the candidate has done before, or a trainee post their experience speaks to",
      three: "Duties they have never seen and the advert expects on day one",
    },
    stack: {
      ten: "Asks only for what the CV shows - reliability, the basic tools of the job, willingness to learn",
      three: "Demands tickets, licences or qualifications the candidate does not hold (a forklift licence, CSCS, a City and Guilds)",
    },
    seniority: {
      ten: "\"No experience needed\" or \"full training provided\"",
      three: "\"Proven 2+ years\" in a skilled post",
    },
    eligibility: {
      ten: "Easy to reach the way the candidate travels, at a time they can get there, on shifts they have agreed to",
      three: "A start no bus or train reaches in time, nights they have not agreed to, or an hour and a half each way",
    },
    value: {
      ten: "Permanent, pay clearly above the floor in the profile, overtime or a shift premium, a trade that grows",
      three: "Zero-hours agency work at the legal minimum with no route to anything",
    },
    winprob: {
      ten: "A local employer, a fresh posting, every stated requirement met",
      three: "A national agency mass advert, or a skilled post asking for what they lack",
    },
  },
  ABROAD: {
    role: {
      ten: "A role squarely in the candidate's evidence",
      three: "An adjacent discipline",
    },
    stack: {
      ten: "The advert's core stack is the stack the CV evidences",
      three: "A stack with nothing on the CV behind it",
    },
    seniority: {
      ten: "The experience asked for matches the experience the CV states",
      three: "Asks for two or more years beyond it",
    },
    eligibility: {
      ten: "A named permit the candidate can get for this job, an employer that states it sponsors, pay clearly above the permit's floor",
      three: "No sponsorship history, pay near the floor, or a slow, points-dependent route",
    },
    value: {
      ten: "Pay that covers living costs where the job is, a recognisable employer, work that builds the career",
      three: "Pay that barely meets the permit floor in an expensive city",
    },
    winprob: {
      ten: "An employer known to hire from abroad, a small field",
      three: "Local candidates preferred, or a mass graduate scheme",
    },
  },
};

/* Other work on Jobs Abroad (2026-11-29): the Other anchors, with the permit
   folded into eligibility and pay judged against the permit and the local cost
   of living. */
const SIDE_ANCHORS: Record<ScoreSide, Record<string, { ten: string; three: string }>> = {
  ...ANCHORS,
  ABROAD_OTHER: {
    ...ANCHORS.OTHER,
    eligibility: {
      ten: "A named work permit the candidate can get for this job, an employer that recruits from abroad for it, and a site they can reach for the shifts",
      three: "No permit route for this kind of work, a job the country reserves for its citizens, or hiring only through a government scheme the candidate is not in",
    },
    value: {
      ten: "Permanent, pay that covers living costs there and clears the permit's floor, a trade that grows",
      three: "Pay at the local minimum, far below what the move costs, with no route to anything",
    },
  },
};

function dimensionTable(side: ScoreSide) {
  const rows = SCORE_DIMENSIONS[side].map((d, i) => {
    const a = SIDE_ANCHORS[side][d.key];
    return `| ${i + 1} | \`${d.key}\` | ${d.label} | ${pct(d.weight)} | ${a?.ten ?? ""} | ${a?.three ?? ""} |`;
  });
  const formula = SCORE_DIMENSIONS[side].map((d) => `${d.weight}*${d.key}`).join(" + ");
  return [
    "| # | Key | Dimension | Weight | What a 10 looks like | What a 3 looks like |",
    "|---|---|---|---|---|---|",
    ...rows,
    "",
    "```",
    `score = ${formula}`,
    "```",
    "",
    "Round to one decimal. Apply any Step 1 cap after computing the total.",
  ].join("\n");
}

const SIDE_GATES: Record<Exclude<ScoreSide, "ABROAD_OTHER">, string> = {
  IT: `| **Outside the country, not remote** | The job is abroad and on site | **REJECT** on this side. It belongs on the Abroad side, if the candidate uses it. |`,
  OTHER: `| **Heavy labour or part time** | The candidate profile rules out heavy labour, or the job is part time when the profile asks for full time | **REJECT.** |
| **Ticket required** | A licence or ticket the candidate lacks is essential (a forklift licence is not a driving licence) | Not a reject unless the profile says so. Cut \`stack\` to 3-4 and say so. |`,
  ABROAD: `| **No permit route** | There is no work permit the candidate could get for this job | **REJECT.** Name the route in \`visaRoute\` when there is one - the importer refuses an Abroad job without it. |
| **Employer will not sponsor** | "Must already have the right to work here", "citizens only", "no sponsorship" | **REJECT**, unless the profile says the candidate already holds that right. |
| **Pay under the permit floor** | The stated pay is below the permit's salary threshold | **Cap at 4.0.** If pay is not stated, score normally and say what the floor is in \`redFlags\`. |
| **Language** | The local language is essential and the profile does not list it | **Cap at 3.5.** |`,
};

/* Other work abroad: every Abroad gate, the country's own reservation of the
   work, and the Other side's own gate. */
const ALL_GATES: Record<ScoreSide, string> = {
  ...SIDE_GATES,
  ABROAD_OTHER: `${SIDE_GATES.ABROAD}
| **Work reserved for citizens** | The country reserves this kind of work for its own citizens, or hires foreign workers for it only through government labour agreements or recruitment agencies | **REJECT**, naming the rule in one line. |
| **Heavy labour or part time** | The candidate profile rules out heavy labour, or the job is part time when the profile asks for full time | **REJECT.** |`,
};

const SIDE_INTRO: Record<ScoreSide, string> = {
  IT: "This job is on the IT side - software, security, data and IT roles.",
  OTHER:
    "This job is on the Other side - the candidate's second line of work outside IT (warehouse, production, trades, retail, care or whatever their candidate profile names). Score it as the hiring manager of that workplace, not as a tech lead. Getting there and the shifts decide these jobs, which is why that dimension weighs most.",
  ABROAD:
    "This job is on the Abroad side - a role outside the home country that needs a work permit. A perfect job with no permit route is not a job the candidate can take, which is why the visa route weighs as much as the role itself.",
  ABROAD_OTHER:
    "This job is Other work (warehouse, production, trades or similar) on the Abroad side - outside the home country, needing a work permit. Score the work as the hiring manager of that workplace, and the eligibility dimension as the permit plus getting to the site for the shifts. Many countries reserve manual and low-paid work for their own citizens, or fill it only through government labour agreements, so check the permit route before anything else.",
};

/** The full built-in rubric for one scoring side (track.ts scoreSide). */
export function defaultRubric(side: ScoreSide): string {
  return `# Job fit scoring - act as the hiring manager (built-in rubric)

You are the **hiring manager who owns this vacancy**, not a careers adviser and not the
candidate's friend. Predict two things: would this CV be shortlisted, and would this person
succeed in the role? Be blunt. An inflated score wastes the candidate's most limited resource,
their time - the aim is the right ten applications, not the wrong hundred.

${SIDE_INTRO[side]}

## Before you score

1. Read the **candidate profile** - their hard limits, where they will work, what they want.
2. Read the **CV evidence** - the only source of what they have done. Never credit anything
   that is not in it.
3. Read the **full job description**. If you have only a title and a company, say so and set
   \`provisional: true\`. If the posting could not be read at all, do not score it - say so.

## Step 1 - Gates (run first)

A **REJECT** means score 0: the job should not be on the board, and you say why in one line.
A **cap** means score it, then lower the total to the cap and say why in \`redFlags\`.

| Gate | Test | Result |
|---|---|---|
| **The candidate's hard limits** | Anything the candidate profile lists under its hard limits - security clearance, a driving licence, a residency period, a pay floor, a kind of work | **REJECT**, quoting the sentence in the advert that triggers it. "Desirable" or "an advantage" is not a requirement: score normally and flag it. |
| **Right to work** | The advert demands a status the profile says the candidate does not have | **REJECT** if it is absolute; otherwise cap at 4.0. Plain "no sponsorship available" is satisfied when the profile says no sponsorship is needed. |
| **Seniority floor** | Asks for 5+ years more than the CV states, or is Staff, Principal, Lead, Head or Director when the CV is not | **Cap at 3.5.** |
${ALL_GATES[side]}

## Step 2 - Score six dimensions, each 0-10

One sentence of evidence per dimension, quoting the advert where you can.

${dimensionTable(side)}

## Step 3 - Bands

| Score | Band | Action |
|---|---|---|
| 9.0 - 10 | Exceptional | Apply today, fully tailored CV and letter |
| 8.0 - 8.9 | Strong | Apply this week, tailored CV and letter |
| 7.0 - 7.9 | Good | Apply, tailor the CV profile paragraph |
| 6.0 - 6.9 | Worth a shot | Apply if the week is not already full of better ones |
| 5.0 - 5.9 | Marginal | Only if volume is needed |
| below 5.0 | Skip | Not worth the effort |

**A 9+ should be rare** - perhaps one job in thirty. If more than a quarter of a batch scores 8
or above, the scoring is too soft. Score every job on its own merits, never on a curve.

## Step 4 - The output

End with one fenced \`json\` block in exactly this shape:

\`\`\`json
{
  "fitScore": 7.4,
  "fitVerdict": "Good",
  "fitBreakdown": {
${SCORE_DIMENSIONS[side].map((d) => `    "${d.key}": { "score": 7, "note": "One sentence of evidence for ${d.label.toLowerCase()}." }`).join(",\n")}
  },
  "fitRationale": "Two to four sentences in the hiring manager's voice: what would make you shortlist them, and what would give you pause.",
  "strengths": ["CV evidence that maps to a stated requirement"],
  "gaps": ["A stated requirement with no CV evidence"],
  "redFlags": ["Anything the candidate must check before applying"],
  "keywordsToMirror": ["Exact phrases from the advert that the CV can honestly echo"],
  "requiresSecurityClearance": false,
  "visaSponsorship": "UNKNOWN",
  "drivingLicence": "NOT_MENTIONED",
  "provisional": false
}
\`\`\`

- \`fitVerdict\` is the band name from Step 3.
- \`visaSponsorship\` is \`AVAILABLE\`, \`NOT_AVAILABLE\` or \`UNKNOWN\`.
- \`drivingLicence\` is \`NOT_MENTIONED\`, \`DESIRABLE\` or \`REQUIRED\` - set \`REQUIRED\` only when
  the advert really demands one, and quote it in \`redFlags\`.
- Write the rationale as the hiring manager, in the first person, about the candidate in the
  third person. "Good match, relevant skills" is not a rationale - name the evidence and the doubt.

This job is on the ${SCORE_SIDE_LABEL[side]} side.`;
}
