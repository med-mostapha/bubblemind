/** Shared size limits for knowledge ingestion (review.md H4). */

/** Max characters stored as raw content for one knowledge item. */
export const MAX_CONTENT_CHARS = 50_000;

/** Max size of an uploaded CSV file. */
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB

/**
 * Max characters sent to the summarization model. The default free model
 * has a small context window, so keep this well under it. Override with
 * OPENROUTER_SUMMARY_MAX_CHARS when using a larger model.
 */
export const MAX_SUMMARY_INPUT_CHARS =
  Number(process.env.OPENROUTER_SUMMARY_MAX_CHARS) || 24_000;

export function truncate(text: string, maxChars: number): string {
  return text.length <= maxChars ? text : text.slice(0, maxChars);
}
