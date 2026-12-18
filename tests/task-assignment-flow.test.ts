import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as assignment from "../lib/task-assignment";
import * as taskWork from "../lib/task-work";
import * as taskControl from "../app/admin/tasks/task-control-policy";

type Element = { type: unknown; props: Record<string, any> };
type Result = { data: any; error: any; count?: number };
type Call = { name: string; args: any };
type Read = { table: string; operations: Call[] };
const adminId = "11111111-1111-4111-8111-111111111111";
const workerId = "22222222-2222-4222-8222-222222222222";
const taskId = "33333333-3333-4333-8333-333333333333";
const assignmentId = "44444444-4444-4444-8444-444444444444";
const otherWorkerId = "55555555-5555-4555-8555-555555555555";
const jsx = (type: unknown, props: Element["props"]) => ({ type, props });
const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// Real application modules run with an import allowlist and synthetic services.
// No Supabase client, provider SDK, production session, or secrets are loaded.
function loadModule(path: string, imports: Record<string, unknown>, errors: unknown[][] = []): any {
  const js = ts.transpileModule(source(path), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  runInNewContext(js, {
    module, exports: module.exports, FormData, URLSearchParams,
    process: { env: {} },
    console: { error: (...args: unknown[]) => errors.push(args) },
    require(name: string) {
      if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "fragment" };
      assert.ok(Object.hasOwn(imports, name), `unexpected import in ${path}: ${name}`);
      return imports[name];
    },
  });
  return module.exports;
}

