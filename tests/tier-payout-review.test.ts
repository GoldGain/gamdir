import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { renderEmailForKind, renderTierPromotionEmail } from "../lib/email";
import { taskControlInput, isTaskControlId } from "../app/admin/tasks/task-control-policy";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
type Element = { type: unknown; props: Record<string, any> };
type Result = { data: any; error: any; count?: number };
const workerId = "007d6dd1-b551-423a-981a-52cb5f5afb97";
const timestamp = "2026-12-15T11:30:00.123456+00:00";
const jsx = (type: unknown, props: Element["props"]) => ({ type, props });

// Execute the real modules with only synthetic dependencies. These tests cannot
// connect to Supabase, send email, access production secrets, or write a wallet.
function loadModule(path: string, imports: Record<string, unknown>): any {
  const js = ts.transpileModule(source(path), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  runInNewContext(js, {
    module, exports: module.exports, FormData, URLSearchParams, setTimeout, clearTimeout,
    process: { env: { GAMDIR_PAYOUT_ENCRYPTION_KEY: "synthetic-test-key" } },
    require(name: string) {
      if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "fragment" };
      assert.ok(Object.hasOwn(imports, name), `unexpected import: ${name}`);
      return imports[name];
    },
  });
  return module.exports;
}

function query(result: Result): any {
  const builder: any = new Proxy({}, {
    get(_target, key) {
      if (key === "then") return Promise.resolve(result).then.bind(Promise.resolve(result));
      return () => builder;
    },
  });
  return builder;
}

function inspect(root: unknown, renderLocalComponents = false) {
  const nodes: Element[] = [];
  const text: string[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (typeof value === "string" || typeof value === "number") { text.push(String(value)); return; }
    if (value && typeof value === "object" && "type" in value && "props" in value) {
      const node = value as Element;
      nodes.push(node);
      if (renderLocalComponents && typeof node.type === "function") visit(node.type(node.props));
      else visit(node.props.children);
    }
  };
  visit(root);
  return { nodes, text: text.join(" ") };
}

const ui = Object.fromEntries(["Badge", "Card", "Empty", "ErrorBanner", "PageHeader", "Pager", "TableHead", "TableShell"].map((name) => [name, name]));
const redirects = { redirect: (url: string): never => { throw new Error(`REDIRECT:${url}`); } };
function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

function adminHarness(options: { rpcError?: string; holderName?: string | null; decryptFails?: boolean; method?: string } = {}) {
  const calls: Array<{ name: string; args: any }> = [];
  const emails: any[] = [];
  let decryptCalls = 0;
  const db = {
    from(table: string) {
      const data: Record<string, any> = {
        gamdir_profiles: { role: "admin" },
        gamdir_accounts: { email: "worker@example.test", status: "active" },
        gamdir_verifications: { holder_name: options.holderName ?? null },
        gamdir_payouts: { request_origin: "worker_request", payout_method_type_snapshot: options.method ?? "Binance Pay (USDT)", payout_method_details_snapshot: "encrypted-synthetic-snapshot" },
      };
      assert.ok(Object.hasOwn(data, table));
      return query({ data: data[table], error: null });
    },
    async rpc(name: string, args: any) {
      calls.push({ name, args });
      return { data: 2, error: options.rpcError ? { message: options.rpcError } : null };
    },
  };
  const actions = loadModule("app/admin/actions.ts", {
    "next/navigation": redirects,
    "@/lib/db": { adminDb: () => db },
    "@/lib/session": { currentUserId: async () => "synthetic-admin" },
    "@/lib/payout-crypto": { decryptPayoutDetails: () => {
      decryptCalls++;
      if (options.decryptFails) throw new Error("unavailable encryption key");
      return { binance_id_or_email: "12345678" };
    } },
    "@/lib/task-assignment": { dueDateToIso: () => null },
    "@/app/admin/tasks/task-control-policy": { taskControlInput, isTaskControlId },
    "@/lib/email": { renderTierPromotionEmail, sendGamdirEmail: async (email: any) => { emails.push(email); return "sent"; } },
  });
  return { actions, calls, emails, get decryptCalls() { return decryptCalls; } };
}

