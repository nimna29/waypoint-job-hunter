"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, Loader2, Plus, Save, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui";
import { INPUT, Note } from "@/components/settings/search-fields";
import {
  KEY_FIELDS, LIMIT_PER, MAX_SOURCE_KEYS, keyInUse, keyLabel,
  type KeyCheck, type KeySource, type SourceKeyInfo, type SourceKeyName, type SourceKeyStatus,
} from "@/lib/source-key-info";
import { cn, formatDate } from "@/lib/utils";

type Board = { id: KeySource; name: string; blurb: string; signUp: string; labels: string[]; /** What its terms say about having several accounts. */ rule?: string; gbOnly?: boolean; agentOnly?: boolean };

const BOARDS: Board[] = [
  {
    id: "adzuna",
    name: "Adzuna",
    blurb: "For the daily search. Free, 19 countries. Register, and it shows an Application ID and a key.",
    signUp: "https://developer.adzuna.com/signup",
    labels: ["Application ID", "Application key"],
    rule: "Adzuna allows one account per person and treats more as misuse.",
  },
  {
    id: "reed",
    name: "Reed",
    blurb: "For the daily search. Free, UK jobs only. Ask for a jobseeker API key and it is emailed to you.",
    signUp: "https://www.reed.co.uk/developers/jobseeker",
    labels: ["API key"],
    gbOnly: true,
  },
  {
    id: "brave",
    name: "Brave Search",
    blurb:
      "Optional, and only for a connected agent: it lets the agent search the web for adverts the daily search does not cover. Brave asks for a card, and gives $5 of free credit a month, enough for 1,000 searches. The app stops at 900.",
    signUp: "https://api-dashboard.search.brave.com/register",
    labels: ["API key"],
    rule: "Brave forbids using several accounts to get past its limits.",
    agentOnly: true,
  },
];

/**
 * The job source keys (lib/source-keys.ts): up to ten for each source, the first being
 * the default. A key is only ever sent, never shown again - only its last characters.
 * `agentKeys` adds the ones only an agent uses; the first-launch screen leaves them out.
 */
export function SourceKeysForm({
  initial, country, agentKeys = false, onSaved,
}: {
  initial: SourceKeyStatus; country: string; agentKeys?: boolean; onSaved?: (s: SourceKeyStatus) => void;
}) {
  const router = useRouter();
  const [status, setStatus] = useState(initial);
  const boards = BOARDS.filter((b) => (agentKeys || !b.agentOnly) && (!b.gbOnly || country === "GB" || status[b.id].length > 0));
  return (
    <div className="space-y-4">
      {boards.map((b) => (
        <BoardKeys
          key={b.id}
          board={b}
          keys={status[b.id]}
          onStatus={(s) => {
            setStatus(s);
            onSaved?.(s);
            // The source cards under the form on Settings > Sources say which keys are saved.
            if (agentKeys) router.refresh();
          }}
        />
      ))}
      <p className="text-2xs text-fg-subtle">Keys are kept encrypted on this computer, and never shown again.</p>
    </div>
  );
}

