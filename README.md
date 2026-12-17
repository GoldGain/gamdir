# Gamdir

Gamdir is a Next.js App Router application for contributor qualification and annotation practice.

## Product behavior

Account creation and all qualification steps are free. There is no access fee. Qualified contributors may share a referral link; the $5 reward is credited only after the invited account confirms its email and completes the full qualification process. New accounts must confirm their email before receiving a session. Email confirmation links expire after 24 hours; password-reset links expire after one hour. Both are single-use and only their SHA-256 token hashes are stored. Confirmation does not consume on a GET, to avoid automated email scanners; the recipient presses a final confirmation button. Reset updates the password and increments a session version atomically, invalidating prior sessions. Password-reset request responses are generic so they do not disclose whether an account exists.

The app uses its custom `gamdir_accounts` store, not Supabase Auth. Auth messages are sent server-to-server through Resend from `Gamdir <noreply@gamdir.com>` with dark/teal Gamdir branding. No Supabase Auth default email flow is used. Rate-limited confirmation resend and password-reset forms are available at `/resend-confirmation` and `/forgot-password`.

After login, workers follow the current four-step qualification order: AI voice interview, document upload, administrator document review, and task access. The automatic interview pass mark is **80/100 (80%)**. Lower scores remain `pending_review`; only an authorized administrator can manually approve them. Both automatic and manual approvals use the existing `approved` interview status and unlock document upload, never document approval or task access on their own. Existing explicit administrator interview exemptions remain unchanged. The written assessment is no longer required by the current voice-and-documents qualification RPC.


## AI voice interview

`/dashboard/interview` is the first hard gate after login; document upload and the written assessment are unreachable until the interview is approved. The page opens a private LiveKit room, DeepSeek writes five sequential questions, and the browser speaks each one with `window.speechSynthesis`. The applicant answers aloud; LiveKit captures the microphone track, MediaRecorder records up to 45 seconds, and the clip is posted to `/api/interview/[interviewId]/answer`. The backend stores the clip in the private `gamdir-interview-recordings` bucket, transcribes it with Groq `whisper-large-v3`, and sends the transcript plus prior turns to DeepSeek for a 0–100 evaluation and the next question. After the fifth scored answer and final platform question, the server derives the average from stored answer scores: 80/100 (80%) or higher is automatically approved, while lower scores become `pending_review`. Sub-threshold averages cannot round up into a pass. The AI recommendation is advisory, not an access grant.

Administrators make decisions in **Interview Review** (`/admin/interview-review`), a paginated queue showing the latest eligible completed attempt per active worker, their available name, email, interview score, lifetime attempts used, and completion date. A name is not collected before document submission, so the queue explicitly shows “Name not provided” when none exists. **Approve Manually** sets the same `approved` status as an automatic pass. **Reject** permanently closes that attempt; a different new attempt may be started if the account has attempts remaining. Final admin decisions cannot be overwritten, and stale attempts cannot be approved. Every manual decision writes an immutable `gamdir_interview_review_events` row with the administrator ID, database timestamp, original score, decision, and note in the same transaction. These records appear at `/admin/audit`. Historical low-score automatic approvals are no longer accepted by the 80% gate and are eligible for review; genuine manual approvals are preserved.

Administrators inspect transcripts and history in the **Voice Interviews** tab (`/admin/interviews`): applicant name and email, per-question transcript and evaluator feedback, an inline audio player streamed through an admin-only route, the overall score and the AI summary. Approve unlocks document upload (not task access); Reject stores a reason that the applicant sees and permanently closes that attempt. Task access still requires administrator-approved documents through the same qualification RPC used for normal passes. Audio objects are private and validated against the interview owner's storage prefix. Abandoned tabs expire after two hours; a profile can have at most one open interview and five attempts per day. The database objects live in [`supabase/migrations/202612120001_ai_voice_interview.sql`](./supabase/migrations/202612120001_ai_voice_interview.sql); the current 80% scoring, manual decisions and audit migration is [`supabase/migrations/202612170001_interview_80_manual_review.sql`](./supabase/migrations/202612170001_interview_80_manual_review.sql); earlier strict-order RPC changes are in [`supabase/migrations/202612120003_interview_first_order.sql`](./supabase/migrations/202612120003_interview_first_order.sql).

