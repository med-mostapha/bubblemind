"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

type KeyHealth =
  | "none"
  | "ok"
  | "rejected"
  | "no_credit"
  | "undecryptable"
  | "unknown";

interface AiKeyStatus {
  hasKey: boolean;
  last4: string | null;
  keyHealth?: KeyHealth;
  usage: { used: number; limit: number; period: string };
}

// Shown under the saved key when it no longer works.
const KEY_PROBLEMS: Partial<Record<KeyHealth, string>> = {
  rejected:
    "OpenRouter rejects this key (expired, revoked or wrong). Your chat widget replies \"unavailable\" to visitors until you save a working key.",
  no_credit:
    "This key has no credit left on OpenRouter. Your chat widget replies \"unavailable\" to visitors until you add credit or save another key.",
  undecryptable:
    "This saved key can't be read anymore, so the free plan is used instead. Please save your key again.",
};

async function readError(res: Response, fallback: string) {
  const body = await res.json().catch(() => null);
  return (body && typeof body.error === "string" && body.error) || fallback;
}

/** Settings card: free AI usage, or the organization's own OpenRouter key. */
export default function AiKeySettings() {
  const router = useRouter();
  const [status, setStatus] = useState<AiKeyStatus | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [keyInput, setKeyInput] = useState("");
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    null,
  );

  useEffect(() => {
    let cancelled = false;
    fetch("/api/ai-key")
      .then((res) => (res.ok ? res.json() : Promise.reject(res.status)))
      .then((data: AiKeyStatus) => !cancelled && setStatus(data))
      .catch(() => !cancelled && setLoadError(true));
    return () => {
      cancelled = true;
    };
  }, []);

  const save = async () => {
    setBusy("save");
    setMessage(null);
    try {
      const res = await fetch("/api/ai-key", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: keyInput }),
      });
      if (!res.ok) {
        setMessage({
          ok: false,
          text: await readError(res, "Could not save the key."),
        });
        return;
      }
      setStatus(await res.json());
      setKeyInput("");
      setMessage({ ok: true, text: "Key saved. Your assistant now uses it." });
      router.refresh(); // update the quota banner
    } catch {
      setMessage({ ok: false, text: "Network error. Please try again." });
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (
      !window.confirm(
        "Remove your OpenRouter key and go back to the free plan?",
      )
    ) {
      return;
    }
    setBusy("remove");
    setMessage(null);
    try {
      const res = await fetch("/api/ai-key", { method: "DELETE" });
      if (!res.ok) {
        setMessage({
          ok: false,
          text: await readError(res, "Could not remove the key."),
        });
        return;
      }
      setStatus(await res.json());
      setMessage({
        ok: true,
        text: "Key removed. You're back on the free plan.",
      });
      router.refresh();
    } catch {
      setMessage({ ok: false, text: "Network error. Please try again." });
    } finally {
      setBusy(null);
    }
  };

  const usage = status?.usage;
  const percent =
    usage && usage.limit > 0
      ? Math.min(100, Math.round((usage.used / usage.limit) * 100))
      : 100;

  return (
    <div
      id="ai-key"
      className="rounded-2xl border dark:border-white/5 border-zinc-200 dark:bg-zinc-950/70 bg-white p-5 flex flex-col gap-3 scroll-mt-6"
    >
      <h2 className="text-sm font-semibold dark:text-white text-zinc-900">
        AI key
      </h2>

      {loadError && (
        <p className="text-xs text-red-400">
          Couldn&apos;t load your AI settings. Please refresh.
        </p>
      )}
      {!status && !loadError && (
        <p className="text-xs dark:text-zinc-500 text-zinc-400">Loading…</p>
      )}

      {status && (
        <>
          {status.hasKey ? (
            <p className="text-xs dark:text-zinc-400 text-zinc-500">
              Using your OpenRouter key{" "}
              <code className="px-1.5 py-0.5 rounded dark:bg-zinc-900 bg-zinc-100 dark:text-zinc-200 text-zinc-700">
                sk-or-…{status.last4}
              </code>
              . No monthly limit from MINDORA; usage is billed to your
              OpenRouter account.
              {status.keyHealth && KEY_PROBLEMS[status.keyHealth] && (
                <span role="alert" className="mt-2 block text-red-400">
                  {KEY_PROBLEMS[status.keyHealth]}
                </span>
              )}
            </p>
          ) : (
            <div className="space-y-2">
              <p className="text-xs dark:text-zinc-400 text-zinc-500">
                Using the MINDORA free plan:{" "}
                <span className="font-semibold dark:text-zinc-200 text-zinc-800">
                  {status.usage.used} / {status.usage.limit}
                </span>{" "}
                AI calls this month (chat replies and knowledge summaries).
              </p>
              <div
                className="h-1.5 w-full rounded-full dark:bg-zinc-800 bg-zinc-200 overflow-hidden"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={status.usage.limit}
                aria-valuenow={status.usage.used}
              >
                <div
                  className={`h-full rounded-full ${percent >= 100 ? "bg-red-500" : percent >= 80 ? "bg-amber-500" : "bg-emerald-500"}`}
                  style={{ width: `${percent}%` }}
                />
              </div>
            </div>
          )}

          <form
            className="flex flex-col sm:flex-row gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (keyInput.trim() && !busy) void save();
            }}
          >
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder={
                status.hasKey
                  ? "Replace with a new key (sk-or-…)"
                  : "Paste your OpenRouter key (sk-or-…)"
              }
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              aria-label="OpenRouter API key"
              className="flex-1 rounded-lg border dark:border-white/10 border-zinc-200 dark:bg-zinc-900 bg-zinc-50 px-3 py-2 text-xs dark:text-zinc-100 text-zinc-800 outline-none focus:ring-1 focus:ring-zinc-400"
            />
            <button
              type="submit"
              disabled={!keyInput.trim() || busy !== null}
              className="rounded-lg px-3 py-2 text-xs font-semibold dark:bg-white dark:text-zinc-900 bg-zinc-900 text-white disabled:opacity-50"
            >
              {busy === "save" ? "Checking…" : "Save key"}
            </button>
            {status.hasKey && (
              <button
                type="button"
                onClick={() => void remove()}
                disabled={busy !== null}
                className="rounded-lg px-3 py-2 text-xs font-semibold border dark:border-white/10 border-zinc-200 dark:text-zinc-300 text-zinc-700 disabled:opacity-50"
              >
                {busy === "remove" ? "Removing…" : "Remove"}
              </button>
            )}
          </form>

          {message && (
            <p
              role="status"
              className={`text-xs ${message.ok ? "text-emerald-500" : "text-red-400"}`}
            >
              {message.text}
            </p>
          )}

          <p className="text-[11px] dark:text-zinc-500 text-zinc-400">
            Create a key at{" "}
            <a
              href="https://openrouter.ai/keys"
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-2"
            >
              openrouter.ai/keys
            </a>{" "}
            and add credit to your OpenRouter account. Your key is stored
            encrypted and is never shown again.
          </p>
        </>
      )}
    </div>
  );
}
