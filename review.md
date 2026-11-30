# BubbleMind — Code Review

**Date:** 2026-11-29
**Scope:** The whole repository: API routes, `lib/`, `db/`, dashboard pages, the embeddable widget (`public/widget.js`, `app/widget/embed`, `components/widget/ChatWidget.tsx`).
**Checks run:**
- `npx tsc --noEmit` passes with no errors. It only passes because `isAuthorized()` returns `any`, which hides at least one runtime crash (see C3).
- `npx eslint .` reports 15 problems: 5 errors and 10 warnings.

Findings are ordered from most to least severe. Each one has an ID, which `todos.md` uses too.

---

## 🔴 Critical

### C1 — The session cookie can be forged, so anyone can log in as any organization
- **Where:** `app/api/auth/callback/route.ts:84-97`, `lib/isAuthorized.ts:9-15`
- **Problem:** `user_session` is plain `JSON.stringify({ email, organization_id })`. It is not signed or encrypted, and nothing checks it on the server. `isAuthorized()` simply `JSON.parse`s whatever the browser sends.
- **Impact:** Anyone can set the cookie `user_session={"email":"x","organization_id":"<target org>"}` and get full access to that organization: read every conversation, list or delete knowledge, change widget settings, and use the chat endpoint as the org. Logging out does nothing server-side either.
- **Fix:** Sign the session (HS256 JWT with `jose` and a `SESSION_SECRET`), verify it in `isAuthorized`, and return a typed `UserSession | null`.

### C2 — The organization ID is public, which makes C1 trivial to exploit
- **Where:** `app/api/widget/settings/route.ts:53-55`, `app/api/widget/public-config/route.ts:53-54`, `index.html:12`
- **Problem:** `bot_id` is built as `bot_${organizationId}_${random8}`, so every embed snippet on every customer website contains the org ID. On top of that, `public-config` spreads the whole DB row into its response, including `project_id` (the org ID) and the row `id`.
- **Impact:** An attacker doesn't need to guess anything. They view-source any customer site, read the org ID, and forge the cookie (C1).
- **Fix:** Generate `bot_id` from random data only. Make `public-config` return an explicit allow-list of public display fields. Regenerate existing bot IDs (customers will need to update their snippet).

### C3 — Chat crashes for every logged-in user
- **Where:** `app/api/chat/message/route.ts:98-103`
- **Problem:** Inside the `if (userEmail)` block, `user` is the **session object** returned by `isAuthorized()`. The `user` table from `db/schema` is never imported. `db.select({ id: user.id }).from(user)` passes a plain object to `.from()`, so it throws at runtime. TypeScript doesn't catch it because the session is `any` (L14).
- **Impact:** Any chat request that carries a valid session cookie returns a 500. That covers testing from the dashboard and the widget iframe when it's served from the same origin as the dashboard.
- **Fix:** `import { user as User } from "@/db/schema"`, rename the session variable, and query `User`.

---

## 🟠 High

### H1 — The OAuth `state` check is commented out (login CSRF)
- **Where:** `app/api/auth/callback/route.ts:22-32`
- **Problem:** `/api/auth` sets an `sk_state` cookie, but the callback never compares it with the `state` query param, and never deletes it.
- **Impact:** An attacker can log a victim into the attacker's account (login CSRF). Nothing else protects the OAuth code exchange.
- **Fix:** Restore the check, delete `sk_state` after it's used, and reject the request with 400 on a mismatch.

### H2 — Stored XSS on customer websites through `widget.js`
- **Where:** `public/widget.js:66, 78, 82` (`bubble.innerHTML = c.bubble_icon`), `public/widget.js:71` (`"background:" + bg` concatenated into `cssText`)
- **Problem:** `bubble_icon` and `bubble_color` come from the DB and are injected straight into the **host page's** DOM. `sanitizeBody` in `app/api/widget/settings/route.ts:47-51` only filters field names. It never validates the values.
- **Impact:** A value like `<img src=x onerror=...>` runs JavaScript on every site that embeds the widget. Combined with C1, any attacker can do this to any customer.
- **Fix:** Use `textContent` in `widget.js` and set `style.background` instead of building a CSS string. Validate on the server: colors must match `^#[0-9a-f]{3,8}$`, URLs must be `https:`, and text lengths must be capped.