## Assessment key

Assessment prompts and grading keys are separated. The question bank is synthetic public training content; correctness keys must be stored only as the private `GAMDIR_ASSESSMENT_KEYSET` Vercel environment variable for Production and Preview. It is a JSON object mapping each question ID to its existing expected option ID, list of option IDs, or exact transcription. The 27 non-drawing prompts are presented as single-choice scenarios; multi-select keys are represented by combination options. Never place the real keyset in source control, client props, public files, build logs, or this README. Without the configured key, grading fails closed.

## Task workspace, review queue, and wallet payouts

Tasks are typed work tickets. Every ticket declares a `work_type` (`image`, `text`, `audio`, `video` or `response`), a label set, a pay rate, a step-by-step brief and, where relevant, a public source asset (`media_url`) or source text. Workers never see a generic card: clicking an assigned ticket opens a dedicated full-screen workspace at `/dashboard/work/[assignmentId]` with the numbered brief, the matching tool, a private evidence uploader, submission notes and a single Submit work action.

- **Image** tickets open a Konva bounding-box studio (draw, drag, resize, zoom, label, per-box notes).
- **Text and response** tickets open a span highlighter over the exact source text.
- **Audio and video** tickets open an HTML5 player with a segment timeline and transcript box.
- **Response** tickets additionally capture a written rubric verdict.

Submissions are stored in `gamdir_task_submissions` with the annotation payload, notes and evidence metadata. Supporting files upload directly to the private `gamdir-task-submissions` bucket through short-lived signed URLs; task source assets live in the public `gamdir-task-assets` bucket. Server actions validate the minimum annotation for each tool and reject submissions for tickets that require an attached file but have none.

Every submission lands in the admin **Task Review** queue (`/admin/review`). The reviewer sees the submitted work rendered read-only — boxes drawn over the image, highlighted text spans, timeline segments with transcript, rubric text and signed links to every evidence file. **Approve & pay** atomically credits the ticket's rate to the worker's `wallet_balance_usd`, writes a `gamdir_wallet_ledger` entry and marks the assignment completed; practice tickets are approved without a credit. **Request revision** stores the reviewer note, returns the ticket to the worker and keeps the previous annotations pre-loaded for resubmission.

The database objects are defined in [`supabase/migrations/202612030001_task_workspace_review_payout.sql`](./supabase/migrations/202612030001_task_workspace_review_payout.sql): workspace/review columns, both storage buckets, the worker board and workspace RPCs, the worker start/submit RPCs, the admin review and payout RPC, and the v2 authoring/import/library RPCs. All RPCs are `SECURITY DEFINER`, revoked from `PUBLIC`, `anon` and `authenticated`, and granted only to `service_role`.

The library is seeded with eight fully specified demonstration tickets (three image, two text, one audio, one video, one response evaluation) using synthetic media generated for this repository. They exist to exercise the real workflow; they are not client work. The older sample template library remains in the database, and the 52 public listings that had no source material or label set were hidden from the marketplace so no empty ticket can be opened. Do not invent client relationships, reviews, countries or earnings.

## Public discovery and domain

`https://gamdir.com` is the canonical origin. `app/robots.ts` permits public Google and OpenAI search crawling, blocks private/API paths, and disallows `GPTBot` training crawls. `app/sitemap.ts` lists only the homepage and four substantial public information pages. Login, signup, dashboard (including `/dashboard/tasks`), assessment, and every admin page are `noindex` and are not in the sitemap. Do not generate 100 low-value location/task doorway pages or fake reviews: sitemap inclusion is not an indexing or ranking guarantee, and page volume cannot guarantee AI citations or legitimacy judgments.

## Environment

