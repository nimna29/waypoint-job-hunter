import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { dedupeKey } from "@/lib/utils";
import { currencyFor, getHome, inferBucket } from "@/lib/home";
import { TRACK_META, TRACK_CATEGORIES, parseAnyTrack, trackForCategory } from "@/lib/track";
import { abroadBucketFor, countryName, isCountryCode } from "@/lib/countries";
import { randomUUID } from "crypto";


export const dynamic = "force-dynamic";

/**
 * A short, searchable job list - for the "link a job" picker on a contact.
 *
 * Deliberately a handful of columns and a hard cap: the picker needs enough to
 * recognise a row, and the board itself is where jobs are actually read.
 *
 * `?full=1` keeps the older behaviour this replaced - every job, every column,
 * best fit first. Nothing in the app calls it; it is the shape you get when you
 * curl this endpoint by hand, so it stays rather than silently changing under
 * anyone who does.
 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q")?.trim();

  if (searchParams.get("full")) {
    const all = await prisma.job.findMany({
      orderBy: [{ fitScore: { sort: "desc", nulls: "last" } }],
    });
    return NextResponse.json({ jobs: all, count: all.length });
  }

  const jobs = await prisma.job.findMany({
    where: q
      ? {
          status: { not: "ARCHIVED" },
          OR: [
            { title: { contains: q, mode: "insensitive" } },
            { company: { contains: q, mode: "insensitive" } },
          ],
        }
      : { status: { not: "ARCHIVED" } },
    // status and track: the chat's job picker shows both, so an applied job
    // or one from the Other side is recognisable before it is picked.
    select: { id: true, title: true, company: true, location: true, fitScore: true, status: true, track: true },
    orderBy: [{ pinned: "desc" }, { discoveredAt: "desc" }],
    take: 40,
  });

  return NextResponse.json({ jobs, count: jobs.length });
}

/** Manual job creation from the dashboard dialog. */
export async function POST(req: Request) {
  try {
    const body = await req.json();

    const title = String(body.title ?? "").trim();
    const company = String(body.company ?? "").trim();
    const location = String(body.location ?? "").trim();
    const applyUrl = String(body.applyUrl ?? "").trim();

    // Title is the only requirement. Everything else can be filled in later,
    // by hand or by Claude reading an uploaded job-description PDF.
    if (!title) {
      return NextResponse.json({ error: "A job title is required." }, { status: 400 });
    }
    if (applyUrl && !/^https?:\/\//i.test(applyUrl)) {
      return NextResponse.json(
        { error: "If you give a job link it must be a full http(s) URL." },
        { status: 400 },
      );
    }

    const home = await getHome(prisma);
    /* A Jobs Abroad job cannot be in the home country by definition, so if the
       dialog's country was left on its default the job is marked ZZ (unknown) until a
       session reads the advert and fills in the real country. */
    const asked = String(body.countryCode || home.country).trim().toUpperCase();
    const askedCountry = isCountryCode(asked) ? asked : "ZZ";
    const isAbroad = String(body.track ?? "").toUpperCase() === "ABROAD";
    const countryCode = isAbroad && askedCountry === home.country ? "ZZ" : askedCountry;
    const workMode = String(body.workMode || "UNKNOWN");

    // With no URL there is nothing stable to dedupe on, so mint a unique key.
    const key = applyUrl
      ? dedupeKey("manual", applyUrl)
      : dedupeKey("manual", `${title}|${company}|${randomUUID()}`);

    if (applyUrl) {
      const existing = await prisma.job.findUnique({ where: { dedupeKey: key } });
      if (existing) {
        return NextResponse.json(
          { error: `Already tracked as "${existing.title}" - opening it instead.`, job: existing },
          { status: 409 },
        );
      }
    }

    /* The dialog opens on the side the dashboard is on and sends it. A category
       from the other side wins over a missing track, and a category that does
       not belong to the chosen side falls back to that side's default rather
       than filing a warehouse job under Software Engineering. */
    const asTrack = body.track ? parseAnyTrack(String(body.track)) : trackForCategory(body.category);
    /* Other work cannot be done remotely, so an Other job in another country is
       a move abroad: it goes on Jobs Abroad, keeping its category (2026-11-29).
       On the Other board it would sit in a table that board never draws. */
    const track = asTrack === "OTHER" && countryCode !== home.country && countryCode !== "ZZ" ? "ABROAD" : asTrack;
    /* A job added by hand on the Jobs Abroad tab goes in its country's table
       (Settings > Countries), and a session adds the permit route when it
       scores it. The stored bucket follows the country (countries.ts). */
    const bucket = track === "ABROAD" ? abroadBucketFor(countryCode) : inferBucket({ countryCode, location }, home);
    const category = TRACK_CATEGORIES[track].includes(body.category)
      ? body.category
      : TRACK_META[track].defaultCategory;

    const parseDate = (v: unknown) => {
      const s = String(v ?? "").trim();
      if (!s) return null;
      const d = new Date(s);
      return Number.isNaN(d.getTime()) ? null : d;
    };

    const job = await prisma.job.create({
      data: {
        title,
        company,
        location,
        applyUrl: applyUrl || null,
        dedupeKey: key,
        source: "manual",
        countryCode,
        country: countryCode === "ZZ" ? "To confirm" : countryName(countryCode),
        region: bucket === "SCOTLAND" ? home.area : null,
        salaryCurrency: currencyFor(countryCode) ?? currencyFor(home.country) ?? "USD",
        workMode: workMode as never,
        bucket,
        employmentType: (body.employmentType || "UNKNOWN") as never,
        track,
        category,
        status: (body.status || "NEW") as never,
        salaryRaw: body.salaryRaw ? String(body.salaryRaw) : null,
        description: body.description ? String(body.description) : null,
        postedAt: parseDate(body.postedAt),
        closingAt: parseDate(body.closingAt),
        experienceLevel: (body.experienceLevel || "UNKNOWN") as never,
        // No link means there is nothing to fetch: the board should ask for a
        // PDF straight away rather than waiting for a check that cannot happen.
        linkCheck: applyUrl ? "NOT_CHECKED" : "NO_LINK",
        linkCheckNote: applyUrl
          ? null
          : "Added by hand with no link - upload the job description as a PDF so it can be scored.",
        activities: {
          create: {
            type: "CREATED",
            message:
              (applyUrl
                ? "Added manually from the dashboard"
                : "Added manually from the dashboard (title only, awaiting details)") +
              (track === "OTHER" ? " - Other jobs" : track === "ABROAD" ? " - Jobs Abroad" : ""),
          },
        },
      },
    });

    return NextResponse.json({ job }, { status: 201 });
  } catch (err) {
    console.error("POST /api/jobs", err);
    return NextResponse.json({ error: "Failed to create the job." }, { status: 500 });
  }
}