### H3 — The public chat endpoint has no limits (cost abuse)
- **Where:** `app/api/chat/message/route.ts:29-60`
- **Problem:** Anyone who has a botId (and botIds are public) can call `/api/chat/message` with no rate limit and no cap on message length. Every call writes two DB rows and makes one paid LLM request.
- **Impact:** OpenRouter credits can be drained and the database flooded.
- **Fix:** Cap message length (for example 2,000 characters), add per-IP and per-bot rate limiting, and optionally restrict allowed origins per bot.

### H4 — Content sent to the LLM during ingestion has no size limit
- **Where:** `app/api/knowledge/add/route.ts:66-67` (scraped website), `app/api/knowledge/upload-csv/route.ts:32-40` (CSV file)
- **Problem:** Only the `text` type checks `MAX_CONTENT_CHARS`. Scraped markdown and uploaded files of any size go straight to `summarizeMarkdown`. The upload route doesn't check file size or type, so any file is accepted as "csv".
- **Impact:** A large page or file overflows the model context and returns a 500. It also costs money and stores huge `raw_content` rows.
- **Fix:** Cap the file size, check the MIME type and extension, truncate or chunk the content before summarizing, and apply the same limit to scraped content.

### H5 — Widget settings get duplicate rows, and the bot ID can change
- **Where:** `app/api/widget/settings/route.ts:64-82, 114-140`, `db/schema.ts:118`
- **Problem:** The route checks for a row and then inserts one, with no unique constraint on `chat_widget_settings.project_id`. Two GETs at the same time each insert a row with a different `bot_id`. React StrictMode's double effect in development does exactly this, and so do two open tabs. `existing[0]` has no `ORDER BY`, so the row it returns can change.
- **Impact:** The bot ID shown in the dashboard can change, which breaks embed snippets customers have already deployed. Settings get saved to one row but read from another.
- **Fix:** Add a unique index on `project_id` with a migration (dedupe existing rows first), then use `insert … onConflictDoNothing()` / `onConflictDoUpdate()`.

---

## 🟡 Medium

### M1 — The LLM never sees the conversation history
- **Where:** `app/api/chat/message/route.ts:134-138`, `lib/openAI.ts:120-150`
- **Problem:** Only the latest message goes to the model. Earlier messages are stored but never sent.
- **Impact:** Follow-up questions ("and how much does that cost?") lose their context, so multi-turn chat is effectively broken.
- **Fix:** Load the last N messages of the conversation and pass them as `user`/`assistant` turns.

### M2 — Widget visitors never get the brand name, and metadata is stored per user instead of per org
- **Where:** `app/api/chat/message/route.ts:97-113`, `db/schema.ts:26-37`
- **Problem:** `brandName` is only looked up when the caller is logged in. Real widget visitors always get a generic answer. Metadata is keyed by `user_id`, so a second member of the same org has to onboard again, and the org's brand depends on which user is asking.
- **Fix:** Key metadata by `organization_id` (with a migration), and look it up by org in the chat route.

### M3 — Knowledge retrieval is naive and drops sources silently
- **Where:** `app/api/chat/message/route.ts:115-132`
- **Problem:** The route takes the 20 newest knowledge items and cuts them to 8,000 characters. Older sources are never used, and relevance to the question is ignored.
- **Fix:** At minimum, rank items by keyword overlap with the question. Ideally, store embeddings and retrieve the top-k chunks.

### M4 — "Use logo as bubble" can never be turned off
- **Where:** `public/widget.js:55`, `app/api/widget/public-config/route.ts:6-24`, `@types/types.d.ts:23-41`
- **Problem:** `widget.js` checks `c.use_logo_as_bubble !== "false"` (a string), but the DB column is a boolean, so `false !== "false"` is always `true`. The defaults in public-config use the strings `"true"`, while the DB returns real booleans. The types are inconsistent throughout.
- **Fix:** Use real booleans everywhere: the defaults, the `PublicWidgetConfig` type, and a strict `=== true` / `=== false` in `widget.js`.

### M5 — Several widget settings have no effect on the embedded widget
- **Where:** `public/widget.js:96-166`
- **Problem:** `bubble_position`, `bubble_size`, `bubble_animation`, and `tooltip_text` can be configured in the dashboard but are never read. The bubble is always bottom-right and a fixed size.
- **Fix:** Apply these values in `widget.js`. The position should drive both the container's and the window's `left`/`right`.

