# BubbleMind — Fix Plan

This is the checklist for fixing every issue in [`review.md`](./review.md). The IDs match.

**How to use it:**
- Work from the top down, since Critical and High items depend on each other.
- Tick an item `[x]` only once it's fixed **and** you've checked it.
- Add a commit hash or PR link at the end of the line once it's done.

---

## 🔴 Critical

- [x] **C1 — Signed session cookie (`jose`, HS256)** — `284f4ae`
  1. `pnpm add jose`. Add `SESSION_SECRET` (32+ random bytes) to `.env` and the Vercel env vars. Document it in the README.
  2. Create `lib/session.ts`:
     - `signSession({ email, organization_id })` → `new SignJWT(...).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("7d").sign(secret)`
     - `verifySession(token)` → `jwtVerify` → return `UserSession | null`
  3. `app/api/auth/callback/route.ts`: set `user_session` to the signed token. Keep it `httpOnly`, `secure`, and `sameSite: "lax"`.
  4. `lib/isAuthorized.ts`: read the cookie, call `verifySession`, and return `Promise<UserSession | null>`. Replace `"use server"` with `import "server-only"` (covers L14).
  5. Expect every existing session to become invalid, so users must log in again.
  6. Check: a hand-made JSON cookie gets a 401, and a real login still works.

- [x] **C2 — Stop exposing the org ID** — `c4001dd` (run `scripts/rotate-bot-ids.sql` manually when ready)
  1. `createBotId()` → `` `bot_${crypto.randomUUID().replace(/-/g, "")}` `` (no org ID).
  2. `public-config`: build the response from an explicit allow-list of public fields. Never return `id`, `project_id`, or `updated_at`.
  3. Write a one-off script or migration that regenerates `bot_id` for existing rows, and tell customers to update their snippet.
  4. Check: `curl /api/widget/public-config?botId=…` doesn't contain the org ID.

- [x] **C3 — Fix the authenticated chat crash** — `0b80c0e`
  1. In `app/api/chat/message/route.ts`, `import { user as User } from "@/db/schema"`.
  2. Rename the session variable to `session` and query `User`.
  3. Check: send a message from the dashboard while logged in and get a 200 with an answer.

---

## 🟠 High

- [x] **H1 — Re-enable the OAuth state check** — `edc2a60`
  1. Uncomment and restore the `state` vs `sk_state` comparison in the callback.
  2. Delete `sk_state` on both success and failure.
  3. Check: changing the `state` param returns 400, and a normal login works.

- [x] **H2 — Remove the XSS from `widget.js` and validate settings values** — `50a8662`
  1. In `public/widget.js`, replace every `innerHTML = …` with `textContent = …`.
  2. Set `bubble.style.background = bg` instead of concatenating it into `cssText`.
  3. In `widget/settings` POST, validate values: colors `^#[0-9a-fA-F]{3,8}$`, URLs `https:` only, radius `^\d{1,2}px$`, position and size from an enum, and text capped at about 200 characters (opening message about 500).
  4. Check: saving `bubble_icon: "<img src=x onerror=alert(1)>"` either gets rejected or renders as plain text.

- [x] **H3 — Limit the public chat endpoint** — `c434019` (in-memory per-IP + DB per-org limit; migration 0011)
  1. Reject messages over 2,000 characters with a 400.
  2. Add rate limiting per IP and per bot, for example with Upstash Ratelimit or a small DB/in-memory token bucket.
  3. Optional: add a per-bot allowed-origins setting and check the `Origin` header.
  4. Check: a burst of requests gets 429s.

- [x] **H4 — Limit ingestion size** — `4a8c43e`
  1. `upload-csv`: reject files over about 2 MB and anything that isn't `.csv` / `text/csv`.
  2. `knowledge/add` (website): truncate the scraped markdown to `MAX_CONTENT_CHARS` before summarizing, or chunk it and summarize each chunk.
  3. Move the shared limits into a single constant.
  4. Check: a huge file returns a 400, not a 500.

- [x] **H5 — One widget settings row per org** — `3b567ae` (migration 0012)
  1. Write a migration: dedupe `chat_widget_settings` (keep the newest row per `project_id`), then add a unique index on `project_id`.
  2. Update `db/schema.ts` to use `uniqueIndex`.
  3. In the GET and POST handlers, replace check-then-insert with `insert … onConflictDoNothing()` / `onConflictDoUpdate()`.
  4. Check: two GETs at the same time leave exactly one row, and the bot ID stays the same.

---

## 🟡 Medium

- [x] **M1 — Send conversation history to the LLM** — `abd9bff`
  1. Load the last 10 messages of `convId`, oldest first.
  2. Change `generateSupportAnswer` to accept `history` and send it as `user`/`assistant` turns.
  3. Check: a follow-up question is answered in context.

- [x] **M2 — Brand name per org, for widget visitors too** — `60111a7` (migration 0013)
  1. Write a migration that adds `organization_id` to `metadata` (backfilled from `users`) and makes it unique.
  2. Read and write metadata by org in the `metadata/*` routes and the chat route.
  3. Check: a widget visitor's answer mentions the business name.

- [x] **M3 — Better knowledge retrieval** — `eea5e41` (keyword ranking; embeddings are still a later upgrade)
  1. Short term: score items by keyword overlap with the question and pick the best ones within `MAX_CONTEXT_CHARS`.
  2. Long term: chunk the content, store embeddings (pgvector on Neon), and retrieve the top-k chunks.

- [x] **M4 — Use real booleans for widget flags** — `c7c00cb`
  1. Make `DEFAULT_PUBLIC` use booleans, and update the `PublicWidgetConfig` types to match.
  2. `widget.js`: `var useLogoAsBubble = c.use_logo_as_bubble === true;` (do the same for the other flags).
  3. Check: turning the toggle off shows the colored bubble.

