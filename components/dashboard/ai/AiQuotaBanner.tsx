import Link from "next/link";
import { getOrganizationKeyInfo, getUsage } from "@/lib/aiAccess";

const WARN_AT = 0.8;

/**
 * Server component: warns the owner when 80%+ of the free monthly AI calls are
 * used and no own OpenRouter key is saved. Renders nothing otherwise, or if
 * the status can't be loaded (never breaks the dashboard).
 */
export default async function AiQuotaBanner({
  organizationId,
}: {
  organizationId: string;
}) {
  let used: number;
  let limit: number;
  try {
    if (await getOrganizationKeyInfo(organizationId)) return null;
    ({ used, limit } = await getUsage(organizationId));
  } catch (error) {
    console.error("Could not load AI quota for banner:", error);
    return null;
  }

  if (limit > 0 && used < limit * WARN_AT) return null;
  const reached = used >= limit;

  return (
    <div className="md:ml-64 px-6 md:px-8 pt-4">
      <div
        role="status"
        className={`rounded-xl border px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2 ${
          reached
            ? "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300"
            : "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200"
        }`}
      >
        <span>
          {reached
            ? `Your free AI calls for this month are used up (${used}/${limit}). Your chat widget is replying "unavailable" to visitors.`
            : `You've used ${used} of ${limit} free AI calls this month.`}{" "}
          Add your own OpenRouter key to keep answering without limits.
        </span>
        <Link
          href="/dashboard/settings#ai-key"
          className="font-semibold underline underline-offset-2"
        >
          Add your key
        </Link>
      </div>
    </div>
  );
}