function BoardKeys({ board, keys, onStatus }: { board: Board; keys: SourceKeyInfo[]; onStatus: (s: SourceKeyStatus) => void }) {
  const [adding, setAdding] = useState(false);
  const [values, setValues] = useState<Partial<Record<SourceKeyName, string>>>({});
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [check, setCheck] = useState<KeyCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The key waiting for a yes to the warning. */
  const [asking, setAsking] = useState<SourceKeyInfo | null>(null);
  const fields = KEY_FIELDS[board.id];
  const filled = fields.every((f) => values[f]?.trim());
  const full = keys.filter((k) => k.state !== "env").length >= MAX_SOURCE_KEYS;
  const open = (adding || !keys.length) && !full;
  const using = keyInUse(keys);
  const per = LIMIT_PER[board.id];

  async function send(what: string, method: "POST" | "PATCH", body: object) {
    setBusy(what);
    setError(null);
    setCheck(null);
    setAsking(null);
    try {
      const r = await fetch("/api/settings/source-keys", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: board.id, ...body }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "Could not save.");
      setCheck(j.check);
      if (method === "POST") {
        setValues({});
        setName("");
        setAdding(false);
      }
      onStatus(j.status);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const act = (k: SourceKeyInfo, action: "default" | "test" | "remove", label: string, look = "hover:text-fg") => (
    <button
      type="button"
      disabled={!!busy}
      onClick={() => {
        // Moving off a refused key is what the others are for. Anything else may be a way past a limit.
        if (action === "default" && board.rule && !keys[0].refusedAt) setAsking(k);
        else void send(k.id + action, "PATCH", { id: k.id, action });
      }}
      aria-label={`${label}: ${keyLabel(k)}`}
      className={cn("text-2xs text-fg-subtle disabled:opacity-50", look)}
    >
      {busy === k.id + action ? <Loader2 size={12} className="animate-spin" aria-hidden /> : label}
    </button>
  );

  return (
    <fieldset className="min-w-0 rounded-control border border-line px-3 py-3" data-keys={board.id}>
      <legend className="px-1 text-sm font-medium text-fg">{board.name}</legend>
      <p className="text-2xs leading-relaxed text-fg-subtle">
        {board.blurb}{" "}
        <a href={board.signUp} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent-soft hover:underline">
          Get a key <ExternalLink size={10} aria-hidden />
        </a>
      </p>

      {keys.length > 0 && (
        <ul className="mt-2 divide-y divide-line">
          {keys.map((k, i) => (
            <li key={k.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className="min-w-0 truncate text-sm text-fg">{keyLabel(k)}</span>
              {k.name && k.end && <span className="text-2xs tabular-nums text-fg-faint">ends {k.end}</span>}
              {i === 0 && keys.length > 1 && <span className="rounded-full bg-white/5 px-2 py-0.5 text-2xs text-fg-muted">Default</span>}
              {k.state === "unreadable" ? (
                <span className="text-2xs text-amber-300">Saved on another computer - add it again</span>
              ) : k.refusedAt ? (
                <span className="text-2xs text-amber-300">Refused {formatDate(k.refusedAt)}</span>
              ) : k.limited ? (
                <span className="text-2xs text-amber-300">Limit reached {per === "day" ? "today" : "this month"}</span>
              ) : (
                k === using && <span className="text-2xs text-emerald-300">In use</span>
              )}
              <span className="ml-auto flex shrink-0 items-center gap-3">
                {k.state !== "unreadable" && (
                  <span className="text-2xs tabular-nums text-fg-faint">
                    {k.used} of {k.cap} {per === "day" ? "today" : "this month"}
                  </span>
                )}
                {i > 0 && k.state !== "unreadable" && act(k, "default", "Make default")}
                {k.state !== "unreadable" && act(k, "test", "Test")}
                {k.state !== "env" && act(k, "remove", "Remove", "hover:text-red-300")}
              </span>
            </li>
          ))}
        </ul>
      )}

      {asking && (
        <div role="alertdialog" aria-label="Before you switch" className="mt-1 rounded-control border border-amber-400/30 bg-amber-400/5 px-3 py-2.5">
          <p className="flex gap-2 text-xs leading-relaxed text-amber-200">
            <TriangleAlert size={14} className="mt-0.5 shrink-0" aria-hidden />
            <span>
              {board.rule} If {keyLabel(asking)} is from another account and you switch to get more searches, {board.name} could
              close your accounts. That is at your own risk.
            </span>
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={!!busy} onClick={() => void send(asking.id + "default", "PATCH", { id: asking.id, action: "default" })}>
              Switch at my own risk
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {open && (
        <form
          className="mt-2 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (filled) void send("add", "POST", { name: name.trim() || undefined, values });
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {fields.map((f, i) => (
              <label key={f} className="block">
                <span className="mb-1 block text-xs text-fg-muted">{board.labels[i]}</span>
                <input
                  type="password"
                  value={values[f] ?? ""}
                  onChange={(e) => setValues((v) => ({ ...v, [f]: e.target.value }))}
                  autoComplete="off"
                  className={INPUT}
                />
              </label>
            ))}
            {keys.length > 0 && (
              <label className="block">
                <span className="mb-1 block text-xs text-fg-muted">Name (optional)</span>
                <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="off" placeholder="To tell it from the others" className={INPUT} />
              </label>
            )}
          </div>
          <div className="flex items-center gap-3">
            <Button type="submit" size="sm" variant="primary" disabled={!!busy || !filled}>
              {busy === "add" ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Save size={14} aria-hidden />} Save and test
            </Button>
            {keys.length > 0 && (
              <Button type="button" size="sm" variant="ghost" disabled={!!busy} onClick={() => setAdding(false)}>
                Cancel
              </Button>
            )}
          </div>
        </form>
      )}

      {keys.length > 0 && !open && (
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <Button type="button" size="sm" variant="ghost" disabled={!!busy || full} onClick={() => setAdding(true)}>
            <Plus size={14} aria-hidden /> Add another key
          </Button>
          <span className="text-2xs text-fg-subtle">{full ? `${MAX_SOURCE_KEYS} is the most.` : "If a key stops working, the next one takes over."}</span>
        </div>
      )}
      {(keys.length > 1 || (open && keys.length > 0)) && (
        <p className="mt-2 text-2xs leading-relaxed text-fg-subtle">
          If {board.name} refuses a key, the app moves to the next one by itself. When a key reaches its limit the app stops, and
          you decide whether to make another the default.{board.rule && ` ${board.rule}`}
        </p>
      )}

      {(error || check) && (
        <div className="mt-2" role="status">
          <Note ok={!error && check?.result === "ok"}>{error ?? check?.text}</Note>
        </div>
      )}
    </fieldset>
  );
}
