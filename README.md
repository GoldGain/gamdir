# Gamdir

Gamdir is a Next.js App Router application for contributor qualification and annotation practice.

## Product behavior

Account creation and both qualification paths are free. There is no referral system, invite reward, or access fee. New accounts must confirm their email before receiving a session. Email confirmation links expire after 24 hours; password-reset links expire after one hour. Both are single-use and only their SHA-256 token hashes are stored. Confirmation does not consume on a GET, to avoid automated email scanners; the recipient presses a final confirmation button. Reset updates the password and increments a session version atomically, invalidating prior sessions. Password-reset request responses are generic so they do not disclose whether an account exists.

The app uses its custom `gamdir_accounts` store, not Supabase Auth. Auth messages are sent server-to-server through Resend from `Gamdir <noreply@gamdir.com>` with dark/teal Gamdir branding. No Supabase Auth default email flow is used. Rate-limited confirmation resend and password-reset forms are available at `/resend-confirmation` and `/forgot-password`.

A certificate must be issuer-checked and its holder independently confirmed by an authorized admin. An assessment challenge contains 10 randomized tasks selected from 30 synthetic prompts in ten annotation disciplines; it expires after 45 minutes and cannot reuse an item from the immediately preceding round. The score is evaluated server-side. A score of at least 9/10 enters `pending_review`; it never unlocks the board automatically. An authorized admin must approve it with an audit note. Failed attempts and admin-rejected passing attempts receive a 24-hour lockout. Qualification submissions are disabled while no admin reviewer is available.

## Assessment key

Assessment prompts and grading keys are separated. The question bank is synthetic public training content; correctness keys must be stored only as the private `GAMDIR_ASSESSMENT_KEYSET` Vercel environment variable for Production and Preview. It is a JSON object mapping every question ID in `lib/assessment.ts` to its expected value (option ID, list of option IDs, exact string, or `{x,y,width,height}` percentages for box tasks). Never place the real keyset in source control, client props, public files, build logs, or this README. Without the configured key, grading fails closed.

## Work, countries, reviews, and payouts

Supabase currently has 57 open task rows, all `is_sample = true`, and zero non-sample listings. The board keeps every row visibly sample-only and hides example rates. No actual client payloads, live task/submission fulfillment, country eligibility list, or payment processor are configured. Do not mark sample rows live or invent job listings, reviews, client relationships, rates, supported countries, or worker earnings. See [docs/client-task-readiness.md](./docs/client-task-readiness.md) and the empty [task-data template](./docs/client-task-import-template.csv) for owner-supplied input requirements.

The admin portal is restricted by `gamdir_profiles.role = 'admin'` and contains paginated, pending-first assessment and credential review queues. The database has one worker profile and no admin profile at inspection; no account was promoted. The requested admin email has no Gamdir account yet. The owner must register that email with a new, unique password outside chat and then confirm before its role is elevated. Do not reuse a password posted in the conversation.

The payout console manages only manually supplied payout records. It cannot request or send funds. A “Paid” state records a transfer already executed elsewhere with its reference. A trusted finance process and verified work ledger are prerequisites for real payout records.

## Public discovery and domain

`https://gamdir.com` is the canonical origin. `app/robots.ts` permits public Google and OpenAI search crawling, blocks private/API paths, and disallows `GPTBot` training crawls. `app/sitemap.ts` lists only the homepage and four substantial public information pages. Login, signup, dashboard, assessment, and admin pages are `noindex` and are not in the sitemap. Do not generate 100 low-value location/task doorway pages or fake reviews: sitemap inclusion is not an indexing or ranking guarantee, and page volume cannot guarantee AI citations or legitimacy judgments.

## Environment

Vercel must provide `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GAMDIR_SESSION_SECRET`, `GAMDIR_ASSESSMENT_KEYSET`, and `RESEND_API_KEY`. Keep every value private and out of source control, browser bundles, and logs. Production sessions require the configured HMAC secret, HttpOnly cookies, a 30-day expiry, and a database session-version check. Resetting a password invalidates all prior sessions.

## Development and testing

```bash
npm ci
npm run dev
npm run test
npm run build
```

The tests check the 30-item bank, per-discipline question coverage, immediate-repeat prevention, variation across forms, fail-closed grading with a test-only fake key, email-token shape and hashing, exact absolute email links, expiry copy, and Gamdir-only email branding. No real applicant, email, or paid transaction is created by the test suite.

## Database and deployment

SQL migrations live in `supabase/migrations`. RLS is enabled for the original account, profile, verification, category, task, submission, and payout tables, as well as assessment attempts, challenge/review records, and email-auth tokens. No public-client policies are added; privileged operations use server-only code and service-role-only transactional RPCs. Token consumption, password reset, assessment state, and administrator decisions are transactional. The legacy assessment RPC is neutralized so older deployments cannot unlock on a raw score.

The canonical source is `GoldGain/gamdir` on `main`, connected to the existing Vercel project `gamdir`. Commit `79a1476` is deployed as Ready production deployment `dpl_FyKmhqs3bqWAgFh4kwdh9HxD4viu`; `gamdir.com` and `gamdir.vercel.app` are aliases and passed live route checks. The Git-triggered deployment is currently blocked by a Vercel account-configuration policy, so future changes may require a direct deployment or an owner-side policy fix.


## Abuse controls and response behavior

Signup and login use HMAC-hashed per-IP and normalized-email buckets. Signup permits 12 attempts per IP per hour and 3 per email per hour; login permits 60 per IP and 8 per email in 15 minutes. Recovery and confirmation resend are limited to 30 per IP and 3 per email per hour. Password-reset submissions are limited to 10 per IP per hour and 4 per token per hour. Database token creation also enforces its per-account cooldown. The limiter stores only HMAC values derived with `GAMDIR_SESSION_SECRET`, not raw email, IP address, or token.

On Vercel, the IP bucket accepts only a single syntactically valid `X-Forwarded-For` address, which Vercel documents as the public client IP and says it overwrites to prevent spoofing. Missing or multi-hop/ambiguous values fail closed in production. See [Vercel request headers](https://vercel.com/docs/headers/request-headers). Account eligibility lookups and email delivery for signup duplicates, password recovery, and confirmation resend are scheduled with Next.js `after()` so the generic response does not wait for account-specific work or Resend. See [Next.js `after()`](https://nextjs.org/docs/app/api-reference/functions/after).


The additional HMAC-bucket test checks email normalization and keeps the raw address out of the stored limiter key. Tests do not create applicant accounts, consume confirmation/reset tokens, send email, or issue payouts.


Vercel reports the `gamdir.com` project-domain record as verified, and the current production alias serves HTTPS successfully.


## Verified release

Commit `79a1476` is deployed to Production and Ready as `dpl_FyKmhqs3bqWAgFh4kwdh9HxD4viu`. Live smoke checks passed on both `https://gamdir.com` and the deployment hostname: public routes, robots, and sitemap returned 200; dashboard, verification, assessment, and admin routes redirected unauthenticated users to login. The custom domain serves HTTPS. Vercel's automatic Git-triggered deployment is blocked by an account-configuration policy; this release was deployed through the authorized Vercel project connection.
