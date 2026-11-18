# Gamdir implementation plan

## Objective and safety constraints

Improve the existing `GoldGain/gamdir` Next.js/Supabase application while preserving the no-fee/no-referral model. Do not manufacture client tasks, rates, worker earnings, country eligibility, reviews, client relationships, or claims of legitimacy. Do not put an owner-provided password or secret in repository docs. Custom email/password sessions remain the identity boundary; every protected server action must resolve the account status and role from the database, not from user-controlled form data.

## Verified current state

- The profile for `martinmakau123@gmail.com` is currently `role='admin'`, email verified, `tier_level=0`, and has a `$0.00` wallet. The role grant is correct. The dashboard issue is caused by login routing tier-0 accounts to `/dashboard/verify` and the dashboard redirecting them there; admin accounts must bypass worker qualification and be sent to `/admin`.
- The live database has four accounts, zero recorded completed submissions, zero pending/approved payout records, zero paid-out dollars, and zero open task submissions.
- The current task table has 57 open records whose `is_sample` flag is `false`. The inspected titles/descriptions are generic synthetic exercise briefs and the project has no client provenance/source field or evidence of authorized client briefs. Restore these records to `is_sample=true`; do not market them as client work. The database was previously verified with all existing 57 tasks as samples, so this also restores the stated invariant.
- There is no active task-submission/QA/earnings pipeline. A contributor cannot request a withdrawal until a positive wallet balance has been funded by a real, verified earnings process. Saving a payout method does not create or guarantee earnings.
- Public pages, domain, SEO/crawler policy, randomized assessment, custom email authentication, and certificate/assessment review queues are already implemented. Keep the dark Gamdir / electric-blue / teal design and existing canonical/crawler behavior.

## Requested expansion and design decisions

1. **Admin access and user management.** Route an authenticated admin directly to `/admin` regardless of contributor tier. Add an account `active`/`banned` state. Banning must increment `session_version`, be checked at login and on every session resolution, and thereby revoke existing sessions and block protected task/assessment/payout operations. Record actor, prior/new status, reason, and timestamp. Prevent a user from banning themselves or another admin; provide an admin-only unban path. Add paginated metrics and user rows with name only when an approved certificate holder name is available (otherwise say “Not provided”), email, latest certificate ID if submitted, latest assessment score, wallet balance, and account status.
2. **Analytics and reviews.** Show total accounts, completed submissions, active payout requests, and total paid out. Count submissions only in completed/approved states. Keep the existing pending-first randomized-assessment review queue, certificate holder/issuer checks, and audit notes.
3. **Payout preferences.** Add `gamdir_payout_methods` with `id`, `user_id`, `method_type` (`Wise`, `Bank`, or `Airtm`), encrypted JSONB `details`, and timestamps. Enable RLS with no `anon`/`authenticated` policies; custom-auth server actions check the session and own-user ID. Encrypt sensitive details using AES-256-GCM under a dedicated server-only `GAMDIR_PAYOUT_ENCRYPTION_KEY`; do not store raw bank/email details or log them. The form asks Wise email + full account name; bank name + account number + account name + branch/SWIFT; or Airtm email.
4. **Manual withdrawal requests.** A request requires an active qualified account, a saved payout method, and a positive amount within wallet balance less all pending/approved requests. The server-only payout-summary RPC supplies exact wallet/reserved/available amounts independent of the visible 20-row history window. Snapshot the encrypted destination on the request so editing a future method cannot change a queued transfer. Admin transitions are `pending -> approved/rejected` and `approved -> paid/rejected`; rejection/approval requires an audit note, and `paid` requires a reference for a transfer the admin already completed outside Gamdir. The `paid` RPC atomically decrements the worker wallet exactly once and writes an event. There is no automatic money movement.
5. **Database security.** All new tables have RLS enabled, no public policies, and service-role-only RPC execution. Security-definer functions use a fixed `pg_catalog, public, pg_temp` search path and independently verify the supplied admin ID's role. Existing 8-table RLS lockdown and service-role Supabase client remain in place.
6. **Truthful listing state.** Keep synthetic briefs sample-only until individually sourced, authorized client work, exact terms/rates, eligible country codes, and a real task/QA/earnings process are provided. Do not invent country options, reviews, or income.

## Project structure

