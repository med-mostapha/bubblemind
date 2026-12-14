import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { organizationAiSettings } from "@/db/schema";
import { isAuthorized } from "@/lib/isAuthorized";
import { getOrganizationKeyInfo, getUsage } from "@/lib/aiAccess";
import { encryptSecret } from "@/lib/secretBox";
import { createRateLimiter } from "@/lib/rateLimit";

// An organization's own OpenRouter key. The key itself is never sent back:
// only whether one is saved and its last 4 characters.

const OPENROUTER_KEY_INFO_URL = "https://openrouter.ai/api/v1/key";
const KEY_CHECK_TIMEOUT_MS = 15_000;
const MAX_KEY_LENGTH = 200;
const KEY_PATTERN = /^sk-or-[A-Za-z0-9_-]+$/;

// Each save calls OpenRouter: limit attempts per organization.
const saveLimiter = createRateLimiter({ limit: 10, windowMs: 10 * 60_000 });

async function status(organizationId: string) {
  const [saved, usage] = await Promise.all([
    getOrganizationKeyInfo(organizationId),
    getUsage(organizationId),
  ]);
  return {
    hasKey: Boolean(saved),
    last4: saved?.last4 ?? null,
    usage,
  };
}

export async function GET() {
  const user = await isAuthorized();
  if (!user) return new Response("Unauthorized", { status: 401 });

  try {
    return NextResponse.json(await status(user.organization_id));
  } catch (error) {
    console.error("Error loading AI key status:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}

/** Asks OpenRouter whether the key is valid, without spending credit. */
async function checkKeyWithOpenRouter(
  apiKey: string,
): Promise<"valid" | "invalid" | "unreachable"> {
  try {
    const res = await fetch(OPENROUTER_KEY_INFO_URL, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(KEY_CHECK_TIMEOUT_MS),
    });
    if (res.ok) return "valid";
    if (res.status === 401 || res.status === 403) return "invalid";
    console.error("OpenRouter key check failed:", res.status);
    return "unreachable";
  } catch (error) {
    console.error("OpenRouter key check failed:", error);
    return "unreachable";
  }
}

export async function PUT(req: NextRequest) {
  const user = await isAuthorized();
  if (!user) return new Response("Unauthorized", { status: 401 });

  const limit = saveLimiter(user.organization_id);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many attempts. Please wait a few minutes." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  try {
    const body = await req.json().catch(() => null);
    const apiKey =
      body && typeof body.apiKey === "string" ? body.apiKey.trim() : "";

    if (
      !apiKey ||
      apiKey.length > MAX_KEY_LENGTH ||
      !KEY_PATTERN.test(apiKey)
    ) {
      return NextResponse.json(
        {
          error:
            'That doesn\'t look like an OpenRouter key. It should start with "sk-or-".',
        },
        { status: 400 },
      );
    }

    const check = await checkKeyWithOpenRouter(apiKey);
    if (check === "invalid") {
      return NextResponse.json(
        { error: "OpenRouter rejected this key. Check it and try again." },
        { status: 422 },
      );
    }
    if (check === "unreachable") {
      return NextResponse.json(
        { error: "Couldn't reach OpenRouter to check the key. Try again." },
        { status: 502 },
      );
    }

    const values = {
      api_key_encrypted: encryptSecret(apiKey),
      api_key_last4: apiKey.slice(-4),
      updated_at: new Date(),
    };
    await db
      .insert(organizationAiSettings)
      .values({ organization_id: user.organization_id, ...values })
      .onConflictDoUpdate({
        target: organizationAiSettings.organization_id,
        set: values,
      });

    return NextResponse.json(await status(user.organization_id));
  } catch (error) {
    console.error("Error saving AI key:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}

export async function DELETE() {
  const user = await isAuthorized();
  if (!user) return new Response("Unauthorized", { status: 401 });

  try {
    await db
      .delete(organizationAiSettings)
      .where(eq(organizationAiSettings.organization_id, user.organization_id));
    return NextResponse.json(await status(user.organization_id));
  } catch (error) {
    console.error("Error removing AI key:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}
