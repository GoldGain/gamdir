# Private task assignment: tier eligibility

## December 18, 2026 diagnosis

A production assignment attempt for an approved Tier 0 worker failed with SQLSTATE `42501`, `task_tier_required`, from `gamdir_guard_task_assignment_tier`. The administrator session was valid, the worker was present in the approved-worker search, and the service-role-only assignment RPC was installed. The failed transaction created neither an assignment nor an assignment email.

The bug was in the dashboard contract: the worker picker displayed approval without loading the worker's tier, and `assignTask` did not map `task_tier_required`. It therefore reported the generic refresh-and-retry error for a legitimate permission denial. Approval and tier promotion are intentionally separate decisions; document approval does not automatically promote a worker.

## Fix

The admin task page enriches the authorized worker search with a bounded `id,tier_level` profile lookup. The assignment dialog displays the task requirement and worker tiers, explains ineligible choices, and disables below-tier or unverified-tier choices for paid tasks. Practice tasks retain the database's existing sample exemption. Unknown or failed tier lookups do not fabricate eligibility.

The server action reports the database's tier denial explicitly, also handles missing tasks/workers and invalid deadlines, and rejects malformed task/worker UUIDs before calling the RPC. Unexpected errors log only a provider code and task identifier, not raw provider details, worker notes or credentials. The existing session-derived admin actor and all database role, qualification, tier, permanent rejection, active-assignment and paid-work checks remain unchanged. No RLS policy, grant, trigger or database function is loosened.

Assignment notifications still use `sendGamdirEmail` and Resend after the assignment RPC succeeds. New email audit events include the returned assignment ID in `related_id`, allowing an assignment to be matched to its notification. Failed assignments do not send a success email; sent, skipped and failed provider outcomes remain visible in the dashboard.

## Production operations

Use User Management's audited promotion control when the CEO authorizes a worker's promotion. Never silently auto-promote workers, lower task tiers or bypass the tier trigger to make an assignment succeed.

When editing a shared ticket's budget, inspect existing assignments/submissions first. Existing submission pay-rate snapshots, approved payments and wallet ledger entries must remain unchanged. Set the authorized task budget before making the new assignment, preserve its verified source media, labels, instructions and tier requirement, and assign through the admin dashboard so the normal email flow runs.

Verify each new assignment in the database and worker dashboard. Verify its notification audit separately: a `sent` event proves Resend accepted the message, not that the recipient opened it or that it reached the inbox. Confirm delivery using the provider's delivery status when available; otherwise disclose the narrower evidence.

## Regression checks

Run `npm test`, `npx tsc --noEmit`, and `npm run build`. To run the isolated PostgreSQL regression suites as well, install PGlite outside the application dependencies and set `GAMDIR_PGLITE_MODULE` to its `dist/index.js` path. These fixtures must never be run against production.
