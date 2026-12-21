import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { organizationAiSettings } from "@/db/schema";
import { isAuthorized } from "@/lib/isAuthorized";
import {
  checkOpenRouterKey,
  getOrganizationKeyHealth,
  getUsage,
  rememberKeyHealth,
} from "@/lib/aiAccess";
import { encryptSecret } from "@/lib/secretBox";
import { createRateLimiter } from "@/lib/rateLimit";

// An organization's own OpenRouter key. The key itself is never sent back:
// only whether one is saved and its last 4 characters.

const MAX_KEY_LENGTH = 200;
const KEY_PATTERN = /^sk-or-[A-Za-z0-9_-]+$/;

// Each save calls OpenRouter: limit attempts per organization.
const saveLimiter = createRateLimiter({ limit: 10, windowMs: 10 * 60_000 });

async function status(organizationId: string) {
  const [key, usage] = await Promise.all([
    getOrganizationKeyHealth(organizationId),
    getUsage(organizationId),
  ]);
  return {
    hasKey: key.health !== "none",
    last4: key.last4,
    keyHealth: key.health,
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

    const check = await checkOpenRouterKey(apiKey);
    if (check === "invalid") {
      return NextResponse.json(
        { error: "OpenRouter rejected this key. Check it and try again." },
        { status: 422 },
      );
    }
    if (check === "no_credit") {
      return NextResponse.json(
        {
          error:
            "This key has no credit left on OpenRouter. Add credit or raise the key's limit, then try again.",
        },
        { status: 422 },
      );
    }
    if (check === "unreachable") {
      return NextResponse.json(
        { error: "Couldn't reach OpenRouter to check the key. Try again." },
        { status: 502 },
      );
    }

    const encrypted = encryptSecret(apiKey);
    const values = {
      api_key_encrypted: encrypted,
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
    // Just checked: no need to ask OpenRouter again for the status below.
    rememberKeyHealth(encrypted, "ok");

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
