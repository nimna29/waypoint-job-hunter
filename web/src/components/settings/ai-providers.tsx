"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check, CircleAlert, CircleCheck, Cloud, ExternalLink, HardDrive, Loader2, Pencil, Plus, Star, SquareTerminal, Trash2, Zap,
} from "lucide-react";
import { Button, Card, Chip } from "@/components/ui";
import { PROVIDER_PRESETS, presetOf, type PublicProvider } from "@/lib/llm/catalog";
import { cn, formatDateTime } from "@/lib/utils";

const JSON_HEADERS = { "Content-Type": "application/json" };

/** The tile colour and icon: an agent CLI, a model on this PC, or a cloud API. */
function KindIcon({ agent, local, size }: { agent?: boolean; local: boolean; size: number }) {
  if (agent) return <SquareTerminal size={size} aria-hidden />;
  return local ? <HardDrive size={size} aria-hidden /> : <Cloud size={size} aria-hidden />;
}
const kindTone = (agent: boolean | undefined, local: boolean) =>
  agent ? "bg-violet-500/10 text-violet-300" : local ? "bg-emerald-500/10 text-emerald-300" : "bg-sky-500/10 text-sky-300";

type TestResult = { ok: boolean; note: string; models: { id: string; label?: string }[]; ms?: number };

/**
 * The connections list, and the form that adds or edits one.
 *
 * A key never comes back from the server - only whether one is set and its
 * last four characters - so editing a connection leaves the key field empty,
 * and empty means "keep the one stored".
 */
