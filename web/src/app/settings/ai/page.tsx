import { KeyRound, Sparkles, Terminal } from "lucide-react";
import { listProviders } from "@/lib/llm/providers";
import { AiProviders } from "@/components/settings/ai-providers";
import { Card } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "AI models - Settings - Waypoint" };

/**
 * The AI connections behind the Chat tab and the Ask AI panel.
 *
 * Their words, 2026-11-08: "This could be through API key or Using Local LLM like
 * Olama or LM studio ... new options also can be added thorugh settings and can
 * be used". Any number of connections, one default, each tested by listing its
 * models - which costs nothing.
 */
export default async function AiSettingsPage() {
  const providers = await listProviders();

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header className="flex items-start gap-3">
        <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-control bg-white/5 text-accent">
          <Sparkles size={18} />
        </span>
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-fg">AI models</h1>
          <p className="mt-0.5 text-sm text-fg-subtle">
            The models the <span className="text-fg-muted">Chat</span> tab and the{" "}
            <span className="text-fg-muted">Ask AI</span> panel on a job talk to. A cloud model
            needs an API key and is paid per token; a local one runs on this PC for free and nothing
            leaves the machine.
          </p>
        </div>
      </header>

      <AiProviders initial={providers} />

      <div className="grid gap-3 sm:grid-cols-2">
        <Card className="p-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-fg">
            <Terminal size={14} className="text-accent" aria-hidden /> Claude Code still works the same way
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-fg-subtle">
            Nothing here replaces the terminal session. Job searches, imports, the letter build and
            full CV tailoring still run through Claude Code exactly as before. The in-app chat does
            the rest when no session is open - scoring a job, the gaps, a letter, an answer,
            interview questions - and <span className="text-fg-muted">Build my CV</span> makes a
            tailored Word CV from your own template, measured, ATS-scored and put on the job.
          </p>
        </Card>
        <Card className="p-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-fg">
            <KeyRound size={14} className="text-accent" aria-hidden /> Where the keys are kept
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-fg-subtle">
            A key typed here is encrypted in the database with a secret in{" "}
            <code className="text-fg-muted">web/.llm-secret</code>, which is never in git or a
            backup - so a backup kept in the cloud holds only ciphertext. Or leave the key blank and
            name a variable in <code className="text-fg-muted">web/.env</code> instead. If the
            secret file is lost, the keys show as unreadable and need typing in again.
          </p>
        </Card>
      </div>
    </div>
  );
}
