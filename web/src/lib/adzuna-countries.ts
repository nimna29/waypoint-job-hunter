/**
 * The countries Adzuna's free jobs API answers for - each one called on
 * 2026-12-25 and returned live IT jobs. IE, PH and SE returned 404. Adzuna is the
 * only free source here that covers more than one country, so this list decides
 * whether the app can search somewhere by itself.
 */
export const ADZUNA_COUNTRIES = new Set("GB US AT AU BE BR CA CH DE ES FR IN IT MX NL NZ PL SG ZA".split(" "));
export const adzunaCovers = (code: string) => ADZUNA_COUNTRIES.has(code.toUpperCase());
