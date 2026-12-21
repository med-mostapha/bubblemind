import { isAuthorized } from "@/lib/isAuthorized";
import { db } from "@/db/client";
import {
  chatWidgetSettings,
  conversations,
  knowledgeItems,
  messages,
  metadata,
} from "@/db/schema";
import { generateSupportAnswer, type ChatTurn } from "@/lib/openAI";
import {
  AiQuotaExceededError,
  OrganizationKeyRejectedError,
  withAiAccess,
} from "@/lib/aiAccess";
import { and, count, desc, eq, gt } from "drizzle-orm";
import { createRateLimiter, getClientIp } from "@/lib/rateLimit";
import { buildKnowledgeContext } from "@/lib/retrieval";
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

// Upper bound on items considered per message.
const MAX_KNOWLEDGE_ITEMS = 200;

// Shown to visitors when the organization has no AI access right now
// (free quota used up, or its own OpenRouter key was rejected).
const UNAVAILABLE_MESSAGE =
  "The assistant is unavailable right now, please try again later.";

// Sent without calling the AI when the organization has no knowledge yet:
// with nothing to ground the answer, small models make up facts about the
// company.
function noKnowledgeMessage(brandName: string | null | undefined) {
  const who = brandName ? brandName : "the team";
  return `Thanks for your message! I don't have any information to answer that yet. Please contact ${who} directly for help.`;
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

    const session = await isAuthorized();
    if (session) {
      organizationId = session.organization_id;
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

    // Same brand for widget visitors and logged-in members.
    const [orgMetadata] = await db
      .select({ business_name: metadata.business_name })
      .from(metadata)
      .where(eq(metadata.organization_id, organizationId))
      .limit(1);
    const brandName = orgMetadata?.business_name;

    // Don't load raw_content: only the summaries are used as context.
    const knowledge = await db
      .select({
        type: knowledgeItems.type,
        title: knowledgeItems.title,
        source_url: knowledgeItems.source_url,
        summarized_content: knowledgeItems.summarized_content,
        createdAt: knowledgeItems.createdAt,
      })
      .from(knowledgeItems)
      .where(eq(knowledgeItems.organization_id, organizationId))
      .orderBy(desc(knowledgeItems.createdAt))
      .limit(MAX_KNOWLEDGE_ITEMS);

    if (knowledge.length === 0) {
      const answer = noKnowledgeMessage(brandName);
      await db.insert(messages).values({
        organization_id: organizationId,
        conversation_id: convId,
        role: "assistant",
        content: answer,
      });
      return NextResponse.json({ conversationId: convId, answer });
    }

    // Include the previous user turn so follow-ups ("how much is it?")
    // still match the topic they refer to.
    const previousQuestion =
      [...history].reverse().find((turn) => turn.role === "user")?.content ??
      "";
    const knowledgeContext = buildKnowledgeContext(
      knowledge,
      `${message} ${previousQuestion}`,
      MAX_CONTEXT_CHARS,
    );

    let answer: string;
    try {
      answer = await withAiAccess(organizationId, (apiKey) =>
        generateSupportAnswer({
          question: message,
          history,
          knowledgeContext,
          brandName,
          apiKey,
        }),
      );
    } catch (error) {
      if (
        error instanceof AiQuotaExceededError ||
        error instanceof OrganizationKeyRejectedError
      ) {
        console.warn(
          `AI unavailable for organization ${organizationId}:`,
          error.message,
        );
        // The visitor's message is kept; the canned reply is not saved.
        return NextResponse.json({
          conversationId: convId,
          answer: UNAVAILABLE_MESSAGE,
          unavailable: true,
        });
      }
      throw error;
    }

    await db.insert(messages).values({
      organization_id: organizationId,
      conversation_id: convId,
      role: "assistant",
      content: answer,
    });

    return NextResponse.json({ conversationId: convId, answer });
  } catch (error) {
    console.error("Error handling chat message:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}