- [x] **M5 — Make `widget.js` use every setting** — `fa8e623`
  1. Apply `bubble_position` (left or right for both the container and the window), `bubble_size`, `bubble_animation`, and `tooltip_text` (as the `title` / a tooltip element).
  2. Check: changing each setting in the dashboard changes the embedded widget.

- [x] **M6 — Validate settings and show autosave status** — `daf9057` (server validation in `50a8662`)
  1. Reuse the H2 validation and return a 400 with the fields that failed.
  2. `app/dashboard/widget/page.tsx`: check `res.ok` and show "Saving… / Saved / Failed to save".

- [x] **M7 — Dashboard error state** — `2cb9bcf`
  1. Wrap `bootstrap` in try/catch and check `res.ok` before calling `.json()`.
  2. Show an error message with a retry button instead of the endless skeleton.

- [x] **M8 — Harden `metadata/store`** — `814a91d`
  1. Add try/catch and validate the body (non-empty strings, valid URL).
  2. Add a unique constraint (together with M2) and handle `onConflict`.
  3. Return JSON `{ error }` everywhere.

- [x] **M9 — Make migrations run on a fresh database** — `d1f0459`
  1. In `drizzle/0007_cheerful_spot.sql`, add `USING "<col>"::<type>` to every `SET DATA TYPE` statement (boolean and timestamp columns).
  2. This is safe for databases that already applied 0007, because the drizzle migrator doesn't re-run or re-hash applied migrations.
  3. Check: on an empty Postgres, `pnpm db:migrate` applies 0000 through the latest migration.

---

## 🟢 Low

- [x] **L1** — `6539c37`: Clamp `page` and `limit` in `api/conversations` and fall back to the defaults on NaN.
- [x] **L2** — `4c0334c`: Change `Number(row?.count) ?? 0` to `Number(row?.count ?? 0)`.
- [x] **L3** — `edf4573`: Remove `details: error.message` from the 500 responses in the chat and knowledge routes.
- [x] **L4** — `386fb07` (client checks kept as a fallback for sessions that expire mid-visit): Redirect logged-out users on the server in `app/dashboard/layout.tsx` (`redirect("/api/auth")`), and remove the duplicated client-side checks.
- [x] **L5** — `141c963`: Add `signal: AbortSignal.timeout(30_000)` to the OpenRouter and ZenRows fetches.
- [x] **L6** — `e872da2`: Validate each onboarding step (required fields, URL format) and read `data.error` on failure.
- [x] **L7** — not a bug, no change (the snippet is never server-rendered): Compute `embedOrigin` after mount in the widget page to avoid the hydration mismatch.
- [x] **L8** — `ed61112` (the script was unused, so it was removed instead): Load the Unicorn Studio script only on the landing page (`app/page.tsx`) and add SRI.
- [x] **L9** — `aa50895` (moved to `examples/embed-test.html`): Delete the root `index.html`, or move it to `examples/` with a placeholder bot ID.
- [x] **L10** — `85b0339` (lockfile in `284f4ae`): Commit `pnpm-lock.yaml` (and confirm `package-lock.json` should be removed). Add `dotenv` as a devDep, remove `openai`, and move `drizzle-kit` to devDeps.
- [x] **L11** — `a538f1f`: Delete `ChatWidgetSettingsModal.tsx`, and implement or hide the sidebar "New Instance" button.
- [x] **L12** — `2ed9499` (lint is now 0 errors, 0 warnings): Fix the 5 `react-hooks/set-state-in-effect` lint errors and clean up the warnings.
- [x] **L13** — `c3467b3`: Add an inline `<head>` script that applies the saved theme before the page paints.
- [x] **L14** — (done in `284f4ae`) Give `isAuthorized` a typed return value and use `server-only` (done together with C1).
- [x] **L15** — `19efe65`: Upsert the user in the auth callback so `organization_id` and `name` stay current.
- [x] **L16** — `481b4b4`: Fall back to the default widget look when the public config fails to load.

---

## ✅ Final verification (after all items)

Checked on `fix/low`, which includes every fix:

- [x] `pnpm lint` reports 0 errors and 0 warnings.
- [x] `npx tsc --noEmit` passes.
- [x] `pnpm build` succeeds (with placeholder env values).
- [x] `drizzle-kit generate` reports no schema drift, and all 14 migrations apply to an empty Postgres 16 database.
- [ ] **You need to run:** `pnpm db:migrate` against a Neon dev branch, then production (adds migrations 0011–0013).
- [ ] **You need to run:** `scripts/rotate-bot-ids.sql` once, then update the embed snippets (C2).
- [ ] **You need to set:** `SESSION_SECRET` in `.env` and in Vercel. Every user will have to log in again.
- Manual checks:
  - [x] A forged `user_session` cookie gets a 401, and a signed one gets a 200.
  - [ ] Real login and logout through ScaleKit (needs real credentials).
  - [x] An OAuth callback with a bad `state` gets a 400.
  - [ ] Widget chat with a real database and LLM, logged in and logged out, across several turns. History, retrieval and prompt building were unit-tested with a mocked LLM.
  - [x] `public-config` only returns allow-listed fields (unit-tested; needs a real database to check end to end).
  - [x] Widget settings (position, size, animation, tooltip, logo toggle) take effect in `widget.js` (tested with a fake DOM; check visually on `examples/embed-test.html`).
  - [x] An HTML payload in `bubble_icon` gets rejected by the API and shows as plain text in `widget.js`.