async function renderUsers(options: { tier?: unknown; missing?: boolean; profileError?: boolean; ipBanError?: boolean; banned?: boolean } = {}) {
  const promoteWorkerTier = () => null;
  const row = { id: workerId, tier_level: options.tier === undefined ? 0 : options.tier, last_ip: "203.0.113.8/32", last_country: "KE", last_seen_at: null };
  const db = {
    rpc: async () => ({ data: [{ user_id: workerId, email: "worker@example.test", display_name: null, certificate_id: null, assessment_score: null, wallet_balance_usd: 0, status: "active", role: "worker", created_at: timestamp, ban_reason: null, document_status: null, qualified: false, total_count: 1 }], error: null }),
    from(table: string) {
      if (table === "gamdir_profiles") return query({ data: options.missing ? [] : [row], error: options.profileError ? { message: "network error" } : null });
      if (table === "ip_bans") return query({ data: [{ ip_address: "203.0.113.8/32", is_active: options.banned ?? false, banned_until: null }], error: options.ipBanError ? { message: "network error" } : null });
      assert.equal(table, "gamdir_accounts");
      return query({ data: [], error: null, count: 1 });
    },
  };
  const page = loadModule("app/admin/users/page.tsx", {
    "@/lib/admin": { requireAdmin: async () => ({ userId: "synthetic-admin" }) },
    "@/lib/db": { adminDb: () => db },
    "@/lib/currency": { formatUsd: () => "$0.00" },
    "@/lib/admin-messages": {},
    "@/lib/countries": { countryName: () => "Kenya" },
    "../notice": { default: "AdminNotice" },
    "@/components/admin/ui": { ...ui, formatDateTime: () => "synthetic-date", fieldClass: "" },
    "@/components/admin/user-actions": { AccountStatusDialog: "AccountStatusDialog", BlockIpDialog: "BlockIpDialog", ReminderButton: "ReminderButton" },
    "../actions": { promoteWorkerTier, setWalletBalance: () => null },
    "../data": { PAGE_SIZE: 25, pageIndex: () => 0, searchTerm: () => "" },
  });
  const rendered = inspect(await page.default({ searchParams: Promise.resolve({}) }));
  return { ...rendered, promotions: rendered.nodes.filter((node) => node.type === "form" && node.props.action === promoteWorkerTier), networkControls: rendered.nodes.filter((node) => node.type === "BlockIpDialog") };
}

function payoutHarness(options: { qualification?: unknown; qualificationError?: boolean; qualificationThrows?: boolean; requestError?: string } = {}) {
  const writes: any[] = [];
  const calls: Array<{ name: string; args: any }> = [];
  const encrypted: any[] = [];
  const db = {
    from(table: string) {
      assert.equal(table, "gamdir_payout_methods");
      return { upsert: async (value: unknown) => { writes.push(value); return { error: null }; } };
    },
    async rpc(name: string, args: any) {
      calls.push({ name, args });
      if (name === "gamdir_qualification_is_complete") {
        if (options.qualificationThrows) throw new Error("network error");
        return { data: Object.hasOwn(options, "qualification") ? options.qualification : true, error: options.qualificationError ? { message: "network error" } : null };
      }
      assert.equal(name, "create_gamdir_payout_request");
      return { data: "synthetic-payout", error: options.requestError ? { message: options.requestError } : null };
    },
  };
  const actions = loadModule("app/dashboard/payouts/actions.ts", {
    "next/navigation": redirects,
    "@/lib/db": { adminDb: () => db },
    "@/lib/session": { currentUserId: async () => workerId },
    "@/lib/payout-crypto": { encryptPayoutDetails: (details: unknown) => { encrypted.push(details); return "encrypted-synthetic-destination"; } },
  });
  return { actions, writes, calls, encrypted };
}

