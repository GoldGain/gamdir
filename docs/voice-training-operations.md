# Voice Training operations and setup

The application and additive migrations implement guarded sessions, dual consent, audio-only LiveKit recording, private storage, admin review, pending $0.25 credits, and a fail-closed cleanup worker. Production session creation remains blocked until the cleaner has produced a successful heartbeat within three minutes and no overdue recordings or unresolved room-end, Egress, or recording-deletion alerts remain.

## Required server-side configuration

Provision these values through the Gamdir production secret/configuration interfaces only; never place them in source control, browser-exposed variables, or chat:

- `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` for room control, participant tokens, signed webhooks, and Egress.
- `LIVEKIT_EGRESS_STORAGE_ACCESS_KEY`, `LIVEKIT_EGRESS_STORAGE_SECRET`, `LIVEKIT_EGRESS_STORAGE_ENDPOINT`, `LIVEKIT_EGRESS_STORAGE_BUCKET`, and `LIVEKIT_EGRESS_STORAGE_REGION` for Egress writes to the private `gamdir-voice-recordings` Supabase Storage bucket using S3 compatibility.
- Supabase Edge Function `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (provided only to the Edge Function runtime), plus a high-entropy `VOICE_CLEANUP_INVOCATION_SECRET`.

Configure LiveKit's webhook URL as `https://<Gamdir-domain>/api/voice/webhook`; preserve the raw JSON body and `Authorization` header through any proxy. Delivery is not guaranteed. Participant events are retained by event ID and replayed by their occurrence timestamp, rather than webhook arrival order; ambiguous same-time join/leave events resolve conservatively. The settlement worker waits five minutes after terminal Egress before creating pending credits. Configure Egress output as audio-only and verify OGG files land under `voice/<session-id>/conversation.ogg` before permitting production sessions.

## Cleanup worker activation

Deploy the `supabase/functions/voice-cleaner` function to the confirmed Gamdir Supabase project, set the secrets above using Supabase secret management, and invoke it manually with the cleanup bearer secret. Verify that it safely ends an isolated synthetic room, waits for the Egress-ended event, deletes a synthetic object through the Storage API, records the heartbeat, and exposes health/errors in `/admin/voice-review`. Do not create production credits, wallets, or real user sessions for tests.

Only after those checks, provision `pg_cron` and `pg_net` as needed and schedule a POST to the function once per minute with the bearer secret stored in Vault. Store no literal secret in SQL source, Git, or a cron command. Ensure the scheduled invocation itself also has a timeout and retries at the gateway. The worker processes bounded batches oldest-first, uses exponential retries for failed recording deletion, and checks claim/alert persistence errors rather than treating them as success.

The one-hour deletion target begins only after Egress reaches a terminal state; files are never deleted while Egress is still active or unknown. A completed recording is retained for admin review until one hour after Egress completion, with a five-minute webhook-settlement grace before it enters review. This is a monitored best-effort target, not a guarantee: Supabase, LiveKit, network, or scheduler outages may leave audio in storage longer than one hour. Room-end, stalled-Egress, recording-deletion and cleaner-health alerts are persisted and shown in the admin review page; operational logs are also available in the Edge Function logs. No email/Slack/out-of-band destination is currently configured. While the heartbeat is stale, cleanup is overdue, or a room/Egress/deletion alert is unresolved, new sessions are blocked.
