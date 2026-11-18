import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import ts from "typescript";

type Element = { type: unknown; props: Record<string, unknown> };
type Options = {
  tier?: number;
  qualification?: boolean | null;
  qualificationError?: boolean;
  qualificationThrows?: boolean;
  method?: boolean;
  available?: number;
};

// Evaluate the actual server component with deterministic read-only data and
// simple JSX elements, without a live database, Next server, or browser.
async function renderPage(options: Options = {}) {
  const userId = "synthetic-user";
  const methodComponent = () => null;
  const navigationComponent = () => null;
  const requestPayout = () => null;
  const data: Record<string, { data: unknown; error: unknown }> = {
    gamdir_profiles: { data: { email: "worker@example.test", tier_level: options.tier ?? 1, role: "worker" }, error: null },
    gamdir_payout_methods: { data: options.method === false ? null : { method_type: "Wise" }, error: null },
    gamdir_payouts: { data: [{ id: "history", amount_usd: 5, status: "paid", created_at: "2026-11-01T00:00:00Z", paid_at: null, provider_reference: "synthetic-reference" }], error: null },
  };
  const db = {
    from(table: string) {
      const result = data[table];
      assert.ok(result, `unexpected table ${table}`);
      return { select: () => ({ eq: () => ({
        maybeSingle: async () => result,
        order: () => ({ limit: async () => result }),
      }) }) };
    },
    async rpc(name: string, args: { p_user_id: string }) {
      assert.equal(args.p_user_id, userId);
      if (name === "get_gamdir_payout_summary") {
        return { data: [{ wallet_balance_usd: 100, reserved_usd: 0, available_usd: options.available ?? 100 }], error: null };
      }
      assert.equal(name, "gamdir_qualification_is_complete");
      if (options.qualificationThrows) throw new Error("unavailable");
      return { data: options.qualification === undefined ? true : options.qualification, error: options.qualificationError ? { message: "unavailable" } : null };
    },
  };
  const jsx = (type: unknown, props: Record<string, unknown>) => ({ type, props });
  const fakeRequire = (name: string) => {
    switch (name) {
      case "react/jsx-runtime": return { jsx, jsxs: jsx, Fragment: "fragment" };
      case "next/link": return { __esModule: true, default: "link" };
      case "next/navigation": return { redirect: () => { throw new Error("unexpected redirect"); } };
      case "@/components/payout-method-form": return { PayoutMethodForm: methodComponent };
      case "@/components/worker-navigation": return { WorkerNavigation: navigationComponent };
      case "@/lib/db": return { adminDb: () => db };
      case "@/lib/session": return { currentUserId: async () => userId };
      case "./actions": return { requestPayout };
      default: throw new Error(`unexpected import ${name}`);
    }
  };
  const source = readFileSync("app/dashboard/payouts/page.tsx", "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
  const module = { exports: {} as { default: (args: unknown) => Promise<Element> } };
  runInNewContext(js, { module, exports: module.exports, require: fakeRequire });
  const root = await module.exports.default({ searchParams: Promise.resolve({}) });
  const nodes: Element[] = [];
  const text: string[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (typeof value === "string" || typeof value === "number") { text.push(String(value)); return; }
    if (value && typeof value === "object" && "type" in value && "props" in value) {
      const element = value as Element;
      nodes.push(element);
      visit(element.props.children);
    }
  };
  visit(root);
  return {
    text: text.join(" "),
    methodPresent: nodes.some((node) => node.type === methodComponent),
    requestPresent: nodes.some((node) => node.type === "form" && node.props.action === requestPayout),
  };
}

test("legacy tier alone cannot show the request form but method, balance, and history remain visible", async () => {
  const page = await renderPage({ tier: 1, qualification: false });
  assert.equal(page.requestPresent, false);
  assert.equal(page.methodPresent, true);
  assert.match(page.text, /Approved documents and an approved passing assessment/);
  assert.match(page.text, /\$100\.00/);
  assert.match(page.text, /synthetic-reference/);
});

test("request form requires both qualification and tier as well as a method and available balance", async () => {
  assert.equal((await renderPage({ tier: 0, qualification: true })).requestPresent, false);
  assert.equal((await renderPage({ tier: 1, qualification: true, method: false })).requestPresent, false);
  assert.equal((await renderPage({ tier: 1, qualification: true, available: 0 })).requestPresent, false);
  assert.equal((await renderPage({ tier: 1, qualification: true })).requestPresent, true);
});

test("qualification RPC error, thrown lookup, and malformed response fail closed without hiding other features", async () => {
  for (const options of [{ qualificationError: true }, { qualificationThrows: true }, { qualification: null }]) {
    const page = await renderPage(options);
    assert.equal(page.requestPresent, false);
    assert.equal(page.methodPresent, true);
    assert.match(page.text, /Qualification status is unavailable/);
    assert.match(page.text, /\$100\.00/);
    assert.match(page.text, /synthetic-reference/);
  }
});