Vercel must provide `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GAMDIR_SESSION_SECRET`, `GAMDIR_ASSESSMENT_KEYSET`, `GAMDIR_PAYOUT_ENCRYPTION_KEY`, `RESEND_API_KEY`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `DEEPSEEK_API_KEY`, and `GROQ_API_KEY`. Optional overrides are `DEEPSEEK_MODEL` (default `deepseek-chat`), `DEEPSEEK_API_URL`, and `GROQ_TRANSCRIPTION_MODEL` (default `whisper-large-v3`). Without the LiveKit or Groq values the interview page fails closed and explains that the service is not configured. Preserve the payout key across releases to retain access to saved encrypted destinations. Keep every value private and out of source control, browser bundles, and logs. Production sessions require the configured HMAC secret, HttpOnly cookies, a 30-day expiry, and a database session-version check. Resetting a password invalidates all prior sessions.

## Development and testing

```bash
npm ci
npm run dev
npm run test
npm run build
```

Tests cover the 27-item multiple-choice bank, challenge variation, the 8/10 threshold, fail-closed grading with a test-only key, private documents, qualification rules, the five-question voice-interview gate and its redirect contract, payout encryption, and authentication. The SQL fixtures in `tests/qualification-bootstrap.sql` and `tests/qualification-flow.sql` are for an isolated local database only; never run them against production. No real applicant, email, or paid transaction is created by the test suite.

## Database and deployment

SQL migrations live in `supabase/migrations`. RLS is enabled for the original account, profile, verification, category, task, submission, and payout tables, as well as assessment attempts, challenge/review records, and email-auth tokens. No public-client policies are added; privileged operations use server-only code and service-role-only transactional RPCs. Token consumption, password reset, assessment state, and document decisions are transactional. Assessment scores are server-graded; scores of 8/10 or higher are recorded as automatically approved in the same transaction that raises Tier 1, while failed attempts receive a 24-hour cooldown. The old assessment-review RPC is disabled.

The canonical source is `GoldGain/gamdir` on `main`, connected to the existing Vercel project `gamdir`. Apply reviewed migrations separately to the existing Supabase project. Automatic Git-triggered deployment has previously been blocked by a Vercel account policy, so verify the actual ready production deployment and live domain rather than assuming a push published it.

## Abuse controls and response behavior

Private task assignment is stored in `gamdir_task_assignments` (one row per task/worker pair, statuses `assigned`, `in_progress`, `submitted`, `completed`, `cancelled`). Workers see only their own rows through `get_gamdir_worker_assignments` on `/dashboard/tasks`; assignment, creation and archiving run through administrator-only RPCs that re-check the caller's role and the worker's qualification inside the database. Transactional email delivery (assignment, reminder, suspension) is sent with Resend from `Gamdir <noreply@gamdir.com>` and recorded in `gamdir_email_events` as `sent`, `failed` or `skipped`; when `RESEND_API_KEY` is absent the record is still saved and the UI reports that email was skipped. Reminders are throttled to one per worker per 10 minutes.

Signup and login use HMAC-hashed per-IP and normalized-email buckets. Signup permits 12 attempts per IP per hour and 3 per email per hour; login permits 50 attempts per IP per 15 minutes and 8 per email per 60 seconds, with a 60-second cooldown, so shared offices, campuses and mobile carriers are not locked out of normal use. Recovery and confirmation resend are limited to 30 per IP and 3 per email per hour. Password-reset submissions are limited to 10 per IP per hour and 4 per token per hour. Database token creation also enforces its per-account cooldown. The limiter stores only HMAC values derived with `GAMDIR_SESSION_SECRET`, not raw email, IP address, or token.

On Vercel, the IP bucket accepts only a single syntactically valid `X-Forwarded-For` address, which Vercel documents as the public client IP and says it overwrites to prevent spoofing. Missing or multi-hop/ambiguous values fail closed in production. See [Vercel request headers](https://vercel.com/docs/headers/request-headers). Account eligibility lookups and email delivery for signup duplicates, password recovery, and confirmation resend are scheduled with Next.js `after()` so the generic response does not wait for account-specific work or Resend. See [Next.js `after()`](https://nextjs.org/docs/app/api-reference/functions/after).


The additional HMAC-bucket test checks email normalization and keeps the raw address out of the stored limiter key. Tests do not create applicant accounts, consume confirmation/reset tokens, send email, or issue payouts.


Vercel reports the `gamdir.com` project-domain record as verified, and the current production alias serves HTTPS successfully.
