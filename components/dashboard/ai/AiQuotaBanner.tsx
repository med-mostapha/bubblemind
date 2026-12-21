import Link from "next/link";
import {
  getOrganizationKeyHealth,
  getUsage,
  type OrganizationKeyHealth,
} from "@/lib/aiAccess";

const WARN_AT = 0.8;

function keyProblem(
  health: OrganizationKeyHealth,
  last4: string | null,
): string | null {
  const key = last4 ? ` (sk-or-…${last4})` : "";
  switch (health) {
    case "rejected":
      return `OpenRouter rejected your key${key}: it is expired, revoked or wrong. Your chat widget is replying "unavailable" to visitors.`;
    case "no_credit":
      return `Your OpenRouter key${key} has no credit left. Your chat widget is replying "unavailable" to visitors.`;
    case "undecryptable":
      return "Your saved OpenRouter key can't be read anymore, so your assistant is back on the free plan. Please save your key again.";
    default:
      return null;
  }
}

/**
 * Server component: warns the owner when their saved OpenRouter key no
 * longer works, or (without a key) when 80%+ of the free monthly AI calls
 * are used. Renders nothing otherwise, or if the status can't be loaded
 * (never breaks the dashboard).
 */
export default async function AiQuotaBanner({
  organizationId,
}: {
  organizationId: string;
}) {
  let key: Awaited<ReturnType<typeof getOrganizationKeyHealth>>;
  let used = 0;
  let limit = 0;
  try {
    key = await getOrganizationKeyHealth(organizationId);
    if (key.health === "none") {
      ({ used, limit } = await getUsage(organizationId));
    }
  } catch (error) {
    console.error("Could not load AI quota for banner:", error);
    return null;
  }

  if (key.health !== "none") {
    const problem = keyProblem(key.health, key.last4);
    return problem ? (
      <Banner tone="error" text={problem} link="Update your key" />
    ) : null;
  }

  if (limit > 0 && used < limit * WARN_AT) return null;
  const reached = used >= limit;

  return (
    <Banner
      tone={reached ? "error" : "warning"}
      text={`${
        reached
          ? `Your free AI calls for this month are used up (${used}/${limit}). Your chat widget is replying "unavailable" to visitors.`
          : `You've used ${used} of ${limit} free AI calls this month.`
      } Add your own OpenRouter key to keep answering without limits.`}
      link="Add your key"
    />
  );
}

function Banner({
  tone,
  text,
  link,
}: {
  tone: "error" | "warning";
  text: string;
  link: string;
}) {
  return (
    <div className="md:ml-64 px-6 md:px-8 pt-4">
      <div
        role="status"
        className={`rounded-xl border px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2 ${
          tone === "error"
            ? "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300"
            : "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200"
        }`}
      >
        <span>{text}</span>
        <Link
          href="/dashboard/settings#ai-key"
          className="font-semibold underline underline-offset-2"
        >
          {link}
        </Link>
      </div>
    </div>
  );
}
