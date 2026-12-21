import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { aiUsage, organizationAiSettings } from "@/db/schema";
import { OpenRouterError } from "./openAI";
import { decryptSecret } from "./secretBox";

// Free AI calls per organization per month on the platform OpenRouter key.
// Organizations that save their own key are not limited.
export const FREE_MONTHLY_AI_CALLS = parseLimit(
  process.env.FREE_MONTHLY_AI_CALLS,
  200,
);

function parseLimit(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
}

export type AiKeySource = "organization" | "platform";

export interface AiAccess {
  apiKey: string;
  source: AiKeySource;
}

/** The free quota for this month is used up and there is no own key. */
export class AiQuotaExceededError extends Error {
  constructor() {
    super("Monthly free AI limit reached");
    this.name = "AiQuotaExceededError";
  }
}

/** The organization's own OpenRouter key was rejected (invalid, no credit). */
export class OrganizationKeyRejectedError extends Error {
  constructor(public readonly status: number) {
    super(`Organization OpenRouter key rejected (${status})`);
    this.name = "OrganizationKeyRejectedError";
  }
}

/** Current quota period, e.g. "2026-12" (UTC). */
export function currentPeriod(now = new Date()): string {
  return now.toISOString().slice(0, 7);
}

export async function getOrganizationKeyInfo(organizationId: string) {
  const [row] = await db
    .select({
      encrypted: organizationAiSettings.api_key_encrypted,
      last4: organizationAiSettings.api_key_last4,
    })
    .from(organizationAiSettings)
    .where(eq(organizationAiSettings.organization_id, organizationId))
    .limit(1);
  return row ?? null;
}

const OPENROUTER_KEY_INFO_URL = "https://openrouter.ai/api/v1/key";

export type OpenRouterKeyCheck =
  | "valid"
  | "invalid"
  | "no_credit"
  | "unreachable";

/**
 * Asks OpenRouter about a key without spending credit. "invalid" means
 * revoked, expired or wrong; "no_credit" means the key's own credit limit is
 * used up.
 */
export async function checkOpenRouterKey(
  apiKey: string,
  timeoutMs = 15_000,
): Promise<OpenRouterKeyCheck> {
  try {
    const res = await fetch(OPENROUTER_KEY_INFO_URL, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status === 401 || res.status === 403) return "invalid";
    if (!res.ok) {
      console.error("OpenRouter key check failed:", res.status);
      return "unreachable";
    }
    const body = (await res.json().catch(() => null)) as {
      data?: { limit_remaining?: number | null };
    } | null;
    const remaining = body?.data?.limit_remaining;
    if (typeof remaining === "number" && remaining <= 0) return "no_credit";
    return "valid";
  } catch (error) {
    console.error("OpenRouter key check failed:", error);
    return "unreachable";
  }
}

/**
 * State of an organization's saved key, shown to the owner:
 * - none: no key saved (free plan)
 * - ok: OpenRouter accepts it
 * - rejected: expired, revoked or wrong; the widget replies "unavailable"
 * - no_credit: the key's credit limit is used up
 * - undecryptable: AI_KEYS_ENCRYPTION_KEY changed; the free plan is used
 * - unknown: OpenRouter couldn't be reached
 */
export type OrganizationKeyHealth =
  | "none"
  | "ok"
  | "rejected"
  | "no_credit"
  | "undecryptable"
  | "unknown";

const KEY_HEALTH_TTL_MS = 5 * 60_000;
// Keyed by the encrypted value, which changes on every save (random IV), so
// a newly saved key never gets an old result. Per server instance.
const keyHealthCache = new Map<
  string,
  { health: OrganizationKeyHealth; expiresAt: number }
>();

export function rememberKeyHealth(
  encrypted: string,
  health: OrganizationKeyHealth,
) {
  if (keyHealthCache.size > 1_000) keyHealthCache.clear();
  keyHealthCache.set(encrypted, {
    health,
    expiresAt: Date.now() + KEY_HEALTH_TTL_MS,
  });
}

export async function getOrganizationKeyHealth(organizationId: string): Promise<{
  health: OrganizationKeyHealth;
  last4: string | null;
}> {
  const saved = await getOrganizationKeyInfo(organizationId);
  if (!saved) return { health: "none", last4: null };

  const cached = keyHealthCache.get(saved.encrypted);
  if (cached && cached.expiresAt > Date.now()) {
    return { health: cached.health, last4: saved.last4 };
  }

  let apiKey: string;
  try {
    apiKey = decryptSecret(saved.encrypted);
  } catch {
    return { health: "undecryptable", last4: saved.last4 };
  }

  const check = await checkOpenRouterKey(apiKey, 5_000);
  const health: OrganizationKeyHealth =
    check === "valid"
      ? "ok"
      : check === "invalid"
        ? "rejected"
        : check === "no_credit"
          ? "no_credit"
          : "unknown";
  if (health !== "unknown") rememberKeyHealth(saved.encrypted, health);
  return { health, last4: saved.last4 };
}