export function AiProviders({ initial }: { initial: PublicProvider[] }) {
  const router = useRouter();
  const [providers, setProviders] = useState(initial);
  const [editing, setEditing] = useState<{ preset: string; provider?: PublicProvider } | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [tests, setTests] = useState<Record<string, TestResult>>({});
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  async function refresh() {
    const r = await fetch("/api/llm/providers");
    const j = await r.json();
    setProviders(j.providers ?? []);
    router.refresh();
  }

  async function test(p: PublicProvider) {
    setTesting(p.id);
    try {
      const r = await fetch("/api/llm/test", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ providerId: p.id }) });
      const j = await r.json();
      setTests((t) => ({ ...t, [p.id]: { models: [], ...j } }));
      await refresh();
    } finally {
      setTesting(null);
    }
  }

  async function patch(id: string, body: Record<string, unknown>) {
    await fetch(`/api/llm/providers/${id}`, { method: "PATCH", headers: JSON_HEADERS, body: JSON.stringify(body) });
    await refresh();
  }

  async function remove(id: string) {
    await fetch(`/api/llm/providers/${id}`, { method: "DELETE" });
    setConfirmDelete(null);
    await refresh();
  }

  return (
    <div className="space-y-5">
      {/* ---- what is connected ---- */}
      <section className="space-y-2.5">
        <h2 className="px-1 text-2xs font-semibold uppercase tracking-[0.06em] text-fg-subtle">Connections</h2>
        {providers.length === 0 && (
          <Card className="border-dashed p-5 text-center">
            <p className="text-sm text-fg-muted">Nothing connected yet.</p>
            <p className="mt-1 text-xs text-fg-faint">
              Pick one below. Ollama or LM Studio is free and private; a cloud key gives the strongest models.
            </p>
          </Card>
        )}
        {providers.map((p) => {
          const preset = presetOf(p.preset);
          const t = tests[p.id];
          const ok = t ? t.ok : p.lastTestOk;
          const note = t ? t.note : p.lastTestNote;
          return (
            <Card key={p.id} className={cn("p-4", !p.enabled && "opacity-60")}>
              <div className="flex flex-wrap items-start gap-3">
                <span
                  className={cn(
                    "grid h-9 w-9 shrink-0 place-items-center rounded-control",
                    kindTone(preset.agent, p.local),
                  )}
                >
                  <KindIcon agent={preset.agent} local={p.local} size={16} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[15px] font-semibold tracking-tight text-fg">{p.name}</h3>
                    {p.isDefault && (
                      <Chip className="bg-accent/12 text-accent-soft ring-accent/40">
                        <Star size={10} className="fill-current" aria-hidden /> Default
                      </Chip>
                    )}
                    {!p.enabled && <Chip className="bg-white/5 text-fg-faint ring-line">Off</Chip>}
                    <span className="text-2xs text-fg-faint">{preset.label}</span>
                  </div>
                  <dl className="mt-1.5 grid gap-x-4 gap-y-0.5 text-xs sm:grid-cols-2">
                    <div className="flex gap-1.5">
                      <dt className="text-fg-faint">Model</dt>
                      <dd className="truncate text-fg-muted">
                        {p.model || (preset.agent ? "its own default" : <span className="text-amber-300">not chosen</span>)}
                      </dd>
                    </div>
                    <div className="flex gap-1.5">
                      <dt className="text-fg-faint">Window</dt>
                      <dd className="text-fg-muted">{p.contextWindow.toLocaleString("en-GB")} tokens</dd>
                    </div>
                    <div className="flex min-w-0 gap-1.5">
                      <dt className="text-fg-faint">Address</dt>
                      <dd className="truncate text-fg-muted" title={p.baseUrl}>{preset.agent ? "the claude program on this PC" : p.baseUrl}</dd>
                    </div>
                    <div className="flex gap-1.5">
                      <dt className="text-fg-faint">Key</dt>
                      <dd className="text-fg-muted">
                        {p.keyUnreadable ? (
                          <span className="text-amber-300">stored, but cannot be read - type it in again</span>
                        ) : p.hasKey ? (
                          <>
                            {p.apiKeyEnv ? `from ${p.apiKeyEnv}` : "stored, encrypted"} {p.keyHint}
                          </>
                        ) : p.apiKeyEnv ? (
                          <span className="text-amber-300">{p.apiKeyEnv} is not set</span>
                        ) : preset.agent ? (
                          "its own sign-in"
                        ) : preset.needsKey ? (
                          <span className="text-amber-300">missing</span>
                        ) : (
                          "not needed"
                        )}
                      </dd>
                    </div>
                  </dl>
                  {note && (
                    <p className={cn("mt-2 flex items-start gap-1.5 text-xs leading-snug", ok ? "text-emerald-300" : "text-amber-300")}>
                      {ok ? <CircleCheck size={13} className="mt-0.5 shrink-0" /> : <CircleAlert size={13} className="mt-0.5 shrink-0" />}
                      <span>
                        {note}
                        {p.lastTestAt && !t && <span className="ml-1 text-fg-faint">({formatDateTime(p.lastTestAt)})</span>}
                      </span>
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button size="sm" onClick={() => test(p)} disabled={testing === p.id}>
                    {testing === p.id ? <Loader2 size={12} className="animate-spin" /> : <Zap size={12} />} Test
                  </Button>
                  <Button size="sm" onClick={() => setEditing({ preset: p.preset, provider: p })}>
                    <Pencil size={12} /> Edit
                  </Button>
                  {!p.isDefault && p.enabled && (
                    <Button size="sm" variant="ghost" onClick={() => patch(p.id, { isDefault: true })}>
                      <Star size={12} /> Make default
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => patch(p.id, { enabled: !p.enabled })}>
                    {p.enabled ? "Switch off" : "Switch on"}
                  </Button>
                  {confirmDelete === p.id ? (
                    <>
                      <Button size="sm" variant="danger" onClick={() => remove(p.id)}>
                        Remove
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(null)}>
                        Cancel
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" variant="dangerGhost" onClick={() => setConfirmDelete(p.id)} aria-label={`Remove ${p.name}`}>
                      <Trash2 size={12} />
                    </Button>
                  )}
                </div>
              </div>
              {editing?.provider?.id === p.id && (
                <ProviderForm
                  key={p.id}
                  presetId={p.preset}
                  provider={p}
                  onCancel={() => setEditing(null)}
                  onSaved={async () => {
                    setEditing(null);
                    await refresh();
                  }}
                />
              )}
            </Card>
          );
        })}
      </section>

      {/* ---- add one ---- */}
      <section className="space-y-2.5">
        <h2 className="px-1 text-2xs font-semibold uppercase tracking-[0.06em] text-fg-subtle">Add a connection</h2>
        <div className="grid gap-2 sm:grid-cols-3">
          {PROVIDER_PRESETS.map((preset) => {
            const active = editing && !editing.provider && editing.preset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => setEditing(active ? null : { preset: preset.id })}
                aria-pressed={Boolean(active)}
                className={cn(
                  "flex items-start gap-2.5 rounded-panel border p-3 text-left transition",
                  active ? "border-accent/60 bg-accent/[0.06]" : "border-line bg-surface hover:border-line-2 hover:bg-surface-2",
                )}
              >
                <span className={cn("mt-0.5", preset.agent ? "text-violet-300" : preset.local ? "text-emerald-300" : "text-sky-300")}>
                  <KindIcon agent={preset.agent} local={preset.local} size={14} />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1 text-sm font-medium text-fg">
                    {preset.label} <Plus size={12} className="text-fg-faint" aria-hidden />
                  </span>
                  <span className="mt-0.5 block text-2xs leading-snug text-fg-faint">{preset.blurb}</span>
                </span>
              </button>
            );
          })}
        </div>
        {editing && !editing.provider && (
          <Card className="p-4">
            <ProviderForm
              key={editing.preset}
              presetId={editing.preset}
              onCancel={() => setEditing(null)}
              onSaved={async () => {
                setEditing(null);
                await refresh();
              }}
            />
          </Card>
        )}
      </section>
    </div>
  );
}

