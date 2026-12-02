# Gamdir

Gamdir is a Next.js App Router application for contributor qualification and annotation practice.

## Product behavior

Account creation and all qualification steps are free. There is no referral system, invite reward, or access fee. New accounts must confirm their email before receiving a session. Email confirmation links expire after 24 hours; password-reset links expire after one hour. Both are single-use and only their SHA-256 token hashes are stored. Confirmation does not consume on a GET, to avoid automated email scanners; the recipient presses a final confirmation button. Reset updates the password and increments a session version atomically, invalidating prior sessions. Password-reset request responses are generic so they do not disclose whether an account exists.

The app uses its custom `gamdir_accounts` store, not Supabase Auth. Auth messages are sent server-to-server through Resend from `Gamdir <noreply@gamdir.com>` with dark/teal Gamdir branding. No Supabase Auth default email flow is used. Rate-limited confirmation resend and password-reset forms are available at `/resend-confirmation` and `/forgot-password`.

After login workers can browse the task marketplace. To open a brief, they must submit a certificate provider, certificate ID, certificate PDF/image, and resume PDF for admin approval. Every provider, including Certalyx, then takes a ten-question multiple-choice assessment. A score of at least 8/10 is automatically approved and immediately unlocks eligible tasks once documents are approved. A score below 8/10 shows Failed and starts a 24-hour retake cooldown. The challenge is randomized, expires after 45 minutes and is bound to the current approved documents. The Certalyx public API supplies a registry signal only and never skips document review or the assessment. The server rechecks the active account and current qualification when opening task details. Private uploads are limited to 2 MiB per file and available only to authorized administrators.

## Assessment key

Assessment prompts and grading keys are separated. The question bank is synthetic public training content; correctness keys must be stored only as the private `GAMDIR_ASSESSMENT_KEYSET` Vercel environment variable for Production and Preview. It is a JSON object mapping each question ID to its existing expected option ID, list of option IDs, or exact transcription. The 27 non-drawing prompts are presented as single-choice scenarios; multi-select keys are represented by combination options. Never place the real keyset in source control, client props, public files, build logs, or this README. Without the configured key, grading fails closed.

## Work, countries, reviews, and payouts

Supabase currently has 57 open task rows, all `is_sample = true`, and zero non-sample listings. The board keeps every row visibly sample-only and hides example rates. No actual client payloads, live task/submission fulfillment, country eligibility list, or payment processor are configured. Do not mark sample rows live or invent job listings, reviews, client relationships, rates, supported countries, or worker earnings. See [docs/client-task-readiness.md](./docs/client-task-readiness.md) and the empty [task-data template](./docs/client-task-import-template.csv) for owner-supplied input requirements.

The admin portal is restricted to active `gamdir_profiles.role = 'admin'` accounts. It is a persistent-sidebar operations console (deep navy/teal, collapsing to a hamburger on mobile) with an overview of total users, pending documents, pending documents, the assessment pass mark and recent read-only assessment outcomes; a verification queue with private certificate and resume previews plus approve/reject-with-reason decisions; searchable user management with ban/reinstate and a throttled "Send reminder" action; a 100+ task library where any brief can be assigned privately to a searched, fully qualified worker; audited manual payout processing; read-only analytics; and the audit log. Every table scrolls horizontally on small screens.

Workers can save encrypted Wise, Bank Account or Airtm destinations and request withdrawals against their available balance. A “Paid” state records a transfer already executed elsewhere with its reference; Gamdir does not send funds. A trusted finance process and verified work ledger are prerequisites for real earnings and transfers.

## Public discovery and domain

`https://gamdir.com` is the canonical origin. `app/robots.ts` permits public Google and OpenAI search crawling, blocks private/API paths, and disallows `GPTBot` training crawls. `app/sitemap.ts` lists only the homepage and four substantial public information pages. Login, signup, dashboard (including `/dashboard/tasks`), assessment, and every admin page are `noindex` and are not in the sitemap. Do not generate 100 low-value location/task doorway pages or fake reviews: sitemap inclusion is not an indexing or ranking guarantee, and page volume cannot guarantee AI citations or legitimacy judgments.