const invalidDestinations = ["abc", "12", "abc123", "wallet-address", "0x0123456789abcdef", "123 456", "123\n456", "abc\u0000@example.test", "bad@", "bad@@example.test", "bad@example", "bad address@example.test", "1".repeat(255)];

test("Tier 2 email text is exactly the requested Samuel message, including sign-off", () => {
  const email = renderTierPromotionEmail({ workerName: " Samuel Example ", tier: 2 });
  assert.equal(email.text, "Dear Samuel,\nCongratulations! You have been promoted to Tier 2 on Gamdir. You now have access to higher-paying tasks each day. Keep working hard to reach Tier 3.\nNote: Task reviews take up to 72 hours. Withdrawals are processed every Wednesday and take up to 72 hours.\nRegards,\nGamdir Operations Team.");
  assert.match(email.html, /Dear Samuel,/);
  assert.match(email.html, /Regards,/);
  assert.match(email.html, /Gamdir Operations Team\./);
});

test("promotion greetings use each worker's name or a neutral fallback, never Samuel by default", () => {
  for (const workerName of [null, "", " \t "]) {
    const email = renderTierPromotionEmail({ workerName, tier: 2 });
    assert.match(email.text, /^Dear Contributor,/);
    assert.doesNotMatch(email.text + email.html, /Samuel/);
  }
  assert.match(renderTierPromotionEmail({ workerName: "Ada Lovelace", tier: 2 }).text, /^Dear Ada,/);
  assert.match(renderTierPromotionEmail({ workerName: "<Ada>", tier: 2 }).html, /Dear &lt;Ada&gt;,/);
});

test("Tier 1 and Tier 3 promotion emails describe the correct next step, including the generic email dispatcher", () => {
  assert.match(renderTierPromotionEmail({ workerName: "Ada", tier: 1 }).text, /reach Tier 2/);
  const email = renderEmailForKind("tier_promoted", { workerName: "Ada", tier: 3 });
  assert.match(email.text, /promoted to Tier 3 on Gamdir/);
  assert.match(email.text, /Keep up the excellent work\./);
  assert.doesNotMatch(email.text + email.html, /reach Tier [34]/);
});

test("loaded Tier 0 and null-tier profiles promote to Tier 1, not Tier 2; Tier 3 is the maximum", async () => {
  for (const tier of [0, null, 1, 2, 3, 4, 5]) {
    const page = await renderUsers({ tier });
    assert.match(page.text, new RegExp(`Tier ${tier ?? 0}`));
    assert.equal(page.promotions.length, (tier ?? 0) >= 3 ? 0 : 1);
    if ((tier ?? 0) < 3) {
      const target = inspect(page.promotions[0]).nodes.find((node) => node.props.name === "target_tier");
      assert.equal(target?.props.value, (tier ?? 0) + 1);
    } else assert.match(page.text, tier === 3 ? /Tier 3 maximum/ : /no further promotion available/);
  }
});

test("missing, invalid, and failed profile lookups cannot fabricate a tier or expose promotion controls", async () => {
  for (const options of [{ missing: true }, { profileError: true, tier: 2 }, { tier: -1 }, { tier: 6 }, { tier: NaN }, { tier: "2" }]) {
    const page = await renderUsers(options);
    assert.equal(page.promotions.length, 0);
    assert.match(page.text, /Tier unavailable/);
    assert.doesNotMatch(page.text, /Tier 3 maximum/);
    if (options.missing || options.profileError) {
      assert.equal(page.networkControls.length, 0);
      assert.match(page.text, /Network data unavailable/);
    }
  }
});

test("failed IP-ban lookup removes network controls without disabling a separately confirmed tier", async () => {
  const failed = await renderUsers({ ipBanError: true, tier: 1 });
  assert.equal(failed.networkControls.length, 0);
  assert.equal(failed.promotions.length, 1);
  assert.match(failed.text, /IP-ban status could not be confirmed/);
  const healthy = await renderUsers({ banned: true });
  assert.equal(healthy.networkControls.length, 1);
  assert.equal(healthy.networkControls[0].props.banned, true);
});

