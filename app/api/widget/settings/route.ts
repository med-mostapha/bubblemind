import { isAuthorized } from "@/lib/isAuthorized";
import { validateWidgetSettings } from "@/lib/widgetSettings";
import { db } from "@/db/client";
import { chatWidgetSettings } from "@/db/schema";
import { eq, sql } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";

const DEFAULT_SETTINGS = {
  bubble_position: "bottom-right",
  bubble_color: "#22C55E",
  bubble_icon: "💬",
  bubble_icon_url: "",
  bubble_size: "medium",
  bubble_animation: true,
  tooltip_text: "Need help? Chat with us",
  window_primary_color: "#22C55E",
  window_background_color: "#020617",
  window_border_radius: "18px",
  window_font_family: "system-ui",
  window_header_title: "AI Assistant",
  window_header_subtitle: "Ask anything about our services",
  company_logo_url: "",
  use_logo_as_bubble: false,
  opening_message: "Hello 👋\nHow can I help you today?",
  opening_message_enabled: true,
};

// Bot IDs are public (they ship in every embed snippet), so they must not
// contain the organization ID.
function createBotId() {
  return `bot_${crypto.randomUUID().replace(/-/g, "")}`;
}

// Keep an existing bot_id; only fill it when missing.
const keepBotId = sql`coalesce(${chatWidgetSettings.bot_id}, excluded.bot_id)`;

/**
 * Returns the org's settings row, creating it if needed. Uses an upsert on
 * the unique project_id index so concurrent requests can't create
 * duplicate rows with different bot IDs.
 */
async function ensureSettings(organizationId: string) {
  const [existing] = await db
    .select()
    .from(chatWidgetSettings)
    .where(eq(chatWidgetSettings.project_id, organizationId))
    .limit(1);
  if (existing?.bot_id) return existing;

  const [record] = await db
    .insert(chatWidgetSettings)
    .values({
      project_id: organizationId,
      bot_id: createBotId(),
      ...DEFAULT_SETTINGS,
      updated_at: new Date(),
    })
    .onConflictDoUpdate({
      target: chatWidgetSettings.project_id,
      set: { bot_id: keepBotId },
    })
    .returning();
  return record;
}

export async function GET() {
  try {
    const user = await isAuthorized();
    if (!user) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const record = await ensureSettings(user.organization_id);

    return NextResponse.json({
      settings: { ...DEFAULT_SETTINGS, ...record },
    });
  } catch (error) {
    console.error("Error fetching chat widget settings:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await isAuthorized();
    if (!user) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { error: "Request body must be a JSON object" },
        { status: 400 },
      );
    }

    const { values: safe, errors } = validateWidgetSettings(
      body as Record<string, unknown>,
    );
    if (Object.keys(errors).length > 0) {
      return NextResponse.json(
        { error: "Invalid widget settings", fields: errors },
        { status: 400 },
      );
    }

    const now = new Date();
    await db
      .insert(chatWidgetSettings)
      .values({
        project_id: user.organization_id,
        bot_id: createBotId(),
        ...DEFAULT_SETTINGS,
        ...safe,
        updated_at: now,
      })
      .onConflictDoUpdate({
        target: chatWidgetSettings.project_id,
        set: { ...safe, bot_id: keepBotId, updated_at: now },
      });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error updating chat widget settings:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}
