import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { adminDb } from "@/lib/db";
import { formatUsd } from "@/lib/currency";
import { adminErrorCopy, adminUpdatedCopy, mailSuffixCopy } from "@/lib/admin-messages";
import { countryName } from "@/lib/countries";
import AdminNotice from "../notice";
import { Badge, Card, Empty, ErrorBanner, PageHeader, Pager, TableHead, TableShell, fieldClass, formatDateTime } from "@/components/admin/ui";
import { AccountStatusDialog, BlockIpDialog, ReminderButton } from "@/components/admin/user-actions";
import { promoteWorkerTier, setWalletBalance } from "../actions";
import { PAGE_SIZE, pageIndex, searchTerm } from "../data";

export const metadata: Metadata = { title: "User management", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };

type Search = { error?: string; updated?: string; mail?: string; q?: string; page?: string };

type AdminUser = {
  user_id: string;
  email: string;
  display_name: string | null;
  certificate_id: string | null;
  assessment_score: number | null;
  wallet_balance_usd: number | string;
  status: string;
  role: string | null;
  created_at: string;
  ban_reason: string | null;
  document_status: string | null;
  qualified: boolean;
  total_count: number;
};

function documentTone(status: string | null): "green" | "amber" | "red" | "neutral" {
  if (status === "approved") return "green";
  if (status === "pending") return "amber";
  if (status === "rejected") return "red";
  return "neutral";
}

