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
- A sitemap is discovery support, not an indexing guarantee: [Google sitemap overview](https://developers.google.com/search/docs/crawling-indexing/sitemaps/overview). OpenAI documents separate ChatGPT Search and training crawlers: [OpenAI bots](https://openai.com/index/introducing-chatgpt-search/).
- Vercel documents its client-IP header and proxy behavior at [request headers](https://vercel.com/docs/headers/request-headers); [MDN’s X-Forwarded-For security notes](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/X-Forwarded-For) caution against trusting arbitrary proxy chains.

## November 2026 qualification and UX overhaul
Continue the existing Next.js, Vercel and Supabase application rather than replacing it. Use the established dark, blue/teal enterprise visual identity and consolidate worker and admin navigation into responsive, mobile-first layouts; tables must scroll horizontally. Keep public pages and sign-in consistent with the new sequential process. Do not fabricate live work, payment, or employment promises.

Workers may browse the 57 unpaid practice briefs after login. Opening a task requires document submission and administrator document approval, followed by a ten-question multiple-choice AI-annotation assessment with an 8/10 passing threshold and a separate administrator assessment approval. Certalyx registry validity is an issuer signal, never a substitute for either human document approval or the assessment. Store uploaded PDFs/images privately; enforce transitions server-side and in privileged transactional functions rather than relying on navigation. Preserve existing security and audit protections, and carefully handle already-open legacy challenges and existing user records.

The worker area exposes Dashboard, Task Marketplace, My Profile and Payouts. Continue existing encrypted Wise, bank, and Airtm payout preferences and the audited manual payout flow; marking a request paid records an externally completed transfer rather than initiating one. The admin area has Overview, User Management, Verification Queue (documents and assessment), Task Management and Payout Requests; account bans revoke and block active sessions. The existing Vercel production project and connected GoldGain/gamdir repository remain canonical. Database changes must be additive and reviewed before application to the shared production Supabase project.

## November 2026 workspace expansion

Extend the authenticated worker area into a truthful multi-page workspace without adding unsupported business claims. Use the existing dark enterprise visual language and session/qualification helpers. Add Overview, Marketplace, Qualification, Learning, Activity, Profile, Payouts and Settings navigation with a responsive mobile menu. Derive activity, queue status, qualification progress, task counts and payout history only from existing records; never fabricate notifications, earnings, clients, reviews or completion claims. Keep task detail authorization server-side on every open and preserve the strict document-first assessment flow.

Extend the admin area with a dedicated analytics page and read-only audit center, while preserving the existing overview queues and transactional actions. Every admin route calls `requireAdmin`; analytics and audit data are derived from existing metrics, review, account-status and payout-event records. Make queue health, failure states, pagination, actor/target context and mobile horizontal scrolling clear. Keep sensitive payout details limited to the already-authorized decrypted destination view.

The route manifest at `public/manus-routes.json` is synchronized with the new page routes. Validation uses the repository's tests, TypeScript/build checks, local synthetic SQL fixtures only, and live unauthenticated route smoke checks. Do not create production records or use an owner password.

## December 2026 operations console overhaul

### Requested behaviour (verbatim requirements)

**Application and document approval flow (worker side).** A logged-in worker sees a step-by-step tracker: Step 1 Upload Certificate & Resume (Pending), Step 2 Admin Document Review (Locked), Step 3 Take 10-Question Assessment (Locked), Step 4 Admin Assessment Review (Locked), Step 5 Task Access Unlocked. The uploader states accepted formats (PDF, JPG) and maximum sizes, shows a loading progress bar during upload, and a rejected submission shows the red banner “Action Required: Your documents were rejected. Reason: [Admin Reason]. Please re-upload.”

**Admin portal.** Rebuild with a persistent sidebar that collapses to a mobile hamburger menu, in the deep navy/teal Gamdir theme. Overview shows Total Users, Pending Documents, Pending Assessments, Tasks Assigned and Total Paid. The Verification Queue is a clean table with name, email, Certificate ID, preview links for the PDF certificate and resume, plus Approve Documents and Reject (with reason). Assessment Review lists users who passed the 10-question test with their score and Approve (unlocks tasks) / Reject. User Management lists all users with a Ban User action.

**Private task assignment and email.** The admin Task Management tab stores a library of 100+ tasks. Each task has an Assign Task action that searches for a specific verified worker and assigns the task directly. Workers only see work under “My Assigned Tasks.” Resend emails from `Gamdir <noreply@gamdir.com>`: assignment (“New Task Assigned. Log in to review the instructions.”), admin reminder (“Action Required: You have pending tasks on Gamdir.”) and ban (“Account Suspended. Your Gamdir account has been suspended due to a violation of our platform terms.”).

**Technical fixes.** Login rate limiting is 20 attempts per 15 minutes per IP so normal users are not blocked; all database access uses parameterized queries/RPC arguments; mobile tables scroll horizontally.

### Implementation approach

- **Routes.** The admin portal becomes a route-per-tab workspace under `app/admin`: `/admin` (Overview), `/admin/verification`, `/admin/assessments`, `/admin/users`, `/admin/tasks`, `/admin/payouts`, plus the existing `/admin/analytics` and `/admin/audit`. `app/admin/layout.tsx` calls `requireAdmin` once, renders the persistent `AdminShell` and supplies live queue badges. Worker pages gain `/dashboard/tasks` (“My Assigned Tasks”) and the dashboard gains the five-step tracker.
- **Data.** A single additive migration adds `gamdir_task_assignments`, `gamdir_email_events`, task authorship/archive columns, and service-role-only, fixed-search-path RPCs: `get_gamdir_admin_overview`, `list_gamdir_admin_users`, `list_gamdir_admin_tasks`, `search_gamdir_workers`, `admin_create_gamdir_task`, `admin_set_gamdir_task_archived`, `admin_assign_gamdir_task`, and `get_gamdir_worker_assignments`. Assignment validates that the task is open and the worker is an active, qualified non-admin account; every admin function re-checks the caller's role from the database. All values travel as bound RPC/PostgREST parameters.
- **Emails.** `lib/email.ts` renders Gamdir-branded Resend payloads, sends from `Gamdir <noreply@gamdir.com>`, times out after 10 seconds, and records sent/failed/skipped outcomes in `gamdir_email_events`. Missing `RESEND_API_KEY` degrades to a truthful “email not sent” state instead of a false success.
- **Uploader.** `components/worker/document-uploader.tsx` is a client component that validates type and size before sending, uploads with `XMLHttpRequest` so `upload.onprogress` can drive an accessible progress bar, and navigates to the server's redirect result when finished. The existing server route keeps its magic-byte checks, origin check and 2 MB per-file limit.
- **Rate limiting.** `lib/login-policy.ts` centralizes the 20-attempts/15-minutes IP bucket consumed by the sign-in action and asserted by tests; the per-email bucket stays at 8 attempts to protect individual accounts.
- **Testing.** Unit tests cover step-state derivation, email templates, assignment eligibility rules, upload validation and the login policy; a source-scan test enforces that database calls use parameterized clients/RPC objects. `next build` remains the integration gate.

### Design direction

- **Design movement.** Swiss-grid enterprise control room — dense information, strict alignment, calm surfaces — tuned to a deep-sea palette.
- **Core principles.** Operational clarity first; one accent color per meaning (teal = healthy/action, amber = waiting, rose = action required); hierarchy through hairlines and space rather than boxes-in-boxes; every state readable at a glance on a phone.
- **Color philosophy.** Deep navy (`#081320` → `#0f1d2e`) reads as a calm, trustworthy operations floor; teal (`#2ee6c8`) marks progress and primary action; a muted ice-blue marks links; amber and rose are reserved for queues and blocks. No decorative gradients compete with data.
- **Layout paradigm.** A fixed 264 px navigation rail with a compact top bar; content flows in full-width bands (metrics row → queue table → detail) with generous 32–40 px gutters and sticky table headers, never a centered card grid.
- **Signature elements.** (1) The five-step “rail” tracker with numbered nodes, connecting line and state chips. (2) Uppercase mono micro-labels with wide tracking above every section. (3) Queue pulse dots on the sidebar that mirror live counts.
- **Interaction philosophy.** Destructive or consequential actions (reject, ban, assign) open a focused dialog that states the consequence and requires a reason; everything else is a single click. Rows are the unit of action.
- **Animation.** 160–220 ms ease-out fades and 2 px lifts only; the progress bar animates its fill; no looping motion; full `prefers-reduced-motion` compliance inherited from globals.
- **Typography system.** System UI sans for interface text with tight tracking on headings; `ui-monospace` for labels, IDs, scores and counts; three sizes only (11/13/15 px body, 28–40 px page titles).
- **Brand essence.** A qualification-first work platform for careful people — measured, exacting, transparent.
- **Brand voice.** Direct operational sentences. “Three documents are waiting for your decision.” / “This task is now assigned to one worker.”
- **Wordmark & logo.** Existing teal “g” tile plus lowercase `gamdir`; in admin, a thin teal rule and the word `operations` in mono.
- **Signature brand color.** Gamdir teal `#2ee6c8`.

### Delivered (December 2026)
- **Worker side.** `lib/qualification-steps.ts` derives the five states; `components/worker/progress-tracker.tsx` renders the numbered rail; `components/worker/rejection-banner.tsx` carries the exact “Action Required … Reason … Please re-upload” copy on the dashboard and the verification page; `components/worker/document-uploader.tsx` uploads through XHR with an accessible progress bar and reopens after a rejection.
- **Admin side.** `app/admin/layout.tsx` wraps every route in `components/admin/admin-shell.tsx` (persistent 264 px rail, hamburger drawer under `lg`); the overview, verification, assessment, user, task, payout, analytics and audit pages live under `app/admin/*`, and the old single-page console and `sidebar.tsx` are gone.
- **Database.** `202612010001_admin_console_and_task_assignment.sql` adds the assignment and notification tables plus nine service-role-only RPCs; `202612010002_task_library_expansion.sql` grows the practice library from 57 to 107 briefs without duplicating titles. Both were applied to the production Supabase project and smoke-tested there.
- **Delivery.** Tests, type check and `next build` pass; the work is pushed to `GoldGain/gamdir` `main` and the Vercel production deployment serves the new routes (for example `/admin/payouts` moved from 404 to a `307` sign-in redirect).