function query(result: Result, operations: Call[] = []): any {
  const promise = Promise.resolve(result);
  const builder: any = new Proxy({}, {
    get(_target, key) {
      if (key === "then") return promise.then.bind(promise);
      return (...args: unknown[]) => {
        operations.push({ name: String(key), args });
        return builder;
      };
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

function form(values: Record<string, string> = {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries({ task_id: taskId, user_id: workerId, ...values })) data.set(key, value);
  return data;
}

const redirects = { redirect(url: string): never { throw new Error(`REDIRECT:${url}`); } };
async function expectRedirect(pending: Promise<unknown>, url: string) {
  await assert.rejects(pending, (error: unknown) => {
    assert.equal((error as Error).message, `REDIRECT:${url}`);
    return true;
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function actionHarness(options: {
  session?: string | null;
  role?: string | null;
  profileError?: boolean;
  rpcError?: any;
  rpcGate?: ReturnType<typeof deferred<Result>>;
  delivery?: "sent" | "failed" | "skipped";
  email?: string | null;
  displayName?: string | null;
  task?: any;
} = {}) {
  const calls: Call[] = [];
  const reads: Read[] = [];
  const emails: any[] = [];
  const errors: unknown[][] = [];
  const events: string[] = [];
  const started = deferred<void>();
  const db = {
    from(table: string) {
      const read: Read = { table, operations: [] };
      reads.push(read);
      const results: Record<string, Result> = {
        gamdir_profiles: { data: { role: Object.hasOwn(options, "role") ? options.role : "admin" }, error: options.profileError ? { message: "synthetic lookup failure" } : null },
        gamdir_tasks: { data: Object.hasOwn(options, "task") ? options.task : { title: "Synthetic annotation batch", status: "open" }, error: null },
        gamdir_accounts: { data: { email: Object.hasOwn(options, "email") ? options.email : "worker@example.test", status: "active" }, error: null },
        gamdir_verifications: { data: { holder_name: options.displayName ?? "Synthetic Worker" }, error: null },
      };
      assert.ok(Object.hasOwn(results, table), `unexpected table: ${table}`);
      if (table === "gamdir_accounts" || table === "gamdir_verifications") {
        assert.ok(events.includes("rpc:success"), "contact lookup must happen after RPC success");
      }
      return query(results[table], read.operations);
    },
    async rpc(name: string, args: any) {
      assert.equal(name, "admin_assign_gamdir_task");
      calls.push({ name, args });
      events.push("rpc:start");
      started.resolve();
      const result = options.rpcGate ? await options.rpcGate.promise : { data: assignmentId, error: options.rpcError ?? null };
      events.push(result.error ? "rpc:failure" : "rpc:success");
      return result;
    },
  };
  const actions = loadModule("app/admin/actions.ts", {
    "next/navigation": redirects,
    "@/lib/db": { adminDb: () => db },
    "@/lib/session": { currentUserId: async () => Object.hasOwn(options, "session") ? options.session : adminId },
    "@/lib/payout-crypto": { decryptPayoutDetails: () => { throw new Error("payout decryption is not part of assignment"); } },
    "@/lib/task-assignment": assignment,
    "@/app/admin/tasks/task-control-policy": taskControl,
    "@/lib/email": { sendGamdirEmail: async (email: any) => {
      assert.ok(events.includes("rpc:success"), "email cannot precede committed RPC success");
      events.push("email:send");
      emails.push(email);
      return options.delivery ?? "sent";
    } },
  }, errors);
  return { actions, calls, reads, emails, errors, events, started: started.promise };
}

const mappedErrors = [
  ["task_tier_required", "/admin/tasks?error=assignment_tier#tasks"],
  ["worker_not_found", "/admin/tasks?error=assignment_worker_missing#tasks"],
  ["task_not_found", "/admin/tasks?error=assignment_task_missing#tasks"],
  ["assignment_due_date_invalid", "/admin/tasks?error=assignment_due_date#tasks"],
  ["worker_inactive", "/admin/tasks?error=assignment_inactive#tasks"],
  ["worker_not_qualified", "/admin/tasks?error=assignment_qualified#tasks"],
  ["worker_must_be_contributor", "/admin/tasks?error=assignment_admin#tasks"],
  ["task_rejected_permanent", "/admin/tasks?error=assignment_rejected#tasks"],
  ["task_not_open", "/admin/tasks?error=assignment_closed#tasks"],
  ["assignment_already_active", "/admin/tasks?error=assignment_active#tasks"],
  ["assignment_paid_work_protected", "/admin/tasks?error=task_release_paid#tasks"],
  ["voice_task_private_assignment_forbidden", "/admin/tasks?error=voice_assignment#tasks"],
  ["admin_required", "/dashboard"],
] as const;

for (const [message, url] of mappedErrors) {
  test(`assignTask preserves ${message} redirect and never sends email on failure`, async () => {
    const harness = actionHarness({ rpcError: { code: "P0001", message: `synthetic RPC exception: ${message}` } });
    await expectRedirect(harness.actions.assignTask(form()), url);
    assert.equal(harness.calls.length, 1);
    assert.equal(harness.emails.length, 0);
    assert.equal(harness.errors.length, 0);
    assert.equal(harness.reads.some((read) => ["gamdir_accounts", "gamdir_verifications"].includes(read.table)), false);
    assert.deepEqual(harness.events, ["rpc:start", "rpc:failure"]);
  });
}

test("successful assignTask links the RPC assignment UUID to task_assigned email strictly after RPC resolution", async () => {
  const rpcGate = deferred<Result>();
  const harness = actionHarness({ rpcGate });
  const pending = harness.actions.assignTask(form({ due_date: "2027-01-15", note: "  Synthetic priority batch  " }));
  const redirected = expectRedirect(pending, "/admin/tasks?updated=assigned&mail=sent#tasks");
  await harness.started;
  assert.equal(harness.emails.length, 0);
  assert.deepEqual(harness.events, ["rpc:start"]);
  rpcGate.resolve({ data: assignmentId, error: null });
  await redirected;
  assert.deepEqual(harness.events, ["rpc:start", "rpc:success", "email:send"]);
  assert.equal(harness.calls.length, 1);
  assert.deepEqual({ ...harness.calls[0].args }, {
    p_admin_id: adminId, p_task_id: taskId, p_user_id: workerId,
    p_due_at: "2027-01-15T23:59:59.000Z", p_note: "Synthetic priority batch",
  });
  assert.equal(harness.emails.length, 1);
  const email = harness.emails[0];
  assert.equal(email.to, "worker@example.test");
  assert.equal(email.userId, workerId);
  assert.equal(email.kind, "task_assigned");
  assert.equal(email.relatedId, assignmentId);
  assert.notEqual(email.relatedId, taskId);
  assert.equal(taskControl.isTaskControlId(email.relatedId), true);
  assert.equal(email.data.workerName, "Synthetic Worker");
  assert.equal(email.data.taskTitle, "Synthetic annotation batch");
  assert.equal(email.data.dueDate, new Date("2027-01-15T23:59:59.000Z").toLocaleDateString("en-US", { dateStyle: "medium" }));
});

for (const delivery of ["sent", "failed", "skipped"] as const) {
  test(`assignTask preserves successful assignment and mail=${delivery} provider outcome`, async () => {
    const harness = actionHarness({ delivery });
    await expectRedirect(harness.actions.assignTask(form()), `/admin/tasks?updated=assigned&mail=${delivery}#tasks`);
    assert.equal(harness.calls.length, 1);
    assert.equal(harness.emails.length, 1);
    assert.equal(harness.emails[0].relatedId, assignmentId);
    assert.equal(harness.emails[0].data.dueDate, null);
    assert.equal(harness.calls[0].args.p_due_at, null);
    assert.equal(harness.calls[0].args.p_note, null);
  });
}

test("missing contact skips email without changing the committed assignment outcome", async () => {
  const harness = actionHarness({ email: null });
  await expectRedirect(harness.actions.assignTask(form()), "/admin/tasks?updated=assigned#tasks");
  assert.equal(harness.calls.length, 1);
  assert.equal(harness.emails.length, 0);
});

test("a successful authoritative RPC uses a safe task-title fallback when optional task metadata is absent", async () => {
  const harness = actionHarness({ task: null });
  await expectRedirect(harness.actions.assignTask(form()), "/admin/tasks?updated=assigned&mail=sent#tasks");
  assert.equal(harness.emails[0].data.taskTitle, "Assigned task");
});

test("malformed task and worker UUID inputs stop before task lookup, RPC, or email", async () => {
  const invalidIds = ["", "synthetic-id", "../../admin", `${workerId}suffix`, "22222222-2222-4222-8222-22222222222", "22222222-2222-4222-8222-22222222222g"];
  for (const key of ["task_id", "user_id"]) {
    for (const id of invalidIds) {
      const harness = actionHarness();
      await expectRedirect(harness.actions.assignTask(form({ [key]: id })), "/admin/tasks?error=assignment_invalid#tasks");
      assert.equal(harness.calls.length, 0, `${key}: ${id}`);
      assert.equal(harness.emails.length, 0);
      assert.deepEqual(harness.reads.map((read) => read.table), ["gamdir_profiles"]);
    }
  }
});

test("invalid local due dates fail before RPC or email; an omitted date remains optional", async () => {
  for (const due_date of ["not-a-date", "2027-13-01", "2027-00-10", "2027-01-00", "2027/01/01", "2027-1-01"]) {
    const harness = actionHarness();
    await expectRedirect(harness.actions.assignTask(form({ due_date })), "/admin/tasks?error=assignment_due_date#tasks");
    assert.equal(harness.calls.length, 0, due_date);
    assert.equal(harness.emails.length, 0);
  }
});

test("missing session redirects to login without any database read, RPC, or email", async () => {
  const harness = actionHarness({ session: null });
  await expectRedirect(harness.actions.assignTask(form({ admin_id: adminId, role: "admin" })), "/login");
  assert.equal(harness.reads.length, 0);
  assert.equal(harness.calls.length, 0);
  assert.equal(harness.emails.length, 0);
});

test("non-admin, missing-role, and failed admin lookups fail closed even with spoofed admin form values", async () => {
  for (const options of [{ role: "worker" }, { role: null }, { profileError: true, role: "admin" }]) {
    const harness = actionHarness(options);
    await expectRedirect(harness.actions.assignTask(form({ admin_id: adminId, p_admin_id: adminId, role: "admin" })), "/dashboard");
    assert.deepEqual(harness.reads.map((read) => read.table), ["gamdir_profiles"]);
    assert.equal(harness.calls.length, 0);
    assert.equal(harness.emails.length, 0);
  }
});

test("assignTask obtains p_admin_id only from the authenticated session and ignores spoofed input", async () => {
  const harness = actionHarness();
  await expectRedirect(harness.actions.assignTask(form({ admin_id: otherWorkerId, p_admin_id: otherWorkerId, reviewer_id: otherWorkerId, role: "admin" })), "/admin/tasks?updated=assigned&mail=sent#tasks");
  assert.equal(harness.calls[0].args.p_admin_id, adminId);
  const profileRead = harness.reads.find((read) => read.table === "gamdir_profiles")!;
  assert.deepEqual(profileRead.operations.find((op) => op.name === "eq")?.args, ["id", adminId]);
});

test("unknown assignment errors use a generic redirect and safe code-only diagnostics without raw provider details", async () => {
  const raw = "synthetic confidential provider detail, token=TEST_SECRET_123, worker@example.test";
  const harness = actionHarness({ rpcError: { code: "XX000", message: raw, details: raw, hint: raw } });
  await expectRedirect(harness.actions.assignTask(form({ note: "Synthetic private worker note" })), "/admin/tasks?error=assignment#tasks");
  assert.equal(harness.emails.length, 0);
  assert.equal(harness.errors.length, 1);
  assert.equal(harness.errors[0][0], "Gamdir task assignment RPC failed");
  const metadata = harness.errors[0][1] as Record<string, unknown>;
  assert.equal(metadata.code, "XX000");
  assert.deepEqual(Object.keys(metadata).sort(), ["code", "taskId"]);
  assert.equal(metadata.taskId, taskId);
  assert.doesNotMatch(JSON.stringify(harness.errors), /TEST_SECRET_123|worker@example\.test|confidential|private worker note|details|hint/);
});

test("tier helper rejects below-tier paid workers, permits equal and higher tiers, and exempts samples", () => {
  const below = assignment.assignmentTierEligibility(0, 2, false);
  assert.equal(below.ok, false);
  assert.match(below.reason!, /Tier 2.*Tier 0/);
  assert.match(below.reason!, /User Management/);
  assert.deepEqual(assignment.assignmentTierEligibility(2, 2, false), { ok: true, reason: null });
  assert.deepEqual(assignment.assignmentTierEligibility(3, 2, false), { ok: true, reason: null });
  for (const tier of [null, undefined, "2", NaN, Infinity, -1, 1.5, 6]) {
    const result = assignment.assignmentTierEligibility(tier, 2, false);
    assert.equal(result.ok, false, String(tier));
    assert.match(result.reason!, /could not be verified/);
    assert.deepEqual(assignment.assignmentTierEligibility(tier, null, true), { ok: true, reason: null });
  }
  for (const tier of [null, undefined, "2", NaN, 0, 4, 1.5]) {
    assert.equal(assignment.assignmentTierEligibility(3, tier, false).ok, false, String(tier));
  }
  assert.equal(assignment.assignmentErrorMessage("task_tier_required").includes("tier requirement"), true);
  assert.doesNotMatch(assignment.assignmentErrorMessage("unknown synthetic secret"), /secret/);
});

function worker(tier: number | null, id = workerId) {
  return { user_id: id, email: "worker@example.test", display_name: "Synthetic Worker", certificate_id: null, assessment_score: null, active_assignments: 0, qualified: true, identity_status: "approved", tier_level: tier };
}

type DialogProps = { taskId: string; taskTitle: string; taskStatus: string; taskKind: "standard" | "voice_conversation"; taskTier: number; isSample: boolean; workers: ReturnType<typeof worker>[] };
const dialogProps: DialogProps = { taskId, taskTitle: "Synthetic task", taskStatus: "open", taskKind: "standard", taskTier: 2, isSample: false, workers: [worker(2)] };
function dialogHarness(props: DialogProps = dialogProps) {
  const states: unknown[] = [];
  let index = 0;
  let currentProps = props;
  const component = loadModule("components/admin/task-actions.tsx", {
    "next/link": { default: "Link" },
    react: {
      useMemo: (factory: () => unknown) => factory(),
      useState(initial: unknown) {
        const slot = index++;
        if (!(slot in states)) states[slot] = initial;
        return [states[slot], (next: unknown) => { states[slot] = next; }];
      },
    },
    "@/app/admin/actions": { assignTask: () => null, setTaskArchived: () => null, setTaskMarketplaceVisibility: () => null },
    "@/components/admin/dialog": { Modal: (props: any) => props.open ? props.children : null, SubmitButton: "SubmitButton" },
    "@/components/admin/ui": { fieldClass: "", primaryButton: "", quietButton: "", secondaryButton: "" },
    "@/lib/task-assignment": assignment,
  });
  const render = (nextProps?: DialogProps) => {
    if (nextProps) currentProps = nextProps;
    index = 0;
    return inspect(component.AssignTaskDialog(currentProps), true);
  };
  const open = () => {
    const launcher = render().nodes.find((node) => node.type === "button" && node.props["aria-haspopup"] === "dialog")!;
    assert.equal(launcher.props.disabled, false);
    launcher.props.onClick();
    return render();
  };
  return { render, open };
}

const radios = (view: ReturnType<typeof inspect>) => view.nodes.filter((node) => node.type === "input" && node.props.type === "radio");
const submit = (view: ReturnType<typeof inspect>) => view.nodes.find((node) => node.type === "SubmitButton")!;

test("actual paid-task dialog disables below-tier and unavailable worker radios while equal and higher tiers stay enabled", () => {
  const tiers = [0, 1, null, 2, 3, 5];
  const workers = tiers.map((tier, index) => worker(tier, `66666666-6666-4666-8666-${String(index).padStart(12, "0")}`));
  const harness = dialogHarness({ ...dialogProps, workers });
  const view = harness.open();
  assert.deepEqual(radios(view).map((radio) => radio.props.disabled), [true, true, true, false, false, false]);
  assert.match(view.text, /Paid task: Tier 2 or higher required/);
  assert.match(view.text, /Tier unavailable/);
  assert.match(view.text, /could not be verified/);
  assert.match(view.text, /User Management/);
  assert.equal(submit(view).props.disabled, true);
  radios(view)[3].props.onChange();
  const selected = harness.render();
  assert.equal(submit(selected).props.disabled, false);
  assert.equal(selected.nodes.find((node) => node.props.name === "user_id")?.props.value, workers[3].user_id);
  assert.equal(radios(selected)[3].props.checked, true);
});

test("actual sample dialog exempts low and unavailable tiers and allows selection without a promotion", () => {
  const harness = dialogHarness({ ...dialogProps, isSample: true, workers: [worker(0), worker(null, otherWorkerId)] });
  const view = harness.open();
  assert.deepEqual(radios(view).map((radio) => radio.props.disabled), [false, false]);
  assert.match(view.text, /Practice task: no paid-task tier requirement/);
  assert.doesNotMatch(view.text, /Paid task: Tier|Choose an eligible worker|could not be verified/);
  radios(view)[1].props.onChange();
  assert.equal(submit(harness.render()).props.disabled, false);
});

test("dialog rechecks selected worker eligibility after props change and cannot submit a now-unavailable tier", () => {
  const harness = dialogHarness();
  radios(harness.open())[0].props.onChange();
  assert.equal(submit(harness.render()).props.disabled, false);
  const changed = harness.render({ ...dialogProps, workers: [worker(null)] });
  assert.equal(radios(changed)[0].props.disabled, true);
  assert.equal(submit(changed).props.disabled, true);
});

test("closed and voice-conversation tasks cannot open private assignment controls", () => {
  for (const props of [{ ...dialogProps, taskStatus: "archived" }, { ...dialogProps, taskKind: "voice_conversation" as const }]) {
    const view = dialogHarness(props).render();
    const launcher = view.nodes.find((node) => node.type === "button" && node.props["aria-haspopup"] === "dialog")!;
    assert.equal(launcher.props.disabled, true);
    assert.equal(radios(view).length, 0);
  }
});

const ui = Object.fromEntries(["Badge", "Card", "Empty", "ErrorBanner", "PageHeader", "Pager", "TableHead", "TableShell"].map((name) => [name, name]));
async function renderTaskLibrary(options: { workers?: any[]; profiles?: any[]; profileError?: boolean; workerError?: boolean } = {}) {
  const reads: Read[] = [];
  const calls: Call[] = [];
  const workerRows = options.workers ?? [worker(2), worker(0, otherWorkerId)];
  const task = { id: taskId, title: "Synthetic task", description: null, instructions: "Synthetic instructions", category_id: null, category_name: null, tier_requirement: 2, pay_rate_usd: 1, is_sample: false, status: "open", marketplace_visible: false, task_kind: "standard", archived_at: null, created_at: "2026-12-15T12:00:00Z", assigned_count: 0, active_count: 0, completed_count: 0, total_count: 1, work_type: "text", project_code: null, pending_review_count: 0, media_url: null, source_text: "Synthetic source", label_set: [], requires_upload: false };
  const db = {
    from(table: string) {
      const read: Read = { table, operations: [] };
      reads.push(read);
      const allowed = ["gamdir_categories", "gamdir_tasks", "gamdir_task_assignments", "gamdir_task_submissions", "gamdir_profiles", "gamdir_task_media_errors"];
      assert.ok(allowed.includes(table), `unexpected library table: ${table}`);
      const data = table === "gamdir_profiles" ? options.profiles ?? [{ id: workerId, tier_level: 2 }, { id: otherWorkerId, tier_level: 0 }] : [];
      return query({ data, error: table === "gamdir_profiles" && options.profileError ? { message: "synthetic profile failure" } : null, count: 0 }, read.operations);
    },
    async rpc(name: string, args: any) {
      calls.push({ name, args });
      if (name === "search_gamdir_workers") return { data: workerRows, error: options.workerError ? { message: "synthetic worker lookup failure" } : null };
      assert.equal(name, "list_gamdir_admin_task_library_v3");
      return { data: [task], error: null };
    },
  };
  const pagination = loadModule("app/admin/data.ts", { "@/lib/db": { adminDb: () => db } });
  const page = loadModule("app/admin/tasks/page.tsx", {
    "next/link": { default: "Link" },
    "@/lib/admin": { requireAdmin: async () => ({ userId: adminId }) },
    "@/lib/db": { adminDb: () => db },
    "@/lib/currency": { formatUsd: () => "$1.00" },
    "@/lib/admin-messages": { adminErrorCopy: {}, adminUpdatedCopy: {}, mailSuffixCopy: () => "" },
    "@/lib/task-work": taskWork,
    "../notice": { default: "AdminNotice" },
    "@/components/admin/ui": { ...ui, fieldClass: "", formatDateTime: () => "Synthetic date" },
    "@/components/admin/task-actions": { AssignTaskDialog: "AssignTaskDialog", ArchiveTaskButton: "ArchiveTaskButton", TaskMarketplaceVisibilityButton: "TaskMarketplaceVisibilityButton" },
    "@/components/admin/task-form": { CreateTaskDialog: "CreateTaskDialog", EditTaskDialog: "EditTaskDialog", ImportTasksDialog: "ImportTasksDialog" },
    "../data": pagination,
  });
  const view = inspect(await page.default({ searchParams: Promise.resolve({ page: "2" }) }));
  const dialog = view.nodes.find((node) => node.type === "AssignTaskDialog")!;
  assert.ok(dialog);
  return { ...view, reads, calls, dialog };
}

test("actual task library enriches only authorized worker IDs in one bounded profile read and passes stored tiers to dialog", async () => {
  const page = await renderTaskLibrary({ profiles: [{ id: workerId, tier_level: 2 }, { id: otherWorkerId, tier_level: 0 }, { id: assignmentId, tier_level: 3 }] });
  const search = page.calls.find((call) => call.name === "search_gamdir_workers")!;
  assert.equal(search.args.p_admin_id, adminId);
  assert.equal(search.args.p_limit, 500);
  const library = page.calls.find((call) => call.name === "list_gamdir_admin_task_library_v3")!;
  assert.equal(library.args.p_limit, 25);
  assert.equal(library.args.p_offset, 50);
  const reads = page.reads.filter((read) => read.table === "gamdir_profiles");
  assert.equal(reads.length, 1);
  assert.deepEqual(reads[0].operations.find((op) => op.name === "select")?.args, ["id,tier_level"]);
  const ids = reads[0].operations.find((op) => op.name === "in")?.args;
  assert.equal(ids?.[0], "id");
  assert.deepEqual(Array.from(ids?.[1] ?? []), [workerId, otherWorkerId]);
  assert.deepEqual(reads[0].operations.find((op) => op.name === "limit")?.args, [500]);
  assert.deepEqual(Array.from(page.dialog.props.workers, (row: any) => row.tier_level), [2, 0]);
  assert.equal(page.dialog.props.taskTier, 2);
  assert.equal(page.dialog.props.isSample, false);
});

test("library does not query all profiles when the authorized worker search is empty", async () => {
  const page = await renderTaskLibrary({ workers: [] });
  assert.equal(page.reads.some((read) => read.table === "gamdir_profiles"), false);
  assert.equal(page.dialog.props.workers.length, 0);
});

test("missing, malformed, and errored profile enrichment fails closed rather than inventing an assignable tier", async () => {
  for (const options of [
    { profiles: [] },
    { profiles: [{ id: workerId, tier_level: "2" }] },
    { profiles: [{ id: workerId, tier_level: 6 }] },
    { profiles: [{ id: workerId, tier_level: 1.5 }] },
    { profileError: true },
  ]) {
    const page = await renderTaskLibrary(options);
    assert.equal(page.dialog.props.workers[0].tier_level, null);
    const renderedDialog = dialogHarness(page.dialog.props as DialogProps).open();
    assert.equal(radios(renderedDialog)[0].props.disabled, true);
    if (options.profileError) assert.match(page.text, /Worker eligibility could not be verified/);
  }
});
