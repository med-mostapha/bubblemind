/**
 * Runs once when the Next.js server starts (both `next dev` and `next start`).
 * Node-only setup lives in instrumentation-node.ts so it isn't bundled for
 * the Edge runtime.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./instrumentation-node");
  }
}
