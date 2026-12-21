import { MAX_SUMMARY_INPUT_CHARS, truncate } from "./knowledgeLimits";

interface OpenRouterMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

const OPENROUTER_ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const OPENROUTER_TIMEOUT_MS = 30_000;

const SUMMARY_MODEL =
  process.env.OPENROUTER_SUMMARY_MODEL || "meta-llama/llama-3.1-8b-instruct";

const ASSISTANT_MODEL = process.env.OPENROUTER_ASSISTANT_MODEL || SUMMARY_MODEL;

// Low temperature: support answers should stick to the knowledge, not improvise.
const ASSISTANT_TEMPERATURE = 0.2;

/** A non-2xx answer from OpenRouter; `status` tells callers why. */
export class OpenRouterError extends Error {
  constructor(public readonly status: number) {
    super(`OpenRouter API request failed (${status})`);
    this.name = "OpenRouterError";
  }
}

async function callOpenRouter(
  apiKey: string,
  model: string,
  messages: OpenRouterMessage[],
  options: { temperature?: number } = {},
) {
  if (!apiKey) throw new Error("No OpenRouter API key provided");

  const res = await fetch(OPENROUTER_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model, messages, ...options }),
    signal: AbortSignal.timeout(OPENROUTER_TIMEOUT_MS),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    console.error("OpenRouter error:", res.status, text);
    throw new OpenRouterError(res.status);
  }

  const data = (await res.json()) as {
    choices?: { message?: { content?: unknown } }[];
  };

  const content = data.choices?.[0]?.message?.content;

  if (typeof content === "string") return content.trim();

  if (Array.isArray(content)) {
    return content
      .map((part) =>
        typeof part === "string"
          ? part
          : (part as { text?: string })?.text || "",
      )
      .join(" ")
      .trim();
  }

  return "";
}

export async function summarizeMarkdown(markdown: string, apiKey: string) {
  try {
    const systemPrompt = `
You are a data summarization engine for an AI customer-support chatbot.

Your task:
- Convert the input website markdown, text, or CSV data into a CLEAN, DENSE SUMMARY for LLM context usage.

STRICT RULES:
- Output ONLY plain text (no markdown, no bullet points, no headings).
- Write as ONE continuous paragraph.
- Remove navigation, menus, buttons, CTAs, pricing tables, sponsors, ads, testimonials, community chats, UI labels, emojis, and decorative content.
- Remove repetition and marketing language.
- Keep ONLY factual, informational content that helps answer customer support questions.
- Do NOT copy sentences verbatim unless absolutely necessary.
- Compress aggressively while preserving meaning.
- The final output MUST be under 2000 words.

The result will be stored as long-term context for a chatbot.
`.trim();

    const content = await callOpenRouter(apiKey, SUMMARY_MODEL, [
      { role: "system", content: systemPrompt },
      { role: "user", content: truncate(markdown, MAX_SUMMARY_INPUT_CHARS) },
    ]);

    return content;
  } catch (error) {
    console.error("Error in summarizeMarkdown:", error);
    throw error;
  }
}

/** Fix common UTF-8 mojibake */
function fixMojibake(text: string): string {
  if (!text || typeof text !== "string") return text;
  const fixes: [RegExp, string][] = [
    [/Ã©/g, "é"],
    [/Ã¨/g, "è"],
    [/Ãª/g, "ê"],
    [/Ã /g, "à"],
    [/Ã®/g, "î"],
    [/Ã´/g, "ô"],
    [/Ã¯/g, "ï"],
    [/Ã¼/g, "ü"],
    [/Ã§/g, "ç"],
    [/Ã‰/g, "É"],
    [/Ã‡/g, "Ç"],
    [/â€™/g, "'"],
    [/â€œ/g, '"'],
    [/â€\u009d/g, '"'],
    [/â€"/g, "—"],
  ];
  let out = text;
  for (const [re, replacement] of fixes) {
    out = out.replace(re, replacement);
  }
  return out;
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

interface GenerateSupportAnswerParams {
  question: string;
  /** Earlier turns of the conversation, oldest first. */
  history?: ChatTurn[];
  knowledgeContext: string;
  brandName?: string;
  /** OpenRouter key to use (see lib/aiAccess.ts). */
  apiKey: string;
}

export async function generateSupportAnswer({
  question,
  history = [],
  knowledgeContext,
  brandName,
  apiKey,
}: GenerateSupportAnswerParams) {
  try {
    const systemPrompt = `
You are a professional AI customer support assistant.
You are answering on behalf of a company${brandName ? ` called "${brandName}"` : ""}.

STRICT RULES:
- Answer ONLY based on the PROVIDED KNOWLEDGE CONTEXT. If the answer is not in the knowledge, say you don't have that information and suggest contacting the company directly.
- Never guess or make up anything about the company (what it sells, its location, people, prices, hours, policies) that is not written in the knowledge context.
- Reply with a SINGLE, short message.
- Be concise, direct, and helpful.
- Never invent policies, prices, or guarantees.
- Use the earlier messages of the conversation to understand follow-up questions.

KNOWLEDGE CONTEXT:
${fixMojibake(knowledgeContext)}
`.trim();

    const content = await callOpenRouter(apiKey, ASSISTANT_MODEL, [
      { role: "system", content: systemPrompt },
      ...history,
      { role: "user", content: question },
    ], { temperature: ASSISTANT_TEMPERATURE });

    return fixMojibake(content);
  } catch (error) {
    console.error("Error in generateSupportAnswer:", error);
    throw error;
  }
}
