# Voice training technical research

Research date: 2026-12-01. Prefer server-issued participant JWTs, opaque room/participant IDs, signed webhooks, and server-side recording. Never expose LiveKit API secrets in client code.

## Verified official documentation

- LiveKit access tokens and grants: https://docs.livekit.io/frontends/reference/tokens-grants/ — tokens are JWTs signed with the API secret; use opaque identifiers (not emails/names) in identity and room names; grant only the specific room, roomJoin, publishing/subscribing permissions required.
- LiveKit JS Server SDK: https://docs.livekit.io/reference/server-sdk-js/ — use `livekit-server-sdk` from server-side Node; `AccessToken` async `toJwt()`, `LiveKitAPI` / Room Service / Egress; webhook `WebhookReceiver` verifies raw request body and Authorization header; current v2 egress output uses `EncodedFileOutput` and an S3 output union.
- LiveKit Egress overview: https://docs.livekit.io/transport/media/ingress-egress/egress/ — LiveKit Cloud offers Egress; audio-only recordings supported via TemplateSource with `audio_only=true` (no layout/custom template) or MediaSource + AudioConfig; Egress can export to file/S3-compatible storage; Egress room lifecycle and webhook events should be monitored.
- LiveKit webhook/event docs: https://docs.livekit.io/intro/basics/rooms-participants-tracks/webhooks-events/ — POST content type is `application/webhook+json`; verify signature with SDK and raw body; events include room_started, room_finished, participant_joined/left and egress_started/updated/ended; retries may occur, so event handling must be idempotent.
- Supabase S3-compatible Storage: https://supabase.com/blog/s3-compatible-storage — S3 API access credentials are created in Storage settings; credentials are server-side and intended to have broad storage access. For this app, keep the review bucket private and prefer the Supabase service API or scoped access if configured.

## Implementation implications

1. Issue room tokens only from authenticated server routes after confirming Annotation Tier 1 qualification; no API key/secret reaches the browser.
2. Use unique opaque session and participant IDs and server-authoritative timestamps. Check both verified accounts, reject self-join, and make completion/review ledger writes idempotent.
3. Record audio in a consent-visible flow. Prefer LiveKit Egress to a private Supabase bucket, with signed webhook processing; avoid trusting a browser timer or client-supplied duration as proof of completion.
4. Wallet amounts remain pending until administrator approval; rejection adds no available balance. If external Egress-to-Supabase credentials/configuration or the correct deployment project are absent, disclose the specific required setup rather than claiming production readiness.


## One-hour recording retention and cleanup evidence

- Supabase Storage file deletion is performed through the Storage API (`storage.from(bucket).remove(paths)`), which requires object `delete` and `select` permissions. Do not delete rows directly from `storage.objects` as a substitute for deleting the stored audio. Source: [Supabase Storage remove API](https://supabase.com/docs/reference/javascript/storage-from-remove).
- Supabase-hosted Cron uses `pg_cron`; jobs can run as frequently as every second, and run outcomes are visible in `cron.job_run_details`. Supabase documents invoking Edge Functions periodically with `pg_cron` plus `pg_net`, including a once-per-minute example and storing credentials in Vault. The documented example notes decrypted credentials are held in `net.http_request_queue` until sent and may be read by database-login roles, so do not expose a broad service key unnecessarily. Source: [Supabase Cron](https://supabase.com/docs/guides/cron) and [Schedule Edge Functions](https://supabase.com/docs/guides/functions/schedule-functions).
- LiveKit Egress supports audio-only MediaSource outputs and uploads to S3-compatible object storage when access key, secret, bucket, and endpoint/region are configured. For non-AWS endpoints, LiveKit requires `force_path_style=true`. This confirms a Supabase-compatible recording target is technically possible, but it still requires storage credentials. Source: [LiveKit Egress output options](https://docs.livekit.io/home/egress/outputs/).
- A per-minute cleanup job using Supabase Storage's `remove` API is the available documented direction, but a periodic job alone cannot honestly be called an absolute one-hour guarantee during a prolonged database/function/storage outage. Recordings should be blocked unless the scheduled cleaner is live and monitored; enforce playback link expiry independently, retry storage removal, and never mark deletion complete until Storage confirms it.


## Supabase expiration versus scheduled cleanup

The official [S3 compatibility matrix](https://supabase.com/docs/guides/storage/s3/compatibility) lists `PutBucketLifecycleConfiguration`, but marks ordinary object `Expiration` unsupported; only noncurrent-version expiration is listed. Therefore, the S3 API cannot natively expire the current audio objects after 60 minutes. Supabase Storage's object deletion must use the Storage API rather than deleting SQL rows, or the object may be orphaned ([delete-objects guide](https://supabase.com/docs/guides/storage/management/delete-objects)).

The confirmed project's `pg_available_extensions` includes `pg_cron` and `pg_net` (currently not installed). A practical cleanup path is to enable them, schedule a once-per-minute Edge Function with pg_cron/pg_net, and delete objects with Supabase Storage's `remove` API. Use an expiry deadline with operational headroom, retain no audio path after confirmed removal, retry failures, and show cleanup health to admins. This improves normal-operation reliability, but neither a scheduled function nor object lifecycle configuration can guarantee deletion during a prolonged Supabase outage; the UI and release notes must not claim an unconditional guarantee unless an independent provider-enforced TTL is available.
