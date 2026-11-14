# Gamdir

Gamdir is a Next.js App Router application for a qualification-first AI annotation contributor network.

## Product behavior

Account creation and both qualification paths are free. There is no referral system, invite reward, or access fee. Dashboard access requires either a score of at least 9/10 on the ten-task assessment or an admin-approved certificate. A failed assessment is locked for 24 hours. The assessment is graded server-side; a per-user database lock enforces cooldown ordering, and the answer key never reaches the client.

Certalyx IDs are sent server-to-server to the existing verification endpoint. A positive registry response is not proof that the ID belongs to the applicant. The applicant must attest ownership; the system permits only one pending certificate per account and applies a 60-second retry limit before contacting the registry. An authorized admin must check the issuer and record an independent note beginning `Identity source:` before separately confirming holder-to-applicant identity. If independent identity cannot be checked, keep the case pending or reject it. Other issuers require manual registry review. Decisions and reviewers are audited.

All 57 pre-seeded task rows are `is_sample = true`. The board labels them as samples and hides example rates. No actual client payloads, live task/submission fulfillment, or payment processor are configured. The admin portal is restricted by `gamdir_profiles.role = 'admin'`; assessment, pending certificate, and payout queues are paginated. The database had one worker profile and no admin profile at inspection; the owner must intentionally designate an admin before the console can be used. No account was promoted automatically.

The payout console manages only manually supplied payout records. It cannot request or send funds. A “Paid” state records a transfer already executed elsewhere with its reference. A trusted finance process and verified work ledger are prerequisites for real payout records.

## Environment

The Vercel project provides `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `GAMDIR_SESSION_SECRET`. Only server routes use the service-role key; never expose it to browser code or logs. Production sessions require the configured session secret, use HMAC validation, HttpOnly cookies, and a 30-day expiry.

## Development

```bash
npm ci
npm run dev
```

## Database

SQL migrations live in `supabase/migrations`. RLS is enabled for the original account, profile, verification, category, task, submission, and payout tables, as well as assessment-attempt history. No public-client policies are added; all database operations use trusted server-side code. Assessment submission, certificate submission, and certificate approval use service-role-only transactional RPCs.

## Deployment

The canonical source is `GoldGain/gamdir` on `main`, connected to the existing Vercel project `gamdir`. Pushes to `main` should trigger its configured deployment. Confirm the deployment state and production URL before treating a change as live.
