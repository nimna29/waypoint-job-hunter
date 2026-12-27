/**
 * Links to job adverts, made comparable. One advert reaches the app under many
 * addresses: with and without www, with tracking parameters, and with a search
 * position that changes every day.
 */

const TRACKING = /^(utm_\w+|ref|refid|src|source|trk|trackingid|tracking_id|position|pagenum|from|campaign|_ga|gclid|fbclid)$/i;

/** The link without its tracking parameters. The harvest archive keys an advert with no id on this. */
export function normaliseUrl(u: string): string {
  try {
    const url = new URL(u.trim());
    url.hash = "";
    url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");
    for (const k of [...url.searchParams.keys()]) if (TRACKING.test(k)) url.searchParams.delete(k);
    url.searchParams.sort();
    let s = url.toString();
    if (s.endsWith("/") && url.pathname !== "/") s = s.slice(0, -1);
    return s;
  } catch {
    return u.trim();
  }
}

/** Boards whose links carry the advert's own number, so two links to one advert compare equal. */
const NUMBERED: [host: RegExp, id: RegExp, name: string][] = [
  [/(^|\.)adzuna\./, /\/(?:details|ad)\/(\d+)/, "adzuna"],
  [/(^|\.)reed\.co\.uk$/, /\/(\d{6,})\/?$/, "reed"],
  // CWJobs is Totaljobs' sister board and links to it.
  [/(^|\.)(totaljobs|cwjobs)\./, /job(\d{6,})/, "totaljobs"],
  [/(^|\.)linkedin\./, /(\d{8,})/, "linkedin"],
];

/** What an advert is, whichever link it came by: "adzuna:6019949879", or the cleaned link. */
export function advertId(link: string): string {
  try {
    const u = new URL(link);
    const host = u.hostname.toLowerCase();
    if (/(^|\.)indeed\./.test(host)) {
      const jk = u.searchParams.get("jk");
      if (jk) return `indeed:${jk}`;
    }
    for (const [h, id, name] of NUMBERED) {
      const n = h.test(host) && id.exec(u.pathname)?.[1];
      if (n) return `${name}:${n}`;
    }
  } catch {
    /* not a link - compared as text */
  }
  return normaliseUrl(link);
}

/** An address on this computer or its network. The app only ever reads public pages. */
export function privateHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return true;
  // "::" also covers an IPv4 address written as IPv6, ::ffff:127.0.0.1.
  if (h.startsWith("::") || /^f[cd][0-9a-f]{2}:/.test(h) || /^fe80:/.test(h)) return true;
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}