### M6 — Widget settings values aren't validated, and autosave fails silently
- **Where:** `app/api/widget/settings/route.ts:111-130`, `app/dashboard/widget/page.tsx:119-129`
- **Problem:** Values of the wrong type (for example a string sent to a boolean column) cause a DB error and a 500. The dashboard autosave ignores `res.ok` and swallows errors, so the user thinks the settings were saved.
- **Fix:** Validate each field's type and format on the server and return 400 with details. In the UI, show a "Saved" or "Failed to save" status.

### M7 — The dashboard stays on the loading skeleton forever if an API call fails
- **Where:** `app/dashboard/page.tsx:39-43`
- **Problem:** `metaResponse.json()` is called without checking `res.ok`. On a 500, `/api/metadata/fetch` returns plain text, so `.json()` throws. There is no try/catch, so `isMetaDataAvailable` stays `null` and the skeleton never goes away.
- **Fix:** Check `res.ok`, wrap the call in try/catch, and show an error state with a retry button.

### M8 — `metadata/store` has no error handling and allows duplicates
- **Where:** `app/api/metadata/store/route.ts`
- **Problem:** There is no try/catch, so invalid JSON or a DB error becomes an unhandled 500. The route checks for a row and then inserts one, with no unique `user_id` (or org) constraint, so a double submit can create two rows.
- **Fix:** Add try/catch, a unique constraint, and `onConflict` handling. Return JSON errors in the same `{ error }` shape the client expects.

### M9 — Migrations can't be applied to a fresh database
*(Found while verifying H5.)*
- **Where:** `drizzle/0007_cheerful_spot.sql`
- **Problem:** The migration changes text columns to `boolean` and `timestamp` without a `USING` clause. Postgres refuses with `column "bubble_animation" cannot be cast automatically to type boolean`, so `pnpm db:migrate` on an empty database stops at 0007. The existing database was probably created with `db:push`.
- **Impact:** You can't create a new environment (staging, a teammate, CI) from the migrations.
- **Fix:** Add `USING "<col>"::<type>` to each `SET DATA TYPE` statement in 0007.

---

## 🟢 Low

### L1 — The conversations list returns a 500 for bad pagination params
- **Where:** `app/api/conversations/route.ts:18-23`
- **Problem:** `?limit=abc` gives `NaN`, and `limit=0` or a negative number passes straight to SQL, which returns an error.
- **Fix:** Fall back to the default when the value is NaN and clamp it to `[1, MAX_PAGE_SIZE]`.

### L2 — The `?? 0` fallback for the conversation count never applies
- **Where:** `app/api/conversations/count/route.ts:19`
- **Problem:** `Number(row?.count) ?? 0` never falls back, because `NaN` isn't nullish.
- **Fix:** `Number(row?.count ?? 0)` or `row?.count ?? 0`.

### L3 — Internal error messages are sent to clients
- **Where:** `app/api/chat/message/route.ts:150-153`, `app/api/knowledge/add/route.ts:126-129`, `app/api/knowledge/fetch/route.ts:24-27`, `app/api/knowledge/upload-csv/route.ts:56-59`
- **Problem:** `details: error.message` can expose DB or provider internals. The chat route is public.
- **Fix:** Log the details on the server and return only a generic message.

### L4 — Dashboard routes are only protected on the client
- **Where:** `app/dashboard/layout.tsx:16-25`, `app/dashboard/knowledge/page.tsx`
- **Problem:** When the user is logged out, the layout still renders the page. Each page redirects on the client, and the knowledge page doesn't redirect at all, so it just shows an empty list.
- **Fix:** Redirect in the server layout (`redirect("/api/auth")`) or in Next middleware/proxy.

### L5 — External API calls have no timeouts
- **Where:** `lib/openAI.ts:17-24`, `app/api/knowledge/add/route.ts:53-55`
- **Problem:** If OpenRouter or ZenRows hangs, the request hangs until the platform times out.
- **Fix:** Pass `signal: AbortSignal.timeout(30_000)`.

### L6 — The onboarding form doesn't validate input and shows the wrong error
- **Where:** `components/dashboard/initialform.tsx:44-71`
- **Problem:** Fields can be empty and the URL is never validated, so the user only learns at the last step. The form reads `data.message`, but the API sends `error` or plain text, so the user always sees the generic message.
- **Fix:** Validate each step and read `data.error`.

