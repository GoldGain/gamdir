# Gamdir implementation plan

## Goal and existing project

Upgrade the existing Next.js App Router application in `GoldGain/gamdir` in place. Preserve the connected Supabase database and Vercel project; use the existing server-side Supabase service-role pattern, hardened custom sessions, and role field rather than replacing authentication or adding a new payment processor.

## Product behavior and security

Account creation and both qualification paths are free. The product states no referral program, invite rewards, access charges, or hidden fees. The 10-item assessment is graded server-side; nine correct answers pass. A failed attempt starts a 24-hour lockout. A Postgres transaction serializes attempts per user, assigns the timestamp only after the lock is held, enforces the cooldown, records history, and unlocks the profile on a pass in one transaction. Assessment reads fail closed when current status cannot be verified.

Certificate submission collects the issuer, certificate ID, holder name, optional public HTTPS verification URL, and applicant ownership attestation. A service-role-only Postgres function creates a single pending submission per account and throttles retries to one per 60 seconds before any external Certalyx call. Certalyx is checked server-to-server; registry validity alone never unlocks access. An authorized admin must record an independent `Identity source:` note and separately attest to the holder-to-applicant match. The database performs the decision, profile unlock, and reviewer audit atomically. Other issuers remain in the manual queue; unverifiable claims stay pending or are rejected.

The existing 57 task rows are all `is_sample = true`; they are not represented as live paid assignments. Sample rates are hidden. Real client payloads, task submission/fulfillment, earnings, and a payment processor were not supplied; the UI does not invent any. Admin routes require `gamdir_profiles.role = 'admin'`. The paginated admin console reviews certificate and assessment records and manages only payout records supplied by a trusted finance process. It never initiates a transfer. No admin profile is being created or promoted without the owner identifying the appropriate account.

## Database and secrets

The user approved an RLS lockdown for the seven existing Gamdir tables; RLS is enabled without client policies. New assessment and verification history are also protected. Assessment submission, certificate submission, and certificate approval RPCs are executable only by the server-side `service_role`, use a fixed search path, and perform critical state transitions atomically. The service-role secret stays server-only. Production sessions require `GAMDIR_SESSION_SECRET`, use tamper-evident HMAC tokens, HttpOnly cookies, a 30-day expiry, and Secure cookies in production.

## Design system

The product uses a premium dark editorial system with Stripe/Vercel-level restraint: crisp hierarchy, deliberate whitespace, fine borders, and high-contrast photography. Ink/navy surfaces pair with electric blue `#4f8cff` for actions and teal `#26d6c2` for confirmed states. The layout uses an asymmetric professional-photo hero, editorial operating-standard sections, and responsive qualification panels. Original generated diverse-professional imagery is optimized as WebP. Framer Motion adds restrained hero, metric, and task reveals with reduced-motion support; visible focus states and factual copy remain the priority.

## Project structure

- `app/page.tsx`, `app/globals.css`, `app/layout.tsx`: public landing page, design system, and metadata.
- `app/signup`, `app/login`, `lib/session.ts`: free account flow and expiring signed sessions.
- `app/dashboard/verify`: certificate submission and holder evidence.
- `app/dashboard/assessment`: 10 applied tasks, server grading, and lockout feedback.
- `app/dashboard`: qualification-gated sample/live listing separation.
- `app/admin`: role-guarded, paginated certificate, assessment, and manual payout-record review.
- `lib/assessment.ts`, `lib/assessment-grade.ts`, `lib/db.ts`: public prompts, server-only answer key, and server-only database client.
- `supabase/migrations`: RLS and additive verification/assessment schema, serialized submission RPCs, and audited approval logic.

## Verified constraints and next owner inputs

Commit `f886dab` is pushed to `GoldGain/gamdir` on `main`. Production deployment `dpl_8PrJvQx4SNRP4xmGHorAt7owkVnU` is Ready at [`https://gamdir.vercel.app`](https://gamdir.vercel.app); the landing, signup, and login routes returned successfully, while unauthenticated dashboard, assessment, and admin requests redirected to login.

The connected database has 57 sample records but no verified live-client tasks. The owner must supply genuine client work, rates, task terms, and a fulfillment ledger before any record may be represented as paid work. A trusted finance process and verified work ledger must supply payout records; the app has no payout intake or processor. The database had one worker role and no admin role at inspection. The owner must intentionally designate/grant an administrator before anyone can use the console; no account was promoted automatically. Certificate identity approval requires an authorized administrator and independent evidence; if the applicant cannot be linked to the issuer’s holder record, leave the request pending or reject it.
