# Gamdir implementation plan

## Objective and safety constraints

Improve the existing `GoldGain/gamdir` Next.js/Supabase application while preserving the no-fee/no-referral model. Do not manufacture client tasks, rates, worker earnings, country eligibility, reviews, client relationships, or claims of legitimacy. Do not place the owner-provided admin address or password in repository docs.

## Verified baseline and remaining owner inputs

Supabase has 57 open task rows; every row is `is_sample=true`, with zero open non-sample client tasks. The schema has no task country-eligibility data. No rights-cleared client assets/briefs, real terms/rates, live submission/QA process, or funded payout workflow were provided. The included [client-task CSV template](./docs/client-task-import-template.csv) and [readiness checklist](./docs/client-task-readiness.md) define what is needed; they do not constitute a live importer.

There is one worker profile and no admin profile. No account was promoted. The intended administrator must register directly through the site using a new unique password, confirm control, then receive role elevation through an owner-controlled secure path. Exact administrator details and passwords are omitted from the repo.

Do not show a country selector until real task listings provide exact ISO-3166-1 eligibility codes and the owner confirms the intended exclusion set for “East Africa.” Do not generate synthetic testimonials/ratings or claim ChatGPT/Google endorsement. Avoid 100 thin task/location pages; publish additional pages only when each has verified, distinct value.

## Implemented product behavior

1. **Landing and contributor experience.** The responsive premium dark site uses electric-blue/teal accents, original optimized professional photography, reduced-motion-aware Framer Motion, and factual qualification metrics. The dashboard distinguishes samples from live tasks, hides sample rates, reports actual availability, and makes no earning/work guarantee.
2. **Randomized qualification.** A 30-question synthetic bank covers ten annotation disciplines. Each attempt selects ten questions stratified across disciplines, excludes items from the immediately prior attempt, and persists a 45-minute one-time challenge. Server-side grading requires 9/10. Passing places the attempt in `pending_review`; it cannot unlock work until an administrator approves it. Fails and admin rejections trigger a 24-hour cooldown. The database serializes start, submit, and review operations. New submissions remain blocked while no admin exists.
3. **Certificate and admin workflow.** Certificate claims require issuer evidence and independent confirmation that the certificate holder matches the applicant. The protected admin portal provides paginated, pending-first assessment and certificate review queues and a manual payout-record ledger. It records transfers already made elsewhere; it does not send money.
4. **Email authentication.** Gamdir keeps its custom account table, not Supabase Auth. Signup requires a confirmed email and a 12–200-character password. Confirmation links expire after 24 hours; reset links after one hour. High-entropy tokens are stored as SHA-256 hashes and consumed once in a transaction. Confirmation GETs validate without consuming; the recipient explicitly confirms to prevent email scanners from using tokens. Password reset atomically increments session version to revoke existing sessions. Recovery/resend results are generic.
5. **Abuse controls.** Signup, login, resend, recovery, and reset use serialized database rate-limit buckets. Email/token/IP identifiers are HMAC-hashed using the session secret; raw values are not stored in the limiter. Production trusts only a single valid Vercel `X-Forwarded-For` address and fails closed on missing or ambiguous input. Account lookups and Resend delivery for signup duplicates, recovery, and confirmation resend run with Next.js `after()` so generic responses do not wait for account-specific work or provider latency.
6. **SEO and trust.** The canonical domain, truthful metadata/JSON-LD, robots policy, and sitemap cover the homepage and four substantive public guides. Google and `OAI-SearchBot` may crawl public content; operational routes are noindex and excluded from the sitemap. `GPTBot` remains disallowed for training. Page count, indexing, rank, AI citation, and legitimacy judgments cannot be guaranteed; no false review markup or testimonials were added.

## Database and Vercel configuration

Migrations `202611140007_randomized_admin_approved_assessment.sql`, `202611140008_gamdir_email_auth.sql`, and `202611140009_gamdir_auth_rate_limits.sql` were applied additively. RLS is enabled on assessment, auth-token, and rate-limit tables with no client policies. Privileged RPCs were verified as executable only by `service_role` and not by `anon` or `authenticated`. Security-definer functions use a fixed `pg_catalog, public, pg_temp` search path.

The user-authorized Resend API key and private synthetic grading keyset are configured as sensitive Vercel variables for Production and Preview. Their values are not in source control or documentation. No live mail was sent during testing.

## Verification and live release

Nine unit tests pass; `npm run build` passes. Local production smoke checks returned HTTP 200 for public auth, guidance, SEO, and crawler routes, with protected routes redirecting to login. The live-production smoke test checked both `https://gamdir.com` and the deployment hostname: all 13 public routes returned 200; `/dashboard`, `/dashboard/verify`, `/dashboard/assessment`, and `/admin` returned 307 to login. The sitemap contains exactly five public URLs and no private routes. The homepage canonical is `https://gamdir.com`; login/signup/reset pages report `noindex, nofollow`; robots allows Google/OAI-SearchBot and disallows GPTBot.

Commit `79a1476` is pushed to `GoldGain/gamdir` main. Vercel production deployment `dpl_FyKmhqs3bqWAgFh4kwdh9HxD4viu` is `Ready`, with `gamdir.com` and `gamdir.vercel.app` aliases. Vercel reports the custom domain as verified; live HTTPS checks succeeded. The automatic Git-triggered deployment is currently blocked before build by a Vercel account-configuration policy; this release was built directly through the authorized project connection. Future commits may need direct deployment or an owner-side Vercel policy fix.

A production rate-limit RPC accepted one dedicated synthetic test bucket, which was immediately deleted. Tests did not create accounts, send emails, consume reset/confirmation tokens, create tasks, or issue payouts. Email delivery and administrator approval still need owner-provided test mailbox/admin access for true end-to-end testing.

## Research references

Google cautions against scaled low-value pages and recommends people-first content: [spam policies](https://developers.google.com/search/docs/essentials/spam-policies) and [AI-search guidance](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide). Structured data must be visible and accurate: [Organization](https://developers.google.com/search/docs/appearance/structured-data/organization) and [review snippets](https://developers.google.com/search/docs/appearance/structured-data/review-snippet). A sitemap is discovery support, not an indexing guarantee: [Google sitemap overview](https://developers.google.com/search/docs/crawling-indexing/sitemaps/overview). OpenAI documents separate ChatGPT Search and training crawlers: [OpenAI bots](https://developers.openai.com/api/docs/bots).

Vercel documents its client-IP header and proxy behavior at [request headers](https://vercel.com/docs/headers/request-headers); the implementation trusts only one valid Vercel-supplied IP and fails closed otherwise. [MDN’s X-Forwarded-For security notes](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/X-Forwarded-For) caution against trusting arbitrary proxy chains. [Next.js `after()`](https://nextjs.org/docs/app/api-reference/functions/after) runs after responses and is supported in Server Functions; Vercel supplies the corresponding `waitUntil` behavior.
