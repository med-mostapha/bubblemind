"use client";

import Initialform from "@/components/dashboard/initialform";
import ChatWidgetSettingsPanel from "@/components/dashboard/widget/ChatWidgetSettingsPanel";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { WidgetSkeleton } from "@/components/dashboard/skeletons";
import type { ChatWidgetSettings } from "@/components/dashboard/widget/ChatWidgetSettingsPanel";
import { Copy, Check } from "lucide-react";

interface WorkspaceMetadata {
  business_name?: string;
  website_url?: string;
  external_links?: string | null;
}

function EmbedSnippet({
  embedOrigin,
  botId,
}: {
  embedOrigin: string;
  botId: string;
}) {
  const [copied, setCopied] = useState(false);
  const snippetCode = `<script src="${embedOrigin || "https://your-domain.com"}/widget.js" data-bot-id="${botId}"></script>`;

  const handleCopy = () => {
    navigator.clipboard.writeText(snippetCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="w-full md:w-auto md:min-w-[320px] rounded-2xl border dark:border-white/10 border-zinc-200 dark:bg-zinc-900/60 bg-zinc-50 px-4 py-3 text-xs dark:text-zinc-300 text-zinc-600">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.22em] dark:text-zinc-500 text-zinc-400">
          Embed Snippet
        </span>
        <button
          onClick={handleCopy}
          className="flex items-center gap-1.5 text-[10px] font-medium px-2 py-1 rounded-md dark:bg-white/5 bg-zinc-200 dark:hover:bg-white/10 hover:bg-zinc-300 dark:text-zinc-400 text-zinc-600 transition-colors"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-emerald-500" />
              <span className="text-emerald-500">Copied!</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              Copy
            </>
          )}
        </button>
      </div>
      <div className="font-mono text-[11px] dark:bg-black/40 bg-zinc-100 rounded-lg px-3 py-2 dark:border-white/5 border-zinc-200 border overflow-x-auto whitespace-nowrap dark:text-zinc-300 text-zinc-700">
        {snippetCode}
      </div>
    </div>
  );
}

export default function WidgetDashboardPage() {
  const [widgetSettings, setWidgetSettings] =
    useState<ChatWidgetSettings | null>(null);
  const [isMetaDataAvailable, setIsMetaDataAvailable] = useState<
    null | boolean
  >(null);
  const [workspaceMeta, setWorkspaceMeta] = useState<WorkspaceMetadata | null>(
    null,
  );
  const [embedOrigin] = useState(() =>
    typeof window !== "undefined" ? window.location.origin : "",
  );

  const [error, setError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<
    | { state: "idle" | "saving" | "saved" }
    | { state: "error"; message: string }
  >({ state: "idle" });
  const isFirstLoad = useRef(true);
  const router = useRouter();

  useEffect(() => {
    const bootstrap = async () => {
      try {
        const authRes = await fetch("/api/auth/check");
        if (!authRes.ok) {
          router.push("/api/auth");
          return;
        }

        const [metaRes, widgetRes] = await Promise.all([
          fetch("/api/metadata/fetch"),
          fetch("/api/widget/settings"),
        ]);

        const metaJson = metaRes.ok ? await metaRes.json() : null;
        const hasMeta = !!metaJson?.exists;
        setIsMetaDataAvailable(hasMeta);
        setWorkspaceMeta(metaJson?.data || null);

        if (widgetRes.ok) {
          const widgetJson = await widgetRes.json();
          setWidgetSettings(widgetJson.settings || null);
        }
      } catch (_err) {
        setError("Failed to load widget settings. Please refresh.");
        setIsMetaDataAvailable(false);
      }
    };
    bootstrap();
  }, [router]);

  useEffect(() => {
    if (!widgetSettings) return;

    if (isFirstLoad.current) {
      isFirstLoad.current = false;
      return;
    }

    const timeout = setTimeout(async () => {
      setSaveStatus({ state: "saving" });
      try {
        const res = await fetch("/api/widget/settings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(widgetSettings),
        });
        if (res.ok) {
          setSaveStatus({ state: "saved" });
          return;
        }
        const data = await res.json().catch(() => null);
        const fields = data?.fields as Record<string, string> | undefined;
        const message = fields
          ? Object.entries(fields)
              .map(([field, reason]) => `${field.replace(/_/g, " ")} ${reason}`)
              .join("; ")
          : data?.error || "Could not save your changes.";
        setSaveStatus({ state: "error", message });
      } catch {
        setSaveStatus({
          state: "error",
          message: "Network error: your changes were not saved.",
        });
      }
    }, 500);

    return () => clearTimeout(timeout);
  }, [widgetSettings]);

  if (isMetaDataAvailable === null) {
    return <WidgetSkeleton />;
  }

  if (!isMetaDataAvailable) {
    return (
      <div className="flex-1 flex w-full">
        <Initialform />
      </div>
    );
  }

  const businessName = workspaceMeta?.business_name || "Your workspace";
  const botId = widgetSettings?.bot_id || "YOUR_BOT_ID";

  return (
    <div className="p-6 md:p-8 space-y-8 max-w-7xl mx-auto md:ml-64">
      {error && (
        <div className="text-xs text-red-400 bg-red-950/40 border border-red-500/20 rounded-lg px-3 py-2">
          {error}
        </div>
      )}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.28em] dark:text-zinc-500 text-zinc-400">
            Widget
          </p>
          <h1 className="mt-2 text-2xl md:text-3xl font-semibold dark:text-white text-zinc-900 tracking-tight">
            {businessName} • Chat Widget
          </h1>
          <p className="mt-2 text-sm dark:text-zinc-400 text-zinc-500 max-w-xl">
            Configure and preview your embeddable AI support widget.
          </p>
        </div>

        <div className="w-full md:w-auto md:min-w-[320px] rounded-2xl border dark:border-white/10 border-zinc-200 dark:bg-linear-to-br dark:from-zinc-900/80 dark:to-zinc-900/40 dark:bg-zinc-900 px-4 py-3 text-xs dark:text-zinc-300 text-zinc-600">
          <EmbedSnippet embedOrigin={embedOrigin} botId={botId} />
        </div>
      </div>

      <div className="mt-6 space-y-2">
        <div className="text-xs min-h-4" aria-live="polite">
          {saveStatus.state === "saving" && (
            <span className="text-zinc-500">Saving…</span>
          )}
          {saveStatus.state === "saved" && (
            <span className="text-emerald-500">All changes saved</span>
          )}
          {saveStatus.state === "error" && (
            <span className="text-red-500">
              Not saved: {saveStatus.message}
            </span>
          )}
        </div>
        <ChatWidgetSettingsPanel
          settings={widgetSettings}
          onChange={setWidgetSettings}
        />
      </div>
    </div>
  );
}