test("tier action rejects malformed targets instead of parsing or truncating them into valid promotions", async () => {
  for (const target_tier of ["", "0", "4", "2x", "2.5", "2e0", "02", "20", "2evil"]) {
    const harness = adminHarness();
    await assert.rejects(harness.actions.promoteWorkerTier(form({ user_id: workerId, target_tier, tier_note: "Reviewed consistent task quality" })), /REDIRECT:\/admin\/users\?error=tier_promotion/);
    assert.equal(harness.calls.length, 0);
    assert.equal(harness.emails.length, 0);
  }
});

test("promotion RPC failure never sends a success email; confirmed Tier 3 uses the target tier and neutral fallback", async () => {
  const failed = adminHarness({ rpcError: "tier_promotion_order" });
  const input = form({ user_id: workerId, target_tier: "3", tier_note: "Reviewed consistent task quality" });
  await assert.rejects(failed.actions.promoteWorkerTier(input), /REDIRECT:\/admin\/users\?error=tier_order/);
  assert.equal(failed.emails.length, 0);
  const success = adminHarness();
  await assert.rejects(success.actions.promoteWorkerTier(input), /REDIRECT:\/admin\/users\?updated=tier&mail=sent/);
  assert.equal(success.calls[0].args.p_target_tier, 3);
  assert.equal(success.emails.length, 1);
  assert.match(success.emails[0].rendered.text, /^Dear Contributor,/);
  assert.doesNotMatch(success.emails[0].rendered.text, /reach Tier 3/);
});

test("Binance server validation rejects arbitrary text, malformed emails, controls, and oversized destinations before encryption or storage", async () => {
  const harness = payoutHarness();
  for (const destination of invalidDestinations) {
    await assert.rejects(harness.actions.savePayoutMethod(form({ method_type: "Binance Pay (USDT)", binance_id_or_email: destination })), /REDIRECT:\/dashboard\/payouts\?error=invalid_method/);
  }
  assert.equal(harness.encrypted.length, 0);
  assert.equal(harness.writes.length, 0);
});

test("Binance numeric IDs preserve leading zeros and email destinations are trimmed and normalized", async () => {
  for (const [input, expected] of [["000123456", "000123456"], [" Alice+payments@Example.Test ", "alice+payments@example.test"]]) {
    const harness = payoutHarness();
    await assert.rejects(harness.actions.savePayoutMethod(form({ method_type: "Binance Pay (USDT)", binance_id_or_email: input })), /REDIRECT:\/dashboard\/payouts\?saved=method/);
    assert.equal(harness.encrypted[0].binance_id_or_email, expected);
    assert.equal(harness.writes[0].method_type, "Binance Pay (USDT)");
    assert.equal(harness.writes[0].details, "encrypted-synthetic-destination");
  }
});

test("Binance form preserves the saved selection and enforces the numeric-ID-or-email rule in the browser", () => {
  const component = loadModule("components/payout-method-form.tsx", {
    react: { useState: (initial: unknown) => [initial, () => null] },
    "@/app/dashboard/payouts/actions": { savePayoutMethod: () => null },
  });
  const page = inspect(component.PayoutMethodForm({ savedMethod: "Binance Pay (USDT)" }));
  const input = page.nodes.find((node) => node.props.name === "binance_id_or_email")!;
  assert.ok(input);
  assert.equal(input.props.maxLength, 254);
  const pattern = new RegExp(`^(?:${input.props.pattern})$`, "v");
  assert.equal(pattern.test("12345678"), true);
  assert.equal(pattern.test("alice@example.test"), true);
  for (const destination of invalidDestinations.filter((value) => !value.includes("\u0000"))) assert.equal(pattern.test(destination), false, destination);
  assert.match(page.text, /not a wallet address/);
});