/** Which key to use: the organization's own key if saved, else the platform key. */
export async function getAiAccess(organizationId: string): Promise<AiAccess> {
  const saved = await getOrganizationKeyInfo(organizationId);
  if (saved) {
    try {
      return { apiKey: decryptSecret(saved.encrypted), source: "organization" };
    } catch (error) {
      // Usually AI_KEYS_ENCRYPTION_KEY changed. Fall back to the free quota;
      // the organization has to save its key again.
      console.error(
        `Could not decrypt the OpenRouter key of organization ${organizationId}:`,
        error,
      );
    }
  }

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("OPENROUTER_API_KEY is not configured");
  return { apiKey, source: "platform" };
}

/**
 * Atomically counts one free call for this month. Returns false (and counts
 * nothing) when the limit is already reached. Safe under concurrent requests:
 * the check and the increment happen in a single statement.
 */
export async function reserveFreeCall(
  organizationId: string,
): Promise<boolean> {
  const limit = FREE_MONTHLY_AI_CALLS;
  if (limit <= 0) return false;

  const rows = await db
    .insert(aiUsage)
    .values({
      organization_id: organizationId,
      period: currentPeriod(),
      count: 1,
    })
    .onConflictDoUpdate({
      target: [aiUsage.organization_id, aiUsage.period],
      set: { count: sql`${aiUsage.count} + 1`, updated_at: sql`now()` },
      setWhere: sql`${aiUsage.count} < ${limit}`,
    })
    .returning({ count: aiUsage.count });
  return rows.length > 0;
}

/** Gives back a reserved call when the AI request itself failed. */
async function releaseFreeCall(organizationId: string, period: string) {
  await db
    .update(aiUsage)
    .set({ count: sql`greatest(${aiUsage.count} - 1, 0)` })
    .where(
      and(
        eq(aiUsage.organization_id, organizationId),
        eq(aiUsage.period, period),
      ),
    );
}

export async function getUsage(organizationId: string) {
  const period = currentPeriod();
  const [row] = await db
    .select({ count: aiUsage.count })
    .from(aiUsage)
    .where(
      and(
        eq(aiUsage.organization_id, organizationId),
        eq(aiUsage.period, period),
      ),
    )
    .limit(1);
  return { used: row?.count ?? 0, limit: FREE_MONTHLY_AI_CALLS, period };
}

/**
 * Cheap pre-check before paid work (e.g. scraping a website): false when the
 * organization has no own key and this month's free calls are used up.
 * withAiAccess still does the real, atomic check.
 */
export async function hasAiAvailable(organizationId: string): Promise<boolean> {
  if (await getOrganizationKeyInfo(organizationId)) return true;
  const { used, limit } = await getUsage(organizationId);
  return used < limit;
}

/**
 * Runs one AI call with the right key. On the platform key it first reserves
 * a free call (throws AiQuotaExceededError when none are left) and gives it
 * back if the call fails. A 401/402/403 from the organization's own key
 * becomes OrganizationKeyRejectedError.
 */
export async function withAiAccess<T>(
  organizationId: string,
  run: (apiKey: string) => Promise<T>,
): Promise<T> {
  const access = await getAiAccess(organizationId);

  if (access.source === "organization") {
    try {
      return await run(access.apiKey);
    } catch (error) {
      if (
        error instanceof OpenRouterError &&
        [401, 402, 403].includes(error.status)
      ) {
        throw new OrganizationKeyRejectedError(error.status);
      }
      throw error;
    }
  }

  const period = currentPeriod();
  if (!(await reserveFreeCall(organizationId))) {
    throw new AiQuotaExceededError();
  }
  try {
    return await run(access.apiKey);
  } catch (error) {
    await releaseFreeCall(organizationId, period).catch((releaseError) =>
      console.error("Could not release a free AI call:", releaseError),
    );
    throw error;
  }
}

/** Error body + status for dashboard routes (knowledge ingestion). */
export function aiAccessErrorResponse(
  error: unknown,
): { status: number; error: string } | null {
  if (error instanceof AiQuotaExceededError) {
    return {
      status: 429,
      error:
        "Monthly free AI limit reached. Add your OpenRouter key in Settings to continue.",
    };
  }
  if (error instanceof OrganizationKeyRejectedError) {
    return {
      status: 422,
      error:
        "Your OpenRouter key was rejected (invalid or out of credit). Update it in Settings.",
    };
  }
  return null;
}