/* --------------------------------------------------------------- the form */

function Field({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-2xs font-medium uppercase tracking-[0.06em] text-fg-subtle">{label}</span>
      <div className="mt-1">{children}</div>
      {hint && <span className="mt-1 block text-2xs leading-snug text-fg-faint">{hint}</span>}
    </label>
  );
}

const inputClass =
  "h-8 w-full rounded-control border border-line bg-surface-2 px-2.5 text-sm text-fg placeholder:text-fg-faint focus:border-line-2";

function ProviderForm({
  presetId,
  provider,
  onCancel,
  onSaved,
}: {
  presetId: string;
  provider?: PublicProvider;
  onCancel: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const preset = presetOf(presetId);
  const [name, setName] = useState(provider?.name ?? preset.label.replace(/ \(.*\)$/, ""));
  const [baseUrl, setBaseUrl] = useState(provider?.baseUrl ?? preset.baseUrl);
  const [apiKey, setApiKey] = useState("");
  const [apiKeyEnv, setApiKeyEnv] = useState(provider?.apiKeyEnv ?? "");
  const [model, setModel] = useState(provider?.model ?? preset.model);
  const [contextWindow, setContextWindow] = useState(String(provider?.contextWindow ?? preset.contextWindow));
  const [maxTokens, setMaxTokens] = useState(provider?.maxTokens != null ? String(provider.maxTokens) : "");
  const [temperature, setTemperature] = useState(provider?.temperature != null ? String(provider.temperature) : "");
  const [result, setResult] = useState<TestResult | null>(null);
  const [busy, setBusy] = useState<"test" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function test() {
    setBusy("test");
    setError(null);
    try {
      const r = await fetch("/api/llm/test", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({
          providerId: provider?.id,
          preset: preset.id,
          baseUrl: baseUrl || undefined,
          apiKey: apiKey || undefined,
          // Blank matters for an agent: it means "its own sign-in", whatever is saved.
          apiKeyEnv: preset.agent ? apiKeyEnv : apiKeyEnv || undefined,
        }),
      });
      const j: TestResult = { models: [], ...(await r.json()) };
      setResult(j);
      if (j.ok && !model && j.models[0]) setModel(j.models[0].id);
    } catch {
      setError("Could not reach the app server.");
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    setBusy("save");
    setError(null);
    const num = (s: string) => (s.trim() === "" ? null : Number(s));
    try {
      const r = await fetch(provider ? `/api/llm/providers/${provider.id}` : "/api/llm/providers", {
        method: provider ? "PATCH" : "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({
          preset: preset.id,
          name: name.trim(),
          ...(preset.agent
            ? { apiKeyEnv }
            : { baseUrl: baseUrl.trim(), ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}), apiKeyEnv: apiKeyEnv.trim() }),
          model: model.trim(),
          contextWindow: Number(contextWindow) || preset.contextWindow,
          maxTokens: num(maxTokens),
          temperature: num(temperature),
        }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Could not save.");
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className={cn("space-y-4", provider && "mt-4 border-t border-line pt-4")}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="text-sm font-semibold text-fg">{provider ? `Edit ${provider.name}` : `Add ${preset.label}`}</h3>
        {preset.setupUrl && (
          <a
            href={preset.setupUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-2xs text-accent-soft hover:underline"
          >
            {preset.needsKey ? "Get a key" : "Download"} <ExternalLink size={10} aria-hidden />
          </a>
        )}
      </div>

      {preset.id === "ollama" && (
        <p className="rounded-control bg-white/[0.03] px-3 py-2 text-xs leading-relaxed text-fg-subtle">
          Install Ollama, then pull a model in a terminal - <code className="text-fg-muted">ollama pull qwen3:8b</code> is a good
          start on 16 GB of RAM - and press Test. The context window below is sent as <code>num_ctx</code>: a bigger one
          holds more of the CV and the advert but needs more memory, so lower it if replies fail or crawl.
        </p>
      )}
      {preset.agent && (
        <div className="space-y-1.5 rounded-control bg-white/[0.03] px-3 py-2 text-xs leading-relaxed text-fg-subtle">
          <p>
            Install Claude Code and sign in once by running <code className="text-fg-muted">claude</code> in a terminal - a Claude
            subscription works, or its own API key. Then press Test. The app starts it for each message in a chat, finds it on
            your PATH, and never sees its login.
          </p>
          <p>
            It gets no shell and no file access - only Waypoint&apos;s own tools, and only as far as{" "}
            <a href="/settings/agents" className="text-accent-soft hover:underline">Settings - Agents</a> allows: Off means it can
            only talk, Read only lets it look at your board, Read and write lets it import, score and write notes for you.
          </p>
          <label className="flex cursor-pointer items-start gap-2.5 pt-1.5">
            <input
              type="checkbox"
              checked={Boolean(apiKeyEnv)}
              onChange={(e) => setApiKeyEnv(e.target.checked ? "ANTHROPIC_API_KEY" : "")}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
            />
            <span>
              <span className="block text-fg-muted">Use the ANTHROPIC_API_KEY set on this computer</span>
              Off, Claude Code uses its own sign-in. On, messages are billed to that key instead.
            </span>
          </label>
        </div>
      )}
      {preset.id === "lmstudio" && (
        <p className="rounded-control bg-white/[0.03] px-3 py-2 text-xs leading-relaxed text-fg-subtle">
          In LM Studio, load a model with a context length at least as large as the window below, then turn the server on
          from the Developer tab (it listens on port 1234). Then press Test.
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name">
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        {!preset.agent && (
          <Field label="Address" hint={preset.local ? "Use 127.0.0.1, not localhost - Node tries IPv6 first and the local servers listen on IPv4." : undefined}>
            <input className={inputClass} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} spellCheck={false} />
          </Field>
        )}
        {!preset.agent && (preset.needsKey || preset.id === "custom" || provider?.hasKey) && (
          <>
            <Field
              label="API key"
              hint={provider?.hasKey && !provider.apiKeyEnv ? `Stored (${provider.keyHint}). Leave blank to keep it.` : "Encrypted before it is stored."}
            >
              <input
                className={inputClass}
                type="password"
                autoComplete="off"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={provider?.hasKey ? "unchanged" : preset.needsKey ? "paste the key" : "only if the server needs one"}
              />
            </Field>
            <Field label="Or read it from web/.env" hint={preset.keyEnv ? `e.g. ${preset.keyEnv}. Wins over a stored key. Needs a server restart after editing .env.` : "The variable's name. Wins over a stored key."}>
              <input
                className={inputClass}
                value={apiKeyEnv}
                onChange={(e) => setApiKeyEnv(e.target.value)}
                placeholder={preset.keyEnv ?? "VARIABLE_NAME"}
                spellCheck={false}
              />
            </Field>
          </>
        )}
        <Field
          label="Model"
          hint={preset.agent ? "Blank uses Claude Code's own default; or sonnet, opus or haiku." : "Press Test to list what this connection offers."}
        >
          <input
            className={inputClass}
            list={`models-${presetId}-${provider?.id ?? "new"}`}
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={preset.model || "press Test, then pick one"}
            spellCheck={false}
          />
          <datalist id={`models-${presetId}-${provider?.id ?? "new"}`}>
            {(result?.models ?? []).map((m) => (
              <option key={m.id} value={m.id}>
                {m.label ?? m.id}
              </option>
            ))}
          </datalist>
        </Field>
        {!preset.agent && (
          <>
            <Field label="Context window (tokens)" hint="How much the model can read at once. Decides how much history and context fits.">
              <input className={inputClass} inputMode="numeric" value={contextWindow} onChange={(e) => setContextWindow(e.target.value)} />
            </Field>
            <Field label="Max reply length (tokens)" hint={preset.kind === "ANTHROPIC" ? "Blank means 8,192." : "Blank lets the model decide."}>
              <input className={inputClass} inputMode="numeric" value={maxTokens} onChange={(e) => setMaxTokens(e.target.value)} placeholder="default" />
            </Field>
            <Field label="Temperature" hint="Blank uses the model's own default. Lower is steadier; 0.2 to 0.4 suits scoring.">
              <input className={inputClass} inputMode="decimal" value={temperature} onChange={(e) => setTemperature(e.target.value)} placeholder="default" />
            </Field>
          </>
        )}
      </div>

      {result && (
        <div className={cn("rounded-control px-3 py-2 text-xs", result.ok ? "bg-emerald-500/10 text-emerald-200" : "bg-amber-500/10 text-amber-200")}>
          <p className="flex items-start gap-1.5">
            {result.ok ? <CircleCheck size={13} className="mt-0.5 shrink-0" /> : <CircleAlert size={13} className="mt-0.5 shrink-0" />}
            {result.note}
          </p>
          {result.ok && result.models.length > 0 && (
            <div className="mt-2 flex max-h-36 flex-wrap gap-1 overflow-y-auto">
              {result.models.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setModel(m.id)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-chip px-1.5 py-0.5 text-2xs ring-1 ring-inset transition",
                    m.id === model ? "bg-accent/15 text-accent-soft ring-accent/40" : "text-fg-subtle ring-line hover:text-fg",
                  )}
                >
                  {m.id === model && <Check size={10} />}
                  {m.label ?? m.id}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {error && <p role="alert" className="text-xs text-red-300">{error}</p>}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" onClick={onCancel} disabled={busy !== null}>
          Cancel
        </Button>
        <Button onClick={test} disabled={busy !== null}>
          {busy === "test" ? <Loader2 size={13} className="animate-spin" /> : <Zap size={13} />} Test connection
        </Button>
        <Button variant="primary" onClick={save} disabled={busy !== null || !name.trim() || (!preset.agent && !baseUrl.trim())}>
          {busy === "save" && <Loader2 size={13} className="animate-spin" />} {provider ? "Save changes" : "Add connection"}
        </Button>
      </div>
    </div>
  );
}