test("withdrawal action rechecks qualification and fails closed on false, malformed, failed, and thrown lookups", async () => {
  for (const options of [{ qualification: false }, { qualification: null }, { qualification: "true" }, { qualificationError: true }, { qualificationThrows: true }]) {
    const harness = payoutHarness(options);
    await assert.rejects(harness.actions.requestPayout(form({ amount_usd: "10.00" })), /REDIRECT:\/dashboard\/payouts\?error=(qualification|request)/);
    assert.equal(harness.calls.length, 1);
    assert.equal(harness.calls[0].name, "gamdir_qualification_is_complete");
    assert.equal(harness.calls[0].args.p_user_id, workerId);
  }
});

test("qualified withdrawals keep exact-cent values and retain one-per-Wednesday and Wednesday-only errors", async () => {
  for (const [error, redirect] of [[undefined, "updated=requested"], ["payout_one_per_wednesday", "error=one_per_wednesday"], ["payout_wednesday_only", "error=wednesday"]]) {
    const harness = payoutHarness({ requestError: error });
    await assert.rejects(harness.actions.requestPayout(form({ amount_usd: "12.3" })), new RegExp(`REDIRECT:/dashboard/payouts\\?${redirect}`));
    assert.equal(harness.calls[1].name, "create_gamdir_payout_request");
    assert.equal(harness.calls[1].args.p_amount, "12.30");
  }
});

test("admin approval and paid actions accept encrypted Binance snapshots but reject missing keys and unknown methods", async () => {
  for (const next_status of ["approved", "paid"]) {
    const harness = adminHarness();
    await assert.rejects(harness.actions.updatePayoutStatus(form({ payout_id: workerId, next_status, provider_reference: "synthetic-reference", reviewer_note: "Destination and transfer reviewed" })), /REDIRECT:\/admin\/payouts\?updated=payout/);
    assert.equal(harness.decryptCalls, 1);
    assert.equal(harness.calls[0].name, "admin_review_gamdir_payout");
  }
  for (const options of [{ decryptFails: true }, { method: "Unknown provider" }]) {
    const harness = adminHarness(options);
    await assert.rejects(harness.actions.updatePayoutStatus(form({ payout_id: workerId, next_status: "approved", reviewer_note: "Destination and transfer reviewed" })), /REDIRECT:\/admin\/payouts\?error=payout_details/);
    assert.equal(harness.calls.length, 0);
  }
});

test("admin payout UI displays the Binance snapshot destination instead of a nonexistent Airtm email", async () => {
  const db = {
    from(table: string) {
      if (table === "gamdir_accounts") return query({ data: [{ id: workerId, email: "worker@example.test" }], error: null });
      assert.equal(table, "gamdir_payouts");
      return query({ data: [{ id: workerId, user_id: workerId, amount_usd: 10, status: "pending", provider_reference: null, created_at: timestamp, reviewer_note: null, reviewed_at: null, payout_method_type_snapshot: "Binance Pay (USDT)", payout_method_details_snapshot: "encrypted", request_origin: "worker_request" }], count: 1, error: null });
    },
  };
  const page = loadModule("app/admin/payouts/page.tsx", {
    "@/lib/admin": { requireAdmin: async () => ({ userId: "synthetic-admin" }) },
    "@/lib/db": { adminDb: () => db },
    "@/lib/currency": { formatUsd: () => "$10.00" },
    "@/lib/payout-crypto": { decryptPayoutDetails: () => ({ binance_id_or_email: "alice@example.test" }) },
    "@/lib/admin-messages": {},
    "../notice": { default: "AdminNotice" },
    "@/components/admin/ui": { ...ui, formatDateTime: () => "synthetic-date", fieldClass: "" },
    "../actions": { updatePayoutStatus: () => null },
    "../data": { PAGE_SIZE: 25, pageIndex: () => 0 },
  });
  const rendered = inspect(await page.default({ searchParams: Promise.resolve({}) }), true);
  assert.match(rendered.text, /Binance ID or email alice@example\.test/);
  assert.doesNotMatch(rendered.text, /Airtm email|Not supplied/);
});

