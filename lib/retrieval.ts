/**
 * Lightweight keyword retrieval for knowledge items (review.md M3).
 *
 * Ranks items by how many of the query's terms appear in their title and
 * summary, then packs the best ones into a character budget. Items that
 * match nothing are still used (newest first) if budget remains, so
 * general questions keep working. A future upgrade is embeddings
 * (pgvector) with top-k chunk retrieval.
 */

export interface RetrievableItem {
  type: string;
  title: string;
  source_url: string | null;
  summarized_content: string;
  createdAt: Date;
}

const STOPWORDS = new Set([
  // English
  "the", "and", "for", "are", "but", "not", "you", "your", "with", "this",
  "that", "from", "have", "has", "what", "how", "can", "does", "about",
  "was", "will", "they", "them", "who", "why", "when", "where", "which",
  "there", "their", "any", "all", "our", "out", "get", "got", "please",
  // French
  "les", "des", "une", "est", "pour", "que", "qui", "dans", "sur", "avec",
  "pas", "vous", "nous", "votre", "quel", "quelle", "comment", "est-ce",
]);

export function tokenize(text: string): string[] {
  const terms = text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  return [...new Set(terms.filter((t) => !STOPWORDS.has(t)))];
}

function score(item: RetrievableItem, terms: string[]): number {
  if (terms.length === 0) return 0;
  const title = item.title.toLowerCase();
  const body = item.summarized_content.toLowerCase();
  let total = 0;
  for (const term of terms) {
    if (title.includes(term)) total += 3;
    if (body.includes(term)) total += 1;
  }
  return total;
}

function format(item: RetrievableItem): string {
  const header = `[${item.type.toUpperCase()}] ${item.title}${
    item.source_url ? ` (${item.source_url})` : ""
  }`;
  return `${header}\n${item.summarized_content}`;
}

export const CONTEXT_SEPARATOR = "\n\n---\n\n";

export function buildKnowledgeContext(
  items: RetrievableItem[],
  query: string,
  maxChars: number,
): string {
  const terms = tokenize(query);
  const ranked = items
    .map((item) => ({ item, score: score(item, terms) }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.item.createdAt.getTime() - a.item.createdAt.getTime(),
    );

  const pieces: string[] = [];
  let used = 0;
  for (const { item } of ranked) {
    const piece = format(item);
    const cost = piece.length + (pieces.length ? CONTEXT_SEPARATOR.length : 0);
    if (used + cost > maxChars) {
      // Still use a trimmed version of the single best match.
      if (pieces.length === 0) pieces.push(piece.slice(0, maxChars));
      continue;
    }
    pieces.push(piece);
    used += cost;
  }
  return pieces.join(CONTEXT_SEPARATOR);
}