## Environment

Vercel must provide `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GAMDIR_SESSION_SECRET`, `GAMDIR_ASSESSMENT_KEYSET`, `GAMDIR_PAYOUT_ENCRYPTION_KEY`, and `RESEND_API_KEY`. Preserve the payout key across releases to retain access to saved encrypted destinations. Keep every value private and out of source control, browser bundles, and logs. Production sessions require the configured HMAC secret, HttpOnly cookies, a 30-day expiry, and a database session-version check. Resetting a password invalidates all prior sessions.

## Development and testing

```bash
npm ci
npm run dev
npm run test
npm run build
```

Tests cover the 27-item multiple-choice bank, challenge variation, the 8/10 threshold, fail-closed grading with a test-only key, private documents, qualification rules, payout encryption, and authentication. The SQL fixtures in `tests/qualification-bootstrap.sql` and `tests/qualification-flow.sql` are for an isolated local database only; never run them against production. No real applicant, email, or paid transaction is created by the test suite.

## Database and deployment

SQL migrations live in `supabase/migrations`. RLS is enabled for the original account, profile, verification, category, task, submission, and payout tables, as well as assessment attempts, challenge/review records, and email-auth tokens. No public-client policies are added; privileged operations use server-only code and service-role-only transactional RPCs. Token consumption, password reset, assessment state, and document decisions are transactional. Assessment scores are server-graded; scores of 8/10 or higher are recorded as automatically approved in the same transaction that raises Tier 1, while failed attempts receive a 24-hour cooldown. The old assessment-review RPC is disabled.

The canonical source is `GoldGain/gamdir` on `main`, connected to the existing Vercel project `gamdir`. Apply reviewed migrations separately to the existing Supabase project. Automatic Git-triggered deployment has previously been blocked by a Vercel account policy, so verify the actual ready production deployment and live domain rather than assuming a push published it.

## Abuse controls and response behavior

Private task assignment is stored in `gamdir_task_assignments` (one row per task/worker pair, statuses `assigned`, `in_progress`, `submitted`, `completed`, `cancelled`). Workers see only their own rows through `get_gamdir_worker_assignments` on `/dashboard/tasks`; assignment, creation and archiving run through administrator-only RPCs that re-check the caller's role and the worker's qualification inside the database. Transactional email delivery (assignment, reminder, suspension) is sent with Resend from `Gamdir <noreply@gamdir.com>` and recorded in `gamdir_email_events` as `sent`, `failed` or `skipped`; when `RESEND_API_KEY` is absent the record is still saved and the UI reports that email was skipped. Reminders are throttled to one per worker per 10 minutes.

Signup and login use HMAC-hashed per-IP and normalized-email buckets. Signup permits 12 attempts per IP per hour and 3 per email per hour; login permits 50 attempts per IP per 15 minutes and 8 per email per 60 seconds, with a 60-second cooldown, so shared offices, campuses and mobile carriers are not locked out of normal use. Recovery and confirmation resend are limited to 30 per IP and 3 per email per hour. Password-reset submissions are limited to 10 per IP per hour and 4 per token per hour. Database token creation also enforces its per-account cooldown. The limiter stores only HMAC values derived with `GAMDIR_SESSION_SECRET`, not raw email, IP address, or token.

On Vercel, the IP bucket accepts only a single syntactically valid `X-Forwarded-For` address, which Vercel documents as the public client IP and says it overwrites to prevent spoofing. Missing or multi-hop/ambiguous values fail closed in production. See [Vercel request headers](https://vercel.com/docs/headers/request-headers). Account eligibility lookups and email delivery for signup duplicates, password recovery, and confirmation resend are scheduled with Next.js `after()` so the generic response does not wait for account-specific work or Resend. See [Next.js `after()`](https://nextjs.org/docs/app/api-reference/functions/after).


The additional HMAC-bucket test checks email normalization and keeps the raw address out of the stored limiter key. Tests do not create applicant accounts, consume confirmation/reset tokens, send email, or issue payouts.


Vercel reports the `gamdir.com` project-domain record as verified, and the current production alias serves HTTPS successfully.