export default async function UserManagementPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { userId } = await requireAdmin();
  const params = await searchParams;
  const query = searchTerm(params.q);
  const page = pageIndex(params.page);
  const db = adminDb();
  const [usersResult, activeResult, bannedResult] = await Promise.all([
    db.rpc("list_gamdir_admin_users", { p_admin_id: userId, p_query: query || null, p_offset: page * PAGE_SIZE, p_limit: PAGE_SIZE }),
    db.from("gamdir_accounts").select("id", { count: "exact", head: true }).eq("status", "active"),
    db.from("gamdir_accounts").select("id", { count: "exact", head: true }).eq("status", "banned"),
  ]);

  const users = (usersResult.data ?? []) as AdminUser[];

  const networkResult = users.length
    ? await db.from("gamdir_profiles").select("id,last_ip,last_country,last_seen_at,tier_level").in("id", users.map((user) => user.user_id)).limit(100)
    : { data: [] as { id: string; last_ip: string | null; last_country: string | null; last_seen_at: string | null; tier_level: number | null }[], error: null };
  const networks = new Map((networkResult.error ? [] : networkResult.data ?? []).map((row) => [row.id, row]));
  const listedIps = [...new Set([...networks.values()].map((row) => row.last_ip).filter((ip): ip is string => Boolean(ip)))];
  const ipBanResult = listedIps.length
    ? await db.from("ip_bans").select("ip_address,is_active,banned_until").in("ip_address", listedIps).limit(100)
    : { data: [] as { ip_address: string; is_active: boolean; banned_until: string | null }[], error: null };
  const bannedIps = new Set((ipBanResult.data ?? []).filter((ban) => ban.is_active && (!ban.banned_until || Date.parse(ban.banned_until) > Date.now())).map((ban) => ban.ip_address.split("/")[0]));
  const total = users[0]?.total_count ? Number(users[0].total_count) : 0;
  const notice = params.updated ? `${adminUpdatedCopy[params.updated] ?? "Record updated."}${mailSuffixCopy(params.mail)}` : null;

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Operations / User management"
        title="People on Gamdir"
        description="Every account, its qualification state and its standing. Bans take effect immediately and revoke active sessions."
      />

      {params.error && <AdminNotice key={`error-${params.error}`} error message={adminErrorCopy[params.error] ?? "The account operation was not completed."} />}
      {notice && <AdminNotice key={`updated-${params.updated}-${params.mail}`} error={false} message={notice} />}
      {usersResult.error && <ErrorBanner>User records could not be loaded. A blank table is not proof that no accounts exist.</ErrorBanner>}
      {networkResult.error && <ErrorBanner>Profile and network data could not be loaded. Tier promotion and IP controls are unavailable until you refresh successfully.</ErrorBanner>}
      {ipBanResult.error && <ErrorBanner>IP-ban status could not be confirmed. IP controls are unavailable until you refresh successfully.</ErrorBanner>}

      <section aria-label="Account summary" className="grid gap-3 sm:grid-cols-3">
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Accounts</p><p className="mt-2 font-mono text-2xl text-white">{usersResult.error ? "—" : total || (query ? "0" : users.length)}</p></Card>
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Active</p><p className="mt-2 font-mono text-2xl text-white">{activeResult.error ? "—" : activeResult.count ?? 0}</p></Card>
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Banned</p><p className="mt-2 font-mono text-2xl text-white">{bannedResult.error ? "—" : bannedResult.count ?? 0}</p></Card>
      </section>

      <section id="users" className="scroll-mt-24">
        <form action="/admin/users" className="mb-4 flex flex-wrap items-end gap-3">
          <label className="min-w-0 flex-1 text-xs text-slate-300 sm:max-w-sm">
            Search by email or holder name
            <input name="q" defaultValue={query} maxLength={120} placeholder="worker@example.com" className={fieldClass} />
          </label>
          <button className="rounded-lg border border-white/12 px-4 py-2.5 text-xs text-slate-300 transition hover:text-white">Search</button>
          {query && <a href="/admin/users" className="pb-2.5 text-[11px] text-slate-500 hover:text-white">Clear</a>}
        </form>

        {usersResult.error ? (
          <Empty title="User records could not be loaded">Refresh before banning, reinstating or sending reminders.</Empty>
        ) : users.length === 0 ? (
          <Empty title={query ? "No accounts match that search" : "No accounts yet"}>Names appear only after an approved certificate provides a holder name.</Empty>
        ) : (
          <>
            <TableShell caption="All Gamdir accounts" minWidth={1080}>
              <TableHead columns={["User", "Status", "Network", "Qualification / tier", "Wallet", "Actions"]} />
              <tbody>
                {users.map((user) => {
                  const isAdmin = user.role === "admin";
                  const network = networks.get(user.user_id);
                  // A loaded profile's null tier is Tier 0, matching the RPC.
                  // A missing/failed profile is unknown, never an assumed Tier 1.
                  const storedTier = network ? network.tier_level ?? 0 : null;
                  const tier = typeof storedTier === "number" && Number.isInteger(storedTier) && storedTier >= 0 && storedTier <= 5 ? storedTier : null;
                  return (
                    <tr key={user.user_id} className="border-t border-white/[.06] align-top">
                      <td className="px-4 py-4">
                        <p className="text-sm font-medium text-white">{user.display_name || <span className="text-slate-500">Name not provided</span>}</p>
                        <p className="mt-1 max-w-64 truncate text-[11px] text-slate-400" title={user.email}>{user.email}</p>
                        <p className="mt-1 text-[10px] text-slate-600">{isAdmin ? "Administrator · " : ""}Joined {formatDateTime(user.created_at)}</p>
                      </td>
                      <td className="px-4 py-4">
                        <Badge tone={user.status === "banned" ? "red" : "green"}>{user.status}</Badge>
                        {user.ban_reason && <p className="mt-2 max-w-48 text-[10px] leading-4 text-slate-500">{user.ban_reason}</p>}
                      </td>
                      <td className="px-4 py-4">
                        {(() => {
                          if (!network) return <p className="text-[11px] text-slate-500">Network data unavailable</p>;
                          // Postgres inet values arrive with a /32 or /128 mask.
                          const ip = network?.last_ip?.split("/")[0] ?? null;
                          const country = network?.last_country ?? null;
                          return (
                            <div className="max-w-56 space-y-1.5">
                              <p className="font-mono text-[11px] text-slate-200">{ip ?? <span className="text-slate-600">No IP recorded</span>}</p>
                              <p className="text-[11px] text-slate-400">{country ? `${countryName(country)} (${country})` : <span className="text-slate-600">No country recorded</span>}</p>
                              {network?.last_seen_at && <p className="font-mono text-[10px] text-slate-600">Seen {formatDateTime(network.last_seen_at)}</p>}
                              {ip && !isAdmin && !ipBanResult.error && <div className="pt-0.5"><BlockIpDialog ip={ip} country={country} banned={bannedIps.has(ip)} /></div>}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone={documentTone(user.document_status)}>docs: {user.document_status ?? "none"}</Badge>
                          <Badge tone={user.qualified ? "green" : "neutral"}>{user.qualified ? "Qualified" : "Not qualified"}</Badge>
                          <Badge tone={tier === null ? "neutral" : "amber"}>{tier === null ? "Tier unavailable" : `Tier ${tier}`}</Badge>
                        </div>
                        <p className="mt-2 font-mono text-[10px] text-slate-500">{user.certificate_id ? `Cert ${user.certificate_id}` : "No certificate ID"} · Score {user.assessment_score == null ? "—" : `${user.assessment_score}/10`}</p>
                      </td>
                      <td className="px-4 py-4 font-mono text-xs text-slate-200">{formatUsd(user.wallet_balance_usd)}</td>
                      <td className="px-4 py-4">
                        {isAdmin ? (
                          <span className="text-[11px] text-slate-500">Protected administrator</span>
                        ) : (
                          <div className="space-y-3">
                            <div className="flex flex-wrap gap-2">
                              <AccountStatusDialog userId={user.user_id} email={user.email} displayName={user.display_name} status={user.status} banReason={user.ban_reason} />
                              <ReminderButton userId={user.user_id} />
                            </div>
                            {(() => {
                              if (tier === null) return <p className="text-[10px] text-slate-500">Tier promotion unavailable — refresh to confirm the current tier.</p>;
                              const nextTier = tier < 3 ? tier + 1 : null;
                              return nextTier ? (
                                <form action={promoteWorkerTier} className="space-y-2 rounded-lg border border-[#2ee6c8]/15 bg-[#2ee6c8]/[.03] p-2">
                                  <input type="hidden" name="user_id" value={user.user_id} />
                                  <input type="hidden" name="target_tier" value={nextTier} />
                                  <p className="text-[10px] text-[#a4ece3]">Promote from Tier {tier} to Tier {nextTier}</p>
                                  <input name="tier_note" minLength={12} maxLength={600} required placeholder="Promotion audit note" className="w-full rounded-md border border-white/10 bg-[#081320] px-2 py-1.5 text-xs text-white outline-none focus:border-[#2ee6c8]/60" />
                                  <button className="rounded-md border border-[#2ee6c8]/30 px-2.5 py-1.5 text-[10px] font-medium text-[#a4ece3] hover:bg-[#2ee6c8]/10">Promote worker</button>
                                </form>
                              ) : <p className="text-[10px] text-slate-500">{tier === 3 ? "Tier 3 maximum" : `Tier ${tier} — no further promotion available`}</p>;
                            })()}
                            <form action={setWalletBalance} className="flex max-w-sm flex-wrap items-end gap-2 rounded-lg border border-white/[.07] bg-white/[.02] p-2">
                              <input type="hidden" name="user_id" value={user.user_id} />
                              <label className="text-[10px] text-slate-500">Set balance<input name="target_balance" defaultValue={Number(user.wallet_balance_usd).toFixed(2)} inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,2})?" maxLength={12} required className="mt-1 w-28 rounded-md border border-white/10 bg-[#081320] px-2 py-1.5 font-mono text-xs text-white outline-none focus:border-[#2ee6c8]/60" /></label>
                              <label className="min-w-40 flex-1 text-[10px] text-slate-500">Audit reason<input name="wallet_note" minLength={12} maxLength={600} required placeholder="Reason for adjustment" className="mt-1 w-full rounded-md border border-white/10 bg-[#081320] px-2 py-1.5 text-xs text-white outline-none focus:border-[#2ee6c8]/60" /></label>
                              <button className="rounded-md border border-[#2ee6c8]/30 px-2.5 py-1.5 text-[10px] font-medium text-[#a4ece3] hover:bg-[#2ee6c8]/10">Save balance</button>
                            </form>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </TableShell>
            <Pager basePath="/admin/users" pageParam="page" page={page} total={total} pageSize={PAGE_SIZE} params={{ q: query }} />
          </>
        )}
        <p className="mt-3 text-[11px] leading-5 text-slate-600">A ban increments the session version, blocks sign-in and protected routes, and sends the suspension email. Administrators and your own account are protected here. IP and country blocks are enforced by the request proxy; administrator accounts always bypass them. Manage all network blocks in <a href="/admin/settings" className="text-[#8de7d9] underline underline-offset-4">Global Settings</a>.</p>
      </section>
    </div>
  );
}
