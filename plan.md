# Gamdir implementation plan

## Objective and safety constraints

Improve the existing `GoldGain/gamdir` Next.js/Supabase application and keep its Vercel production setup. Preserve the no-fee/no-referral model. Do not manufacture client jobs, rates, worker earnings, country availability, reviews, or claims of legitimacy. Do not put the owner-provided admin address or password in repository files. The custom domain `gamdir.com` is attached to the Gamdir Vercel project; Vercel reports the project-domain record as verified. External DNS propagation and the new-code production deployment still need final confirmation.

## Verified baseline

- Supabase has 57 open task rows; all have `is_sample = true`, and there are zero open non-sample client tasks.
- Existing task data contains no eligible-country field. There is no verified listing data from which to derive a country chooser or safely decide supported countries.
- The database has one worker profile and no admin profile. The intended administrator must register directly through the site with a fresh unique password and confirm account control. Role elevation must occur through an owner-controlled path; no credentials were set or stored.
- The custom site origin is `https://gamdir.com`. Public discovery is limited to the homepage and four substantial information pages; protected routes are noindex and excluded from the sitemap.

## Implemented product behavior

1. **Landing and contributor experience.** A responsive premium dark design uses blue/teal accents, original optimized professional photography, reduced-motion-aware Framer Motion, and factual qualification metrics. The dashboard distinguishes sample briefs from real listings, hides sample rates, shows current availability, and does not imply that tasks or payouts are available.
2. **Qualification.** Thirty synthetic questions cover ten annotation disciplines. Each attempt selects ten stratified items randomly and avoids reusing the immediately prior set. A challenge is persisted to the database, expires after 45 minutes, and can be submitted only once. The server grades against a private Vercel keyset. A score of 9/10 is only `pending_review`; it does not unlock tasks. Failed attempts and admin-rejected passing attempts receive a 24-hour cooldown. A database-serialized admin decision and audit note are required for approval. New submissions fail closed until an administrator is provisioned.
3. **Certificate and administrator workflow.** Certificate verification remains pending until issuer evidence and certificate-holder identity are independently reviewed. The admin portal has restricted, paginated, pending-first assessment and certificate queues plus a manual payout-record ledger. It cannot send money. No account was promoted.
4. **Email authentication.** The application keeps its custom `gamdir_accounts` store and does not invoke Supabase Auth emails. Signup requires a 12–200-character password and confirmed email. Resend and recovery responses are generic. Confirmation tokens expire after 24 hours; reset tokens expire after one hour. Tokens are high-entropy, stored as SHA-256 hashes, single-use, and consumed transactionally. Confirmation GETs validate without consuming; the recipient explicitly confirms to prevent email scanners consuming links. Password reset increments `session_version` atomically to revoke old sessions.
5. **Abuse controls.** Signup, login, resend, recovery, and reset use serialized database rate-limit buckets. Email/token/IP identifiers are HMAC-hashed with `GAMDIR_SESSION_SECRET`; raw addresses, IPs, and tokens are not stored in the rate-limit table. In production, the app accepts only one syntactically valid Vercel `X-Forwarded-For` address and fails closed if it is missing or ambiguous. Account lookups and Resend delivery for signup, resend, and recovery occur in Next.js `after()` callbacks, so generic responses do not await account-specific work or provider latency.
6. **SEO and trust.** Canonical metadata, factual JSON-LD, robots rules, and a sitemap cover five useful public routes. Google and `OAI-SearchBot` may crawl public content; private pages are noindex and omitted. No synthetic reviews or review structured data were added. More than 100 pages are intentionally not created: without unique verified content this would risk thin/doorway pages and cannot guarantee Google indexing, ranking, ChatGPT citation, or a legitimacy judgment.
7. **Data and geography.** Existing sample rows remain unchanged and sample-only. There are no authorized real client payloads, real terms/rates, funded payout workflow, or supported-country codes. A header-only client-task import template and readiness checklist are provided; they are not a live importer.

## Database and secret configuration

The source-controlled migrations `202611140007_randomized_admin_approved_assessment.sql`, `202611140008_gamdir_email_auth.sql`, and `202611140009_gamdir_auth_rate_limits.sql` have been applied additively. RLS is enabled on the assessment, auth-token, and rate-limit tables, with no client policies. Function privileges were verified: the new privileged RPCs are executable by `service_role` and not `anon` or `authenticated`. Security-definer functions use `search_path=pg_catalog, public, pg_temp`.

The user-authorized Resend key and private synthetic assessment keyset are configured as sensitive Vercel variables for Production and Preview. Their values are not in source control or documentation. Existing `GAMDIR_SESSION_SECRET` remains private in Vercel. Email tests do not send actual messages.

## Verification completed

The test suite passes 9/9 tests. `npm run build` completes successfully. A local production-server smoke check returned HTTP 200 for the homepage, signup, login, forgot/resend confirmation, confirmation/reset, robots, and sitemap routes; dashboard, verification, assessment, and admin routes redirect unauthenticated users to login. A production limiter RPC accepted one dedicated synthetic test bucket; that row was deleted immediately afterward. No real account, email, assessment attempt, client-task row, or payout transaction was created during testing.

The new code has not yet been pushed and deployed. Before reporting it as live, push the reviewed commit to `GoldGain/gamdir` main, ensure Vercel finishes a Production deployment, then test `https://gamdir.com`, robots, sitemap, canonical metadata, and protected redirects. Do not submit a real confirmation/reset form or use a real applicant as a deployment test.

## Owner inputs still required

1. Rights-cleared client briefs/assets, actual rates and terms, capacity, QA/rejection rules, submission format, review SLA, and funded payout arrangements. Use [docs/client-task-import-template.csv](./docs/client-task-import-template.csv) and [docs/client-task-readiness.md](./docs/client-task-readiness.md).
2. Exact ISO-3166-1 eligible country codes per real task, and a precise definition of excluded East African countries. Do not add a country selector until those values exist.
3. A confirmed admin account created directly by the owner with a new unique password; then an explicit owner-controlled role elevation.
4. Legal business name, public support contact, truthful terms/privacy policies, and real review text with author permission, before adding public trust claims.

## Source notes

Google cautions against scaled low-value pages and recommends people-first content: [spam policies](https://developers.google.com/search/docs/essentials/spam-policies) and [AI-search guidance](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide). Structured data must reflect visible, accurate facts: [Organization](https://developers.google.com/search/docs/appearance/structured-data/organization) and [review snippets](https://developers.google.com/search/docs/appearance/structured-data/review-snippet). Sitemap inclusion cannot guarantee indexing: [sitemap overview](https://developers.google.com/search/docs/crawling-indexing/sitemaps/overview). OpenAI documents separate ChatGPT Search and training crawlers: [OpenAI bots](https://developers.openai.com/api/docs/bots).

Vercel documents its client IP header and proxy behavior at [request headers](https://vercel.com/docs/headers/request-headers). The implementation trusts only one valid Vercel-supplied address and fails closed if its form is ambiguous. Next.js documents that [`after()`](https://nextjs.org/docs/app/api-reference/functions/after) works in Server Functions and runs after the response; Vercel supports the associated `waitUntil` behavior.
