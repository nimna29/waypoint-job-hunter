import type { Bucket } from "@prisma/client";

/*
 * Every country in the world, for Settings > Countries and the Add job dialog -
 * 2026-11-29. Their words: "through the setting we should be able to search add
 * the countries, we can have the country list in the world."
 *
 * ISO 3166-1 alpha-2 codes (plus XK, Kosovo, which job boards use), with short
 * English names. Generated once from Node's ICU data and written out here, so
 * the list is the same in every browser and on the server. Client-safe.
 */
export const WORLD_COUNTRIES: readonly (readonly [code: string, name: string])[] = [
  ["AF", "Afghanistan"],
  ["AX", "Åland Islands"],
  ["AL", "Albania"],
  ["DZ", "Algeria"],
  ["AS", "American Samoa"],
  ["AD", "Andorra"],
  ["AO", "Angola"],
  ["AI", "Anguilla"],
  ["AQ", "Antarctica"],
  ["AG", "Antigua and Barbuda"],
  ["AR", "Argentina"],
  ["AM", "Armenia"],
  ["AW", "Aruba"],
  ["AU", "Australia"],
  ["AT", "Austria"],
  ["AZ", "Azerbaijan"],
  ["BS", "Bahamas"],
  ["BH", "Bahrain"],
  ["BD", "Bangladesh"],
  ["BB", "Barbados"],
  ["BY", "Belarus"],
  ["BE", "Belgium"],
  ["BZ", "Belize"],
  ["BJ", "Benin"],
  ["BM", "Bermuda"],
  ["BT", "Bhutan"],
  ["BO", "Bolivia"],
  ["BA", "Bosnia and Herzegovina"],
  ["BW", "Botswana"],
  ["BV", "Bouvet Island"],
  ["BR", "Brazil"],
  ["IO", "British Indian Ocean Territory"],
  ["VG", "British Virgin Islands"],
  ["BN", "Brunei"],
  ["BG", "Bulgaria"],
  ["BF", "Burkina Faso"],
  ["BI", "Burundi"],
  ["KH", "Cambodia"],
  ["CM", "Cameroon"],
  ["CA", "Canada"],
  ["CV", "Cape Verde"],
  ["BQ", "Caribbean Netherlands"],
  ["KY", "Cayman Islands"],
  ["CF", "Central African Republic"],
  ["TD", "Chad"],
  ["CL", "Chile"],
  ["CN", "China"],
  ["CX", "Christmas Island"],
  ["CC", "Cocos (Keeling) Islands"],
  ["CO", "Colombia"],
  ["KM", "Comoros"],
  ["CK", "Cook Islands"],
  ["CR", "Costa Rica"],
  ["CI", "Cote d'Ivoire"],
  ["HR", "Croatia"],
  ["CU", "Cuba"],
  ["CW", "Curaçao"],
  ["CY", "Cyprus"],
  ["CZ", "Czechia"],
  ["DK", "Denmark"],
  ["DJ", "Djibouti"],
  ["DM", "Dominica"],
  ["DO", "Dominican Republic"],
  ["CD", "DR Congo"],
  ["EC", "Ecuador"],
  ["EG", "Egypt"],
  ["SV", "El Salvador"],
  ["GQ", "Equatorial Guinea"],
  ["ER", "Eritrea"],
  ["EE", "Estonia"],
  ["SZ", "Eswatini"],
  ["ET", "Ethiopia"],
  ["FK", "Falkland Islands"],
  ["FO", "Faroe Islands"],
  ["FJ", "Fiji"],
  ["FI", "Finland"],
  ["FR", "France"],
  ["GF", "French Guiana"],
  ["PF", "French Polynesia"],
  ["TF", "French Southern Territories"],
  ["GA", "Gabon"],
  ["GM", "Gambia"],
  ["GE", "Georgia"],
  ["DE", "Germany"],
  ["GH", "Ghana"],
  ["GI", "Gibraltar"],
  ["GR", "Greece"],
  ["GL", "Greenland"],
  ["GD", "Grenada"],
  ["GP", "Guadeloupe"],
  ["GU", "Guam"],
  ["GT", "Guatemala"],
  ["GG", "Guernsey"],
  ["GN", "Guinea"],
  ["GW", "Guinea-Bissau"],
  ["GY", "Guyana"],
  ["HT", "Haiti"],
  ["HM", "Heard and McDonald Islands"],
  ["HN", "Honduras"],
  ["HK", "Hong Kong"],
  ["HU", "Hungary"],
  ["IS", "Iceland"],
  ["IN", "India"],
  ["ID", "Indonesia"],
  ["IR", "Iran"],
  ["IQ", "Iraq"],
  ["IE", "Ireland"],
  ["IM", "Isle of Man"],
  ["IL", "Israel"],
  ["IT", "Italy"],
  ["JM", "Jamaica"],
  ["JP", "Japan"],
  ["JE", "Jersey"],
  ["JO", "Jordan"],
  ["KZ", "Kazakhstan"],
  ["KE", "Kenya"],
  ["KI", "Kiribati"],
  ["XK", "Kosovo"],
  ["KW", "Kuwait"],
  ["KG", "Kyrgyzstan"],
  ["LA", "Laos"],
  ["LV", "Latvia"],
  ["LB", "Lebanon"],
  ["LS", "Lesotho"],
  ["LR", "Liberia"],
  ["LY", "Libya"],
  ["LI", "Liechtenstein"],
  ["LT", "Lithuania"],
  ["LU", "Luxembourg"],
  ["MO", "Macao"],
  ["MG", "Madagascar"],
  ["MW", "Malawi"],
  ["MY", "Malaysia"],
  ["MV", "Maldives"],
  ["ML", "Mali"],
  ["MT", "Malta"],
  ["MH", "Marshall Islands"],
  ["MQ", "Martinique"],
  ["MR", "Mauritania"],
  ["MU", "Mauritius"],
  ["YT", "Mayotte"],
  ["MX", "Mexico"],
  ["FM", "Micronesia"],
  ["MD", "Moldova"],
  ["MC", "Monaco"],
  ["MN", "Mongolia"],
  ["ME", "Montenegro"],
  ["MS", "Montserrat"],
  ["MA", "Morocco"],
  ["MZ", "Mozambique"],
  ["MM", "Myanmar"],
  ["NA", "Namibia"],
  ["NR", "Nauru"],
  ["NP", "Nepal"],
  ["NL", "Netherlands"],
  ["NC", "New Caledonia"],
  ["NZ", "New Zealand"],
  ["NI", "Nicaragua"],
  ["NE", "Niger"],
  ["NG", "Nigeria"],
  ["NU", "Niue"],
  ["NF", "Norfolk Island"],
  ["KP", "North Korea"],
  ["MK", "North Macedonia"],
  ["MP", "Northern Mariana Islands"],
  ["NO", "Norway"],
  ["OM", "Oman"],
  ["PK", "Pakistan"],
  ["PW", "Palau"],
  ["PS", "Palestine"],
  ["PA", "Panama"],
  ["PG", "Papua New Guinea"],
  ["PY", "Paraguay"],
  ["PE", "Peru"],
  ["PH", "Philippines"],
  ["PN", "Pitcairn Islands"],
  ["PL", "Poland"],
  ["PT", "Portugal"],
  ["PR", "Puerto Rico"],
  ["QA", "Qatar"],
  ["CG", "Republic of the Congo"],
  ["RE", "Réunion"],
  ["RO", "Romania"],
  ["RU", "Russia"],
  ["RW", "Rwanda"],
  ["WS", "Samoa"],
  ["SM", "San Marino"],
  ["ST", "São Tomé and Príncipe"],
  ["SA", "Saudi Arabia"],
  ["SN", "Senegal"],
  ["RS", "Serbia"],
  ["SC", "Seychelles"],
  ["SL", "Sierra Leone"],
  ["SG", "Singapore"],
  ["SX", "Sint Maarten"],
  ["SK", "Slovakia"],
  ["SI", "Slovenia"],
  ["SB", "Solomon Islands"],
  ["SO", "Somalia"],
  ["ZA", "South Africa"],
  ["GS", "South Georgia and South Sandwich Islands"],
  ["KR", "South Korea"],
  ["SS", "South Sudan"],
  ["ES", "Spain"],
  ["LK", "Sri Lanka"],
  ["BL", "St Barthélemy"],
  ["SH", "St Helena"],
  ["KN", "St Kitts and Nevis"],
  ["LC", "St Lucia"],
  ["MF", "St Martin"],
  ["PM", "St Pierre and Miquelon"],
  ["VC", "St Vincent and the Grenadines"],
  ["SD", "Sudan"],
  ["SR", "Suriname"],
  ["SJ", "Svalbard and Jan Mayen"],
  ["SE", "Sweden"],
  ["CH", "Switzerland"],
  ["SY", "Syria"],
  ["TW", "Taiwan"],
  ["TJ", "Tajikistan"],
  ["TZ", "Tanzania"],
  ["TH", "Thailand"],
  ["TL", "Timor-Leste"],
  ["TG", "Togo"],
  ["TK", "Tokelau"],
  ["TO", "Tonga"],
  ["TT", "Trinidad and Tobago"],
  ["TN", "Tunisia"],
  ["TR", "Türkiye"],
  ["TM", "Turkmenistan"],
  ["TC", "Turks and Caicos Islands"],
  ["TV", "Tuvalu"],
  ["UG", "Uganda"],
  ["UA", "Ukraine"],
  ["AE", "United Arab Emirates"],
  ["GB", "United Kingdom"],
  ["US", "United States"],
  ["UY", "Uruguay"],
  ["UM", "US Outlying Islands"],
  ["VI", "US Virgin Islands"],
  ["UZ", "Uzbekistan"],
  ["VU", "Vanuatu"],
  ["VA", "Vatican City"],
  ["VE", "Venezuela"],
  ["VN", "Vietnam"],
  ["WF", "Wallis and Futuna"],
  ["EH", "Western Sahara"],
  ["YE", "Yemen"],
  ["ZM", "Zambia"],
  ["ZW", "Zimbabwe"],
];

