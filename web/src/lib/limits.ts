import type { Prisma, PrismaClient } from "@prisma/client";

/**
 * The user's hard limits - the jobs the importer refuses to list for them.
 * Until 2026-11-22 a fixed set was written into validateBusinessRules
 * (lib/job-schema.ts), so every install refused the same jobs whether or not
 * that suited the person using it.
 *
 * Now they are settings (Settings > Profile), one AppState row per database.
 * A new install starts with none of them; a database from before the change
 * was given the old set, so its board behaves exactly as before.
 *
 * What stays in code is structure, not preference: a job outside the home
 * country on the IT side must be remote (its table is "International remote"), the
 * Other side is the home country only, and a Jobs Abroad job needs a work-permit route.
 *
 * Browser-safe: types and defaults only, plus two functions that take the
 * database as an argument.
 */

export const LIMITS_KEY = "limits";

export type HardLimits = {
  /** Refuse roles that need security clearance (SC, DV, NPPV and the like). */
  noClearance: boolean;
  /** Refuse roles that require a full driving licence or their own vehicle. */
  noDrivingLicence: boolean;
  /** A remote job outside the home country is listed only at or above this fit. null: any. */
  internationalMinFit: number | null;
};

export const NO_LIMITS: HardLimits = { noClearance: false, noDrivingLicence: false, internationalMinFit: null };

export const LIMIT_META: Record<keyof HardLimits, { label: string; blurb: string }> = {
  noClearance: {
    label: "I cannot get security clearance",
    blurb: "Roles that need SC, DV, NPPV or similar vetting are refused at import, however well they score.",
  },
  noDrivingLicence: {
    label: "I do not hold a full driving licence",
    blurb: "Roles that require a licence or your own vehicle are refused. \"Desirable\" is still listed, and flagged.",
  },
  internationalMinFit: {
    label: "Remote jobs outside your home country: minimum fit",
    blurb: "Below this fit score, a remote job based abroad is not listed. Leave blank to list them all.",
  },
};

/**
 * The limits as a few lines for a scorer - the chat's rubric and the MCP
 * get_scoring_rubric tool append it, so a model scores against the same limits
 * the importer enforces. "" when none is set.
 */
export function limitsForScorer(l: HardLimits): string {
  const lines = [
    l.noClearance && "- The candidate cannot get security clearance: a role that requires SC, DV, NPPV or similar vetting is a REJECT.",
    l.noDrivingLicence &&
      "- The candidate holds no full driving licence: a role that REQUIRES one, or their own vehicle, is a REJECT. \"Desirable\" is not a requirement - score it and flag it.",
    l.internationalMinFit != null &&
      `- A remote job based outside the candidate's home country is only listed at fit ${l.internationalMinFit.toFixed(1)} or above.`,
  ].filter(Boolean);
  return lines.length ? `## Hard limits set in the app (Settings > Profile)\n\n${lines.join("\n")}` : "";
}

type Db = Pick<PrismaClient, "appState">;

/** Anything malformed falls back to "no limit" for that field, never to a stricter one. */
export function parseLimits(v: unknown): HardLimits {
  const o = (v ?? {}) as Partial<Record<keyof HardLimits, unknown>>;
  const fit = typeof o.internationalMinFit === "number" && o.internationalMinFit >= 0 && o.internationalMinFit <= 10 ? o.internationalMinFit : null;
  return { noClearance: o.noClearance === true, noDrivingLicence: o.noDrivingLicence === true, internationalMinFit: fit };
}

export async function getLimits(db: Db): Promise<HardLimits> {
  const row = await db.appState.findUnique({ where: { key: LIMITS_KEY } }).catch(() => null);
  return parseLimits(row?.value);
}

export async function setLimits(db: Db, limits: HardLimits): Promise<HardLimits> {
  const value = parseLimits(limits);
  const json = value as unknown as Prisma.InputJsonObject;
  await db.appState.upsert({ where: { key: LIMITS_KEY }, create: { key: LIMITS_KEY, value: json }, update: { value: json } });
  return value;
}