### L7 — Hydration mismatch in the embed snippet — ⚪ not a bug (verified)
> **Update:** On checking, the page always renders the loading skeleton on the server, and the snippet only renders on the client after data loads. The server HTML contains no snippet, so no mismatch can happen. No change was made.
- **Where:** `app/dashboard/widget/page.tsx:72-74`
- **Problem:** `window.location.origin` is read inside the `useState` initializer. The server renders `https://your-domain.com` but the client renders the real origin, which causes a hydration warning.
- **Fix:** Set the origin in an effect, or use `useSyncExternalStore`.

### L8 — A third-party script loads on every page without integrity checks
- **Where:** `app/layout.tsx:32-38`
- **Problem:** The Unicorn Studio script is loaded from jsdelivr on every route, including the dashboard and the widget iframe, with no SRI. It's only needed on the landing page.
- **Fix:** Load it only on the landing page and add an `integrity` attribute.

### L9 — A stray `index.html` test file is in the repo
- **Where:** `index.html`
- **Problem:** It's a test page containing a real bot ID (and therefore an org ID, see C2).
- **Fix:** Delete it, or move it to an ignored `examples/` folder with a placeholder ID.

### L10 — Dependency and lockfile problems
- **Where:** `package.json`, `drizzle.config.ts:1`
- **Problems:** `dotenv` is imported but not declared. `openai` is declared but never used. `drizzle-kit` is in `dependencies` instead of `devDependencies`. `package-lock.json` is deleted while `pnpm-lock.yaml` is untracked, so the repo has no committed lockfile.
- **Fix:** Pick pnpm, commit `pnpm-lock.yaml`, and fix the dependency lists.

### L11 — Dead and non-working UI
- **Where:** `components/dashboard/widget/ChatWidgetSettingsModal.tsx` (never imported), `components/dashboard/sidebar.tsx:69-81` ("New Instance ⌘N" button has no handler)
- **Fix:** Remove the modal, and implement or hide the button.

### L12 — ESLint errors (`react-hooks/set-state-in-effect`)
- **Where:** `lib/theme.tsx:23`, `components/widget/ChatWidget.tsx:50`, `components/dashboard/KNOWLEDGE/addKnowledgeModal.tsx:49`, `app/dashboard/conversations/page.tsx:89`, and one more. There are also `<img>` warnings and unused variables.
- **Fix:** Derive the state (for example, the initial messages come from props; use a lazy `useState` for the theme; use a `key` to reset the modal tab) instead of syncing it in effects.

### L13 — The page flashes the wrong theme on load
- **Where:** `lib/theme.tsx:20-25`
- **Problem:** The saved theme is only applied after hydration, so light-mode users briefly see the dark theme.
- **Fix:** Add a tiny inline script in `<head>` that sets the `dark` class before the page paints.

### L14 — `isAuthorized()` has no return type
- **Where:** `lib/isAuthorized.ts`
- **Problem:** It returns `any`, which is why the compiler missed C3. It also has `"use server"`, which turns it into a server action that clients can call.
- **Fix:** Return `Promise<UserSession | null>` and replace `"use server"` with `import "server-only"`. This is solved together with C1.

### L15 — The stored user's organization is never updated
- **Where:** `app/api/auth/callback/route.ts:66-79`
- **Problem:** On a later login, if the token's org has changed, the DB row keeps the old `organization_id` while the cookie uses the new one.
- **Fix:** Upsert the user (`onConflictDoUpdate` on email) with the current org and name.

### L16 — The widget shows the loading skeleton forever if its config fails
*(Found while verifying L12.)*
- **Where:** `app/widget/embed/page.tsx:102-108`
- **Problem:** If `/api/widget/public-config` returns an error or the network fails, `config` stays `null`, so the page never leaves its loading state.
- **Fix:** Fall back to the default widget look.

---

## Summary

| Severity | Count | IDs |
|---|---|---|
| 🔴 Critical | 3 | C1–C3 |
| 🟠 High | 5 | H1–H5 |
| 🟡 Medium | 9 | M1–M9 |
| 🟢 Low | 16 | L1–L16 (L7 turned out not to be a bug) |
| **Total** | **33** | |

**Fix first:** C1, C2 and H2 together let anyone take over any organization and inject scripts into its customers' websites. C3 means chat is broken for every logged-in user.
