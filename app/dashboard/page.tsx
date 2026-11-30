"use client";

import Initialform from "@/components/dashboard/initialform";
import { DashboardSkeleton } from "@/components/dashboard/skeletons";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

interface WorkspaceMetadata {
  business_name?: string;
  website_url?: string;
  external_links?: string | null;
}

export default function DashboardPage() {
  const [isMetaDataAvailable, setIsMetaDataAvailable] = useState<
    null | boolean
  >(null);
  const [workspaceMeta, setWorkspaceMeta] = useState<WorkspaceMetadata | null>(
    null,
  );
  const [knowledgeCount, setKnowledgeCount] = useState<number>(0);
  const [conversationCount, setConversationCount] = useState<number>(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const router = useRouter();

  useEffect(() => {
    const bootstrap = async () => {
      const response = await fetch("/api/auth/check");
      if (!response.ok) {
        router.push("/api/auth");
        return;
      }
      const user = await response.json().catch(() => null);
      if (!user) {
        router.push("/api/auth");
        return;
      }

      const metaResponse = await fetch("/api/metadata/fetch");
      if (!metaResponse.ok) {
        throw new Error(`Workspace info failed to load (${metaResponse.status})`);
      }
      const metaJson = await metaResponse.json();
      const hasMeta = !!metaJson?.exists;
      setIsMetaDataAvailable(hasMeta);
      setWorkspaceMeta(metaJson?.data || null);

      if (!hasMeta) return;

      const [knowledgeRes, convRes] = await Promise.all([
        fetch("/api/knowledge/fetch").catch(() => null),
        fetch("/api/conversations/count").catch(() => null),
      ]);

      if (knowledgeRes?.ok) {
        const knowledgeJson = await knowledgeRes.json().catch(() => null);
        setKnowledgeCount(
          Array.isArray(knowledgeJson?.sources)
            ? knowledgeJson.sources.length
            : 0,
        );
      }

      if (convRes?.ok) {
        const convJson = await convRes.json().catch(() => null);
        setConversationCount(
          typeof convJson?.count === "number" ? convJson.count : 0,
        );
      }
    };

    bootstrap().catch((err) => {
      console.error("Dashboard failed to load:", err);
      setLoadError("We couldn't load your dashboard. Check your connection and try again.");
    });
  }, [router, reloadKey]);

  if (loadError) {
    return (
      <div className="p-6 md:p-8 md:ml-64 flex flex-col items-start gap-3">
        <p className="text-sm text-red-500" role="alert">
          {loadError}
        </p>
        <button
          type="button"
          onClick={() => {
            setLoadError(null);
            setIsMetaDataAvailable(null);
            setReloadKey((k) => k + 1);
          }}
          className="text-sm font-medium px-4 py-2 rounded-lg border dark:border-white/10 border-zinc-200 dark:text-white text-zinc-900 dark:hover:bg-white/5 hover:bg-zinc-50"
        >
          Try again
        </button>
      </div>
    );
  }

  if (isMetaDataAvailable === null) {
    return <DashboardSkeleton />;
  }

  if (!isMetaDataAvailable) {
    return (
      <div className="flex-1 flex w-full">
        <Initialform />
      </div>
    );
  }

  const businessName = workspaceMeta?.business_name || "Your workspace";

  return (
    <div className="p-6 md:p-8 space-y-8 max-w-7xl mx-auto md:ml-64">
      {/* Top header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.28em] dark:text-zinc-500 text-zinc-400">
            Overview
          </p>
          <h1 className="mt-2 text-2xl md:text-3xl font-semibold dark:text-white text-zinc-900 tracking-tight">
            {businessName} • AI Support Command Center
          </h1>
          <p className="mt-2 text-sm dark:text-zinc-400 text-zinc-500 max-w-xl">
            High-level overview of your AI support stack across knowledge,
            conversations, and widget deployment.
          </p>
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl border dark:border-white/5 border-zinc-200 dark:bg-zinc-950/60 bg-white p-4 flex flex-col justify-between">
          <div className="text-[11px] font-semibold dark:text-zinc-500 text-zinc-400 uppercase tracking-[0.22em]">
            Knowledge Sources
          </div>
          <div className="mt-3 flex items-end justify-between">
            <div>
              <div className="text-3xl font-semibold dark:text-white text-zinc-900">
                {knowledgeCount}
              </div>
              <p className="text-[11px] text-zinc-500 mt-1">
                Ingested via URLs, CSV, and text
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border dark:border-white/5 border-zinc-200 dark:bg-zinc-950/60 bg-white p-4 flex flex-col justify-between">
          <div className="text-[11px] font-semibold dark:text-zinc-500 text-zinc-400 uppercase tracking-[0.22em]">
            Conversations
          </div>
          <div className="mt-3 flex items-end justify-between">
            <div>
              <div className="text-3xl font-semibold dark:text-white text-zinc-900">
                {conversationCount}
              </div>
              <p className="text-[11px] dark:text-zinc-500 text-zinc-400 mt-1">
                Chat sessions stored per workspace
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border dark:border-white/5 border-zinc-200 dark:bg-zinc-950/60 bg-white p-4 flex flex-col justify-between">
          <div className="text-[11px] font-semibold uppercase tracking-[0.22em] dark:text-zinc-500 text-zinc-400">
            Response Engine
          </div>
          <div className="mt-3 flex items-end justify-between">
            <div>
              <div className="text-3xl font-semibold dark:text-white text-zinc-900">
                OpenRouter
              </div>
              <p className="text-[11px] dark:text-zinc-500 text-zinc-400 mt-1">
                Llama 3 — context-trimmed, knowledge-grounded answers
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border dark:border-white/5 border-zinc-200 dark:bg-zinc-950/60 bg-white p-4 flex flex-col justify-between">
          <div className="text-[11px] font-semibold dark:text-zinc-500 text-zinc-400 uppercase tracking-[0.22em]">
            Widget Status
          </div>
          <div className="mt-3 flex items-end justify-between">
            <div>
              <div className="text-3xl font-semibold dark:text-white text-zinc-900">
                Configure
              </div>
              <p className="text-[11px] dark:text-zinc-500 text-zinc-400 mt-1">
                Manage colors and behavior in the Widget section.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom grid: activity + live preview */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-stretch">
        <div className="rounded-2xl border dark:border-white/5 border-zinc-200 dark:bg-zinc-950/70 bg-white p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.22em] dark:text-zinc-500 text-zinc-400">
                Activity
              </p>
              <h2 className="mt-1 text-base font-semibold dark:text-white text-zinc-900">
                Get started in three steps
              </h2>
            </div>
          </div>
          <ol className="mt-2 space-y-3 text-sm dark:text-zinc-300 text-zinc-600">
            <li>
              <span className="font-semibold dark:text-zinc-100 text-zinc-800">
                1. Ingest knowledge
              </span>
              <span className="block text-xs dark:text-zinc-500 text-zinc-400">
                Add URLs, CSV files, or raw text in the{" "}
                <span className="font-medium">Knowledge</span> section. Content
                is scraped via ZenRows and compressed by OpenRouter LLM for
                efficient context.
              </span>
            </li>
            <li>
              <span className="font-semibold dark:text-zinc-100 text-zinc-800">
                2. Test the assistant
              </span>
              <span className="block text-xs dark:text-zinc-500 text-zinc-400">
                Use the live preview in the Widget section to ask real support
                questions. Responses are grounded strictly in your workspace
                knowledge.
              </span>
            </li>
            <li>
              <span className="font-semibold dark:text-zinc-100 text-zinc-800">
                3. Embed on your site
              </span>
              <span className="block text-xs dark:text-zinc-500 text-zinc-400">
                Drop the script snippet into any website to deploy a secure,
                iframe-isolated AI widget.
              </span>
            </li>
          </ol>
        </div>
      </div>
    </div>
  );
}