test("permanent rejection and technical release use different confirmed, versioned RPCs and cannot silently substitute for one another", async () => {
  for (const [actionName, idKey, versionKey, rpcName] of [
    ["rejectTaskSubmissionPermanently", "submission_id", "submitted_at", "admin_reject_gamdir_task_submission_permanently"],
    ["releaseTaskAssignment", "assignment_id", "updated_at", "admin_release_gamdir_task_assignment"],
  ]) {
    const harness = adminHarness();
    const values = { [idKey]: workerId, [versionKey]: timestamp, reviewer_note: "Media or review reason recorded", confirmed: "1" };
    await assert.rejects(harness.actions[actionName](form({ ...values, confirmed: "0" })), /REDIRECT:.*error=task_control_confirmation/);
    assert.equal(harness.calls.length, 0);
    await assert.rejects(harness.actions[actionName](form(values)), /REDIRECT:.*updated=/);
    assert.equal(harness.calls.length, 1);
    assert.equal(harness.calls[0].name, rpcName);
    assert.equal(harness.calls[0].args[actionName.startsWith("release") ? "p_expected_updated_at" : "p_expected_submitted_at"], timestamp);
  }
});

test("dashboard preserves Tier 0 during qualification, renders the stored promotion notice, and fails closed when the profile is unavailable", async () => {
  const readTiers: number[] = [];
  let profileError = false;
  const notice = "Congratulations! You have been promoted to Tier 2.";
  const db = {
    from(table: string) {
      if (table === "gamdir_profiles") return query({ data: { email: "worker@example.test", tier_level: 0, tier_promotion_notice: notice, role: "worker", wallet_balance_usd: 0 }, error: profileError ? { message: "network error" } : null });
      return query({ data: table === "gamdir_verifications" ? null : [], error: null, count: 0 });
    },
    rpc: async () => ({ data: [], error: null }),
  };
  const page = loadModule("app/dashboard/page.tsx", {
    "next/link": { default: "Link" },
    "next/navigation": redirects,
    "@/components/task-card": { TaskCard: "TaskCard" },
    "@/components/worker-catalog": { taskCardView: () => ({}) },
    "@/components/worker-navigation": { WorkerNavigation: "WorkerNavigation" },
    "@/components/worker-qualification": { getWorkerQualification: async (_userId: string, tier: number) => { readTiers.push(tier); return { qualified: false, unavailable: false, document: null, attempt: null }; } },
    "@/components/verification-modal": { VerificationModalProvider: "VerificationModalProvider" },
    "@/lib/db": { adminDb: () => db },
    "@/lib/currency": { formatUsd: () => "$0.00" },
    "@/lib/session": { currentUserId: async () => workerId },
    "@/components/worker-workspace": { WorkerRail: "WorkerRail" },
    "@/components/worker/progress-tracker": { ProgressTracker: "ProgressTracker" },
    "@/components/worker/rejection-banner": { RejectionBanner: "RejectionBanner" },
    "@/lib/qualification-steps": { nextQualificationStep: () => null, qualificationSteps: () => [], rejectionReason: () => null },
    "@/lib/interview-data": { getLatestInterview: async () => ({ record: null, error: false }) },
  });
  const rendered = inspect(await page.default({ searchParams: Promise.resolve({}) }));
  assert.deepEqual(readTiers, [0]);
  assert.match(rendered.text, /Congratulations! You have been promoted to Tier 2\./);
  assert.match(rendered.text, /Task reviews take up to 72 hours/);
  assert.match(rendered.text, /one request per Wednesday/);
  profileError = true;
  await assert.rejects(page.default({ searchParams: Promise.resolve({}) }), /dashboard_profile_unavailable/);
  assert.deepEqual(readTiers, [0]);
});
