import { isAuthorized } from "@/lib/isAuthorized";
import { db } from "@/db/client";
import {
  chatWidgetSettings,
  conversations,
  knowledgeItems,
  messages,
  metadata,
  user as User,
} from "@/db/schema";
import { generateSupportAnswer, type ChatTurn } from "@/lib/openAI";
import { and, count, desc, eq, gt } from "drizzle-orm";
import { createRateLimiter, getClientIp } from "@/lib/rateLimit";
import { NextRequest, NextResponse } from "next/server";

type PostBody = {
  conversationId?: string;
  message: string;
  botId?: string;
};

const MAX_CONTEXT_CHARS = 8000;
const MAX_MESSAGE_CHARS = 2000;
// Earlier turns sent to the model, newest first, within a character budget
// so they fit next to the knowledge context in a small model.
const MAX_HISTORY_MESSAGES = 10;
const MAX_HISTORY_CHARS = 6000;

async function loadHistory(conversationId: string): Promise<ChatTurn[]> {
  const rows = await db
    .select({ role: messages.role, content: messages.content })
    .from(messages)
    .where(eq(messages.conversation_id, conversationId))
    .orderBy(desc(messages.createdAt))
    .limit(MAX_HISTORY_MESSAGES);

  const history: ChatTurn[] = [];
  let budget = MAX_HISTORY_CHARS;
  for (const row of rows) {
    if (row.role !== "user" && row.role !== "assistant") continue;
    if (row.content.length > budget) break;
    budget -= row.content.length;
    history.unshift({ role: row.role, content: row.content });
  }
  return history;
}

// Per IP: 20 messages per minute (best-effort, per server instance).
const ipLimiter = createRateLimiter({ limit: 20, windowMs: 60_000 });
// Per organization: 60 messages per minute, counted in the DB so it holds
// across instances.
const ORG_LIMIT_PER_MINUTE = 60;

function tooManyRequests(retryAfterSec: number) {
  return NextResponse.json(
    { error: "Too many messages. Please wait a moment and try again." },
    { status: 429, headers: { "Retry-After": String(retryAfterSec) } },
  );
}

function trimContext(context: string, maxChars: number): string {
  if (context.length <= maxChars) return context;
  const truncated = context.slice(0, maxChars);
  const lastSeparator = truncated.lastIndexOf("\n\n---\n\n");
  return lastSeparator > 0 ? truncated.slice(0, lastSeparator) : truncated;
}

export async function POST(req: NextRequest) {
  try {
    const ipCheck = ipLimiter(getClientIp(req));
    if (!ipCheck.ok) return tooManyRequests(ipCheck.retryAfterSec);

    const body = (await req.json().catch(() => null)) as PostBody | null;
    const { conversationId, message, botId } = body ?? {};

    if (typeof message !== "string" || !message.trim()) {
      return NextResponse.json(
        { error: "Message is required" },
        { status: 400 },
      );
    }

    if (message.length > MAX_MESSAGE_CHARS) {
      return NextResponse.json(
        { error: `Message must be at most ${MAX_MESSAGE_CHARS} characters` },
        { status: 400 },
      );
    }

    let organizationId: string;
    let userEmail: string | undefined;

    const session = await isAuthorized();
    if (session) {
      organizationId = session.organization_id;
      userEmail = session.email;
    } else if (typeof botId === "string" && botId.trim()) {
      const [widgetRow] = await db
        .select()
        .from(chatWidgetSettings)
        .where(eq(chatWidgetSettings.bot_id, botId.trim()))
        .limit(1);
      if (!widgetRow) {
        return NextResponse.json({ error: "Invalid widget" }, { status: 401 });
      }
      organizationId = widgetRow.project_id;
    } else {
      return new Response("Unauthorized", { status: 401 });
    }

    const [recent] = await db
      .select({ value: count() })
      .from(messages)
      .where(
        and(
          eq(messages.organization_id, organizationId),
          eq(messages.role, "user"),
          gt(messages.createdAt, new Date(Date.now() - 60_000)),
        ),
      );
    if ((recent?.value ?? 0) >= ORG_LIMIT_PER_MINUTE) {
      return tooManyRequests(60);
    }

    if (conversationId !== undefined && typeof conversationId !== "string") {
      return NextResponse.json(
        { error: "conversationId must be a string" },
        { status: 400 },
      );
    }

    let convId = conversationId;
    let history: ChatTurn[] = [];
    if (!convId) {
      const [conv] = await db
        .insert(conversations)
        .values({
          organization_id: organizationId,
          title: message.slice(0, 80),
        })
        .returning({ id: conversations.id });
      convId = conv.id;
    } else {
      const existing = await db
        .select()
        .from(conversations)
        .where(
          and(
            eq(conversations.id, convId),
            eq(conversations.organization_id, organizationId),
          ),
        );
      if (!existing.length) {
        return NextResponse.json(
          { error: "Conversation not found" },
          { status: 404 },
        );
      }
      // Load before saving the new message so it isn't duplicated.
      history = await loadHistory(convId);
    }

    await db.insert(messages).values({
      organization_id: organizationId,
      conversation_id: convId,
      role: "user",
      content: message,
    });

    let brandName: string | undefined;
    if (userEmail) {
      const [dbUser] = await db
        .select({ id: User.id })
        .from(User)
        .where(eq(User.email, userEmail))
        .limit(1);

      if (dbUser) {
        const [orgMetadata] = await db
          .select()
          .from(metadata)
          .where(eq(metadata.user_id, dbUser.id))
          .limit(1);
        brandName = orgMetadata?.business_name;
      }
    }

    const knowledge = await db
      .select()
      .from(knowledgeItems)
      .where(eq(knowledgeItems.organization_id, organizationId))
      .orderBy(desc(knowledgeItems.createdAt))
      .limit(20);

    const contextPieces = knowledge.map((item) => {
      const header = `[${item.type.toUpperCase()}] ${item.title}${
        item.source_url ? ` (${item.source_url})` : ""
      }`;
      return `${header}\n${item.summarized_content}`;
    });

    const knowledgeContext = trimContext(
      contextPieces.join("\n\n---\n\n"),
      MAX_CONTEXT_CHARS,
    );

    const answer = await generateSupportAnswer({
      question: message,
      history,
      knowledgeContext,
      brandName,
    });

    await db.insert(messages).values({
      organization_id: organizationId,
      conversation_id: convId,
      role: "assistant",
      content: answer,
    });

    return NextResponse.json({ conversationId: convId, answer });
  } catch (error) {
    console.error("Error handling chat message:", error);
    const errorMsg = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json(
      { error: "Internal Server Error", details: errorMsg },
      { status: 500 },
    );
  }
}
