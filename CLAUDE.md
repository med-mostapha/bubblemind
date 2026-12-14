# MINDORA

AI customer-support SaaS: each organization adds knowledge (websites, text,
CSV) and embeds a chat widget on its site. The widget answers visitors with an
LLM through OpenRouter.

## Stack
- Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind 4, pnpm.
- Neon Postgres through Drizzle ORM (`neon-http` driver: only works with Neon,
  not plain local Postgres). Schema in `db/schema.ts`, migrations in `drizzle/`.
- Auth: ScaleKit OAuth, then a signed JWT session cookie (`lib/session.ts`,
  `lib/isAuthorized.ts`).
- AI: OpenRouter (`lib/openAI.ts`). Scraping: ZenRows.
- Widget: `public/widget.js` (vanilla JS) loads `/widget/embed?botId=` in an iframe.

## Commands
- `pnpm dev`, `pnpm build`, `pnpm lint`, `npx tsc --noEmit`
- `pnpm db:generate` creates a migration from `db/schema.ts`.
- `pnpm db:migrate` applies migrations. **The user runs this on their Neon DB**;
  don't run it yourself.

## Environment
All variables are documented in `.env.example`. Never print or commit `.env`
values.

## How we work
- One git branch per type of problem or feature (not per step).
- For each step: implement, verify (lint, types, build, plus a real test of the
  behaviour), commit, then continue.
- Nothing is pushed without the user asking.
- `review.md` and `todos.md` hold the earlier code review and its fix log.

## Current plan: AI quota + bring your own key
Branch `feat/ai-keys` (from `fix/openrouter-model`).

Goal: each organization gets **200 free AI calls per month** on the platform
OpenRouter key, and can save **its own OpenRouter key** (stored encrypted) to
use instead, with no quota. When the free quota is used up and there's no own
key, website visitors get a polite "assistant unavailable" reply, and the
dashboard shows the owner a banner asking them to add a key.

- [x] **0. Plan in `CLAUDE.md`.** (`733ccc1`)
- [x] **1. Encryption helper.** (`8239d7c`) `lib/secretBox.ts`: AES-256-GCM
  `encryptSecret` / `decryptSecret` using a new `AI_KEYS_ENCRYPTION_KEY`
  (32 bytes, base64). Document it in `.env.example`.
- [x] **2. Database tables.** (`c03a495`) `organization_ai_settings` (encrypted key +
  last 4 characters per organization) and `ai_usage` (count per organization
  per `YYYY-MM` month). Migration `0014`.
- [x] **3. Use the right key + enforce the quota.** (`f38a42e`) `lib/aiAccess.ts`
  (`getAiAccess`, atomic `reserveFreeCall`, `getUsage`). `lib/openAI.ts` takes
  an `apiKey`. Chat returns the polite reply when the quota is reached. Adding
  knowledge returns 429 with a message.
- [x] **4. API for the organization's key.** (`9d34591`) `app/api/ai-key/route.ts`:
  GET (status + usage, never the key), PUT (check with OpenRouter, encrypt,
  save), DELETE.
- [x] **5. Dashboard UI.** (`dba1d84`) "AI key" section in Settings with usage; banner when
  80% or more of the free quota is used.
- [x] **6. Docs + final checks.** README, lint, types, build, migrations on
  an empty DB. The user then runs `pnpm db:migrate` and adds
  `AI_KEYS_ENCRYPTION_KEY` to `.env`.

Tested locally on Neon (2026-12-14): migration 0014 applied, chat on the
free plan counts 1 call, saving an own key stores it encrypted, and chat
with the saved key doesn't count. Still to do for production: add
`AI_KEYS_ENCRYPTION_KEY` in Vercel and run `pnpm db:migrate` on the
production database. Not yet seen in the browser: the quota banner (shows
from 160/200 calls).

Out of scope for now: choosing a model per organization, paid plans/billing.