- `app/admin/page.tsx` renders analytics, paginated user management, qualification review, and manual payout-request queues; `app/admin/actions.ts` validates administrator actions and calls protected RPCs.
- `app/dashboard/page.tsx` exposes contributor navigation; `app/dashboard/payouts/page.tsx` and `actions.ts` provide own-account payout settings, balance-aware requests, and history.
- `components/payout-method-form.tsx` handles the selected Wise/Bank/Airtm fields; `lib/payout-crypto.ts` encrypts/decrypts payout details server-side; `lib/currency.ts` formats USD values; `lib/session.ts` enforces active-account/version checks; `lib/admin.ts` enforces admin role.
- `supabase/migrations/` contains additive schema, RLS, audit tables, and narrowly scoped status/metrics/user/payout/summary RPCs.
- Existing public routes, `app/robots.ts`, `app/sitemap.ts`, and metadata remain the source of truth for public discovery; private routes stay noindex and off the sitemap.

## Release and verification facts

The existing production release is `1e5f061` on `GoldGain/gamdir` main (the previous production record points to `79a1476` and an earlier Vercel deployment). Automatic Git-triggered Vercel deployment was previously blocked by account policy, so the current release process may need an explicit authenticated Vercel deployment. The production login password is not used or stored for testing. Do not request a real payout, create a user balance, send a transfer, or claim an end-to-end account login unless independently completed and authorized.

## Research references

- Google cautions against scaled low-value pages and recommends people-first content: [spam policies](https://developers.google.com/search/docs/essentials/spam-policies) and [AI-search guidance](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide).
- Structured data must be visible and accurate: [Organization](https://developers.google.com/search/docs/appearance/structured-data/organization) and [review snippets](https://developers.google.com/search/docs/appearance/structured-data/review-snippet).
- A sitemap is discovery support, not an indexing guarantee: [Google sitemap overview](https://developers.google.com/search/docs/crawling-indexing/sitemaps/overview). OpenAI documents separate ChatGPT Search and training crawlers: [OpenAI bots](https://developers.openai.com/api/docs/bots).
- Vercel documents its client-IP header and proxy behavior at [request headers](https://vercel.com/docs/headers/request-headers); [MDN’s X-Forwarded-For security notes](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/X-Forwarded-For) caution against trusting arbitrary proxy chains.

## November 2026 qualification and UX overhaul
Continue the existing Next.js, Vercel and Supabase application rather than replacing it. Use the established dark, blue/teal enterprise visual identity and consolidate worker and admin navigation into responsive, mobile-first layouts; tables must scroll horizontally. Keep public pages and sign-in consistent with the new sequential process. Do not fabricate live work, payment, or employment promises.

Workers may browse the 57 unpaid practice briefs after login. Opening a task requires document submission and administrator document approval, followed by a ten-question multiple-choice AI-annotation assessment with an 8/10 passing threshold and a separate administrator assessment approval. Certalyx registry validity is an issuer signal, never a substitute for either human document approval or the assessment. Store uploaded PDFs/images privately; enforce transitions server-side and in privileged transactional functions rather than relying on navigation. Preserve existing security and audit protections, and carefully handle already-open legacy challenges and existing user records.

The worker area exposes Dashboard, Task Marketplace, My Profile and Payouts. Continue existing encrypted Wise, bank, and Airtm payout preferences and the audited manual payout flow; marking a request paid records an externally completed transfer rather than initiating one. The admin area has Overview, User Management, Verification Queue (documents and assessment), Task Management and Payout Requests; account bans revoke and block active sessions. The existing Vercel production project and connected GoldGain/gamdir repository remain canonical. Database changes must be additive and reviewed before application to the shared production Supabase project.

## November 2026 workspace expansion

Extend the authenticated worker area into a truthful multi-page workspace without adding unsupported business claims. Use the existing dark enterprise visual language and session/qualification helpers. Add Overview, Marketplace, Qualification, Learning, Activity, Profile, Payouts and Settings navigation with a responsive mobile menu. Derive activity, queue status, qualification progress, task counts and payout history only from existing records; never fabricate notifications, earnings, clients, reviews or completion claims. Keep task detail authorization server-side on every open and preserve the strict document-first assessment flow.

Extend the admin area with a dedicated analytics page and read-only audit center, while preserving the existing overview queues and transactional actions. Every admin route calls `requireAdmin`; analytics and audit data are derived from existing metrics, review, account-status and payout-event records. Make queue health, failure states, pagination, actor/target context and mobile horizontal scrolling clear. Keep sensitive payout details limited to the already-authorized decrypted destination view.

The route manifest at `public/manus-routes.json` is synchronized with the new page routes. Validation uses the repository's tests, TypeScript/build checks, local synthetic SQL fixtures only, and live unauthenticated route smoke checks. Do not create production records or use an owner password.