const NAMES = new Map(WORLD_COUNTRIES.map(([c, n]) => [c, n]));

/** Is this a country code on the list? ZZ (not known yet) is not. */
export function isCountryCode(code: string | null | undefined): code is string {
  return !!code && NAMES.has(code.toUpperCase());
}

/** The country's name, or a plain stand-in for a code that is not on the list. */
export function countryName(code: string | null | undefined): string {
  if (!code) return "Country not known yet";
  const c = code.toUpperCase();
  return NAMES.get(c) ?? (c === "ZZ" ? "Country not known yet" : c);
}

/** Other names people type for a country, so the search finds it. */
const ALIASES: Record<string, string[]> = {
  GB: ["uk", "britain", "great britain", "england", "scotland", "wales", "northern ireland"],
  US: ["usa", "america", "united states of america"],
  AE: ["uae", "emirates", "dubai", "abu dhabi"],
  NL: ["holland"],
  KR: ["korea"],
  CZ: ["czech republic"],
  TR: ["turkey"],
  SZ: ["swaziland"],
  MK: ["macedonia"],
  CI: ["ivory coast"],
  CV: ["cabo verde"],
  TL: ["east timor"],
  VA: ["holy see"],
  MM: ["burma"],
  CD: ["democratic republic of the congo", "drc"],
  RU: ["russian federation"],
  VN: ["viet nam"],
  LA: ["lao"],
  SA: ["ksa"],
};

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/**
 * Countries matching what was typed: a two-letter code exactly, then names
 * that start with it, then names that contain it. Accents are ignored, so
 * "curacao" finds Curaçao.
 */
