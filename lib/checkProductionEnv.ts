/**
 * Logs clear warnings at server start when a production deployment is still
 * configured for development. Only warns: it never stops the server.
 */

const REQUIRED = [
  "DATABASE_URL",
  "SCALEKIT_ENVIRONMENT_URL",
  "SCALEKIT_CLIENT_ID",
  "SCALEKIT_CLIENT_SECRET",
  "SCALEKIT_REDIRECT_URI",
  "SESSION_SECRET",
  "AI_KEYS_ENCRYPTION_KEY",
  "OPENROUTER_API_KEY",
] as const;

export function productionEnvProblems(env: NodeJS.ProcessEnv): string[] {
  const problems: string[] = [];

  for (const name of REQUIRED) {
    if (!env[name]?.trim()) problems.push(`${name} is not set.`);
  }

  const scalekitUrl = env.SCALEKIT_ENVIRONMENT_URL ?? "";
  if (/\.scalekit\.dev(\/|$)/i.test(scalekitUrl)) {
    problems.push(
      "SCALEKIT_ENVIRONMENT_URL points to a ScaleKit development environment (*.scalekit.dev). Use your production environment's URL, client ID and secret.",
    );
  }

  const redirect = env.SCALEKIT_REDIRECT_URI ?? "";
  if (/^http:\/\/|localhost|127\.0\.0\.1/i.test(redirect)) {
    problems.push(
      "SCALEKIT_REDIRECT_URI is not an https production URL. Set it to https://<your-domain>/api/auth/callback and allow it in ScaleKit.",
    );
  }

  return problems;
}

export function warnAboutProductionEnv(env: NodeJS.ProcessEnv = process.env) {
  if (env.NODE_ENV !== "production") return;
  for (const problem of productionEnvProblems(env)) {
    console.warn(`[env] ${problem}`);
  }
}