export function searchCountries(query: string, limit = 8): { code: string; name: string }[] {
  const q = fold(query);
  if (!q) return [];
  const scored: { code: string; name: string; rank: number }[] = [];
  for (const [code, name] of WORLD_COUNTRIES) {
    const n = fold(name);
    const aliases = ALIASES[code] ?? [];
    let rank = -1;
    if (q.length === 2 && code.toLowerCase() === q) rank = 0;
    else if (n.startsWith(q) || aliases.some((a) => a.startsWith(q))) rank = 1;
    else if (n.includes(q) || aliases.some((a) => a.includes(q))) rank = 2;
    if (rank >= 0) scored.push({ code, name, rank });
  }
  scored.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, "en"));
  return scored.slice(0, limit).map(({ code, name }) => ({ code, name }));
}

/** The EU and the EEA plus Switzerland - the "Europe" table's countries before
 *  Jobs Abroad had a table per country. Ireland had its own. */
const EUROPE = new Set(
  "AT BE BG HR CY CZ DK EE FI FR DE GR HU IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO CH".split(" "),
);

/**
 * The stored Jobs Abroad bucket for a country. The board now draws one table
 * per country from countryCode (Settings > Countries), so this only keeps the
 * column consistent for the importer's rule and for older tools that read it.
 */
export function abroadBucketFor(code: string | null | undefined): Bucket {
  const c = (code ?? "").toUpperCase();
  return c === "IE" ? "ABROAD_IRELAND" : EUROPE.has(c) ? "ABROAD_EUROPE" : "ABROAD_WORLD";
}

const NORTH_AMERICA = new Set(["US", "CA"]);
const LATAM = new Set("MX BR AR CL CO PE UY PY BO EC VE CR PA GT HN SV NI DO CU PR".split(" "));
const APAC = new Set("AU NZ SG MY TH PH ID VN JP KR CN HK TW IN LK BD PK NP KH LA MM MN BN PG FJ".split(" "));
const AFRICA_MIDDLE_EAST = new Set("ZA NG KE GH EG MA TN DZ ET UG TZ RW SN CI CM ZW ZM BW NA MU AE SA QA KW BH OM IL JO LB TR IQ".split(" "));
const NOT_IN_EU = new Set(["IS", "LI", "NO", "CH"]);

/**
 * The words a remote advert uses for a place that includes this country - its own
 * names and the regions it belongs to, lower case. For "who may apply" filters.
 */
export function regionWords(code: string): string[] {
  const c = code.toUpperCase();
  const own = [countryName(c).toLowerCase(), ...(ALIASES[c] ?? [])];
  if (c === "US") own.push("us", "u.s.");
  if (c === "GB" || EUROPE.has(c)) own.push("europe", "emea");
  // An advert open to "the EU" is often loose enough to include the UK, so it is kept for a person to read.
  if (c === "GB" || (EUROPE.has(c) && !NOT_IN_EU.has(c))) own.push("eu");
  if (NORTH_AMERICA.has(c)) own.push("north america", "americas");
  if (LATAM.has(c)) own.push("latam", "latin america", "south america", "americas");
  if (APAC.has(c)) own.push("apac", "asia", "asia pacific");
  if (AFRICA_MIDDLE_EAST.has(c)) own.push("emea", "africa", "middle east");
  return [...new Set(own)];
}
