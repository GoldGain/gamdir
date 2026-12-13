import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { adminDb } from "@/lib/db";
import { adminErrorCopy, adminUpdatedCopy } from "@/lib/admin-messages";
import { COUNTRIES, countryName } from "@/lib/countries";
import AdminNotice from "../notice";
import { Badge, Card, Empty, ErrorBanner, PageHeader, fieldClass, formatDateTime } from "@/components/admin/ui";
import { blockCountry, blockIpAddress, unblockCountry, unblockIpAddress } from "../actions";

export const metadata: Metadata = { title: "Global Settings", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };
export const dynamic = "force-dynamic";

type Search = { error?: string; updated?: string };

type CountryBan = { country_code: string; reason: string; is_active: boolean; created_at: string; updated_at: string };
type IpBan = { ip_address: string; reason: string; banned_until: string | null; is_active: boolean; created_at: string };
type NetworkRow = { last_ip: string | null; last_country: string | null };

function isBlockedNow(ban: IpBan) {
  return ban.is_active && (!ban.banned_until || Date.parse(ban.banned_until) > Date.now());
}

export default async function GlobalSettingsPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireAdmin();
  const params = await searchParams;
  const db = adminDb();

  const [countryResult, ipResult, networkResult] = await Promise.all([
    db.from("country_bans").select("country_code,reason,is_active,created_at,updated_at").order("is_active", { ascending: false }).order("updated_at", { ascending: false }).limit(300),
    db.from("ip_bans").select("ip_address,reason,banned_until,is_active,created_at").order("is_active", { ascending: false }).order("created_at", { ascending: false }).limit(300),
    db.from("gamdir_profiles").select("last_ip,last_country").not("last_country", "is", null).limit(5000),
  ]);

  const countryBans = (countryResult.data ?? []) as CountryBan[];
  const ipBans = (ipResult.data ?? []) as IpBan[];
  const activeCountries = countryBans.filter((ban) => ban.is_active);
  const activeIps = ipBans.filter(isBlockedNow);

  const byCountry = new Map<string, number>();
  for (const row of (networkResult.data ?? []) as NetworkRow[]) {
    if (!row.last_country) continue;
    byCountry.set(row.last_country, (byCountry.get(row.last_country) ?? 0) + 1);
  }
  const seen = [...byCountry.entries()].sort((left, right) => right[1] - left[1]).slice(0, 12);
  const unavailable = Boolean(countryResult.error || ipResult.error || networkResult.error);
  const notice = params.updated ? adminUpdatedCopy[params.updated] ?? "Setting updated." : null;

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Operations / Global settings"
        title="Global Settings"
        description="Control who can reach Gamdir. Blocking a country or IP shows the white Access Denied page to every visitor from that location or network. Administrator accounts always bypass these blocks."
      />

      {params.error && <AdminNotice key={`error-${params.error}`} error message={adminErrorCopy[params.error] ?? "The access setting was not saved."} />}
      {notice && <AdminNotice key={`updated-${params.updated}`} error={false} message={notice} />}
      {unavailable && <ErrorBanner>Some access-control data could not be loaded. Do not add or lift a block until every section loads reliably.</ErrorBanner>}

      <Card className="border-[#2ee6c8]/20 bg-[#2ee6c8]/[.04] p-4">
        <p className="text-sm font-semibold text-[#c8f5ee]">Administrator bypass is always on</p>
        <p className="mt-1 text-[11px] leading-5 text-[#a4ece3]">Admin accounts — including martinmakau123@gmail.com — can sign in and use Gamdir from any country or network, even when that country is blocked. Everyone else receives the Access Denied page.</p>
      </Card>

      <section aria-label="Access-control summary" className="grid gap-3 sm:grid-cols-3">
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Countries blocked</p><p className="mt-2 font-mono text-2xl text-white">{countryResult.error ? "—" : activeCountries.length}</p><p className="mt-2 text-[11px] text-slate-500">Active country-level blocks</p></Card>
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">IPs blocked now</p><p className="mt-2 font-mono text-2xl text-white">{ipResult.error ? "—" : activeIps.length}</p><p className="mt-2 text-[11px] text-slate-500">Unexpired, active network blocks</p></Card>
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Countries seen</p><p className="mt-2 font-mono text-2xl text-white">{networkResult.error ? "—" : byCountry.size}</p><p className="mt-2 text-[11px] text-slate-500">From recorded sign-ins and visits</p></Card>
      </section>

      <section aria-label="Block a country" className="grid gap-4 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <Card className="p-5">
          <h2 className="text-base font-semibold">Block a country</h2>
          <p className="mt-1 text-[11px] leading-5 text-slate-500">Choose a country from the ISO list. The block applies to new and existing sessions immediately; administrators are unaffected.</p>
          <form action={blockCountry} className="mt-4 space-y-3">
            <label className="block text-[11px] text-slate-400">Country
              <select name="country_code" required defaultValue="" className={fieldClass}>
                <option value="" disabled>Select a country…</option>
                {COUNTRIES.map((country) => <option key={country.code} value={country.code}>{country.name} ({country.code})</option>)}
              </select>
            </label>
            <label className="block text-[11px] text-slate-400">Reason shown in the audit log
              <textarea name="reason" rows={3} minLength={4} maxLength={600} defaultValue="Service is not available in this country." className={fieldClass} />
            </label>
            <button className="w-full rounded-lg border border-rose-300/30 bg-rose-400/[.08] px-4 py-2.5 text-xs font-semibold text-rose-100 transition hover:border-rose-300/60 hover:bg-rose-400/[.14]">Block country</button>
          </form>
        </Card>

        <div className="min-w-0">
          <h2 className="text-base font-semibold">Blocked countries</h2>
          {countryResult.error ? (
            <div className="mt-4"><Empty title="Country blocks could not be loaded">Refresh before changing a block.</Empty></div>
          ) : countryBans.length === 0 ? (
            <div className="mt-4"><Empty title="No country is blocked">All countries can currently reach Gamdir.</Empty></div>
          ) : (
            <ul className="mt-4 space-y-2">
              {countryBans.map((ban) => (
                <li key={ban.country_code} className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 ${ban.is_active ? "border-rose-300/25 bg-rose-400/[.05]" : "border-white/[.07] bg-white/[.02]"}`}>
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-white">{countryName(ban.country_code)} <span className="font-mono text-[10px] text-slate-500">{ban.country_code}</span> <Badge tone={ban.is_active ? "red" : "neutral"}>{ban.is_active ? "Blocked" : "Lifted"}</Badge></p>
                    <p className="mt-1 text-[11px] leading-5 text-slate-400">{ban.reason}</p>
                    <p className="mt-1 font-mono text-[10px] text-slate-600">{ban.is_active ? `Blocked ${formatDateTime(ban.updated_at)}` : `Lifted ${formatDateTime(ban.updated_at)}`}</p>
                  </div>
                  {ban.is_active && (
                    <form action={unblockCountry}>
                      <input type="hidden" name="country_code" value={ban.country_code} />
                      <button className="rounded-lg border border-white/12 px-3 py-2 text-[11px] font-medium text-slate-200 transition hover:border-[#2ee6c8]/40 hover:text-white">Unblock</button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section aria-label="Block an IP address" className="grid gap-4 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <Card className="p-5">
          <h2 className="text-base font-semibold">Block an IP address</h2>
          <p className="mt-1 text-[11px] leading-5 text-slate-500">Block one network by its public IPv4 or IPv6 address. Leave the expiry empty for a permanent block.</p>
          <form action={blockIpAddress} className="mt-4 space-y-3">
            <input type="hidden" name="return_to" value="settings" />
            <label className="block text-[11px] text-slate-400">IP address
              <input name="ip_address" required maxLength={45} placeholder="203.0.113.7 or 2001:db8::1" className={`${fieldClass} font-mono`} />
            </label>
            <label className="block text-[11px] text-slate-400">Reason shown in the audit log
              <input name="reason" required minLength={4} maxLength={600} defaultValue="This network is not permitted to access Gamdir." className={fieldClass} />
            </label>
            <label className="block text-[11px] text-slate-400">Expires (optional)
              <input type="datetime-local" name="banned_until" className={fieldClass} />
            </label>
            <button className="w-full rounded-lg border border-rose-300/30 bg-rose-400/[.08] px-4 py-2.5 text-xs font-semibold text-rose-100 transition hover:border-rose-300/60 hover:bg-rose-400/[.14]">Block IP</button>
          </form>
        </Card>

        <div className="min-w-0">
          <h2 className="text-base font-semibold">IP blocks</h2>
          {ipResult.error ? (
            <div className="mt-4"><Empty title="IP blocks could not be loaded">Refresh before changing a block.</Empty></div>
          ) : ipBans.length === 0 ? (
            <div className="mt-4"><Empty title="No IP address is blocked">Block an IP from here or from User Management.</Empty></div>
          ) : (
            <ul className="mt-4 space-y-2">
              {ipBans.map((ban) => {
                const live = isBlockedNow(ban);
                const address = ban.ip_address.split("/")[0];
                return (
                  <li key={address} className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 ${live ? "border-rose-300/25 bg-rose-400/[.05]" : "border-white/[.07] bg-white/[.02]"}`}>
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 font-mono text-sm text-white">{address} <Badge tone={live ? "red" : "neutral"}>{live ? "Blocked" : ban.is_active ? "Expired" : "Lifted"}</Badge></p>
                      <p className="mt-1 text-[11px] leading-5 text-slate-400">{ban.reason}</p>
                      <p className="mt-1 font-mono text-[10px] text-slate-600">{ban.banned_until ? `Expires ${formatDateTime(ban.banned_until)}` : "Permanent"} · added {formatDateTime(ban.created_at)}</p>
                    </div>
                    {ban.is_active && (
                      <form action={unblockIpAddress}>
                        <input type="hidden" name="ip_address" value={address} />
                        <input type="hidden" name="return_to" value="settings" />
                        <button className="rounded-lg border border-white/12 px-3 py-2 text-[11px] font-medium text-slate-200 transition hover:border-[#2ee6c8]/40 hover:text-white">Unblock</button>
                      </form>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      <section aria-label="Countries seen recently">
        <h2 className="text-base font-semibold">Countries seen recently</h2>
        <p className="mt-1 text-[11px] text-slate-500">Recorded on production requests only. Use this to spot where traffic is coming from before blocking a location.</p>
        {seen.length === 0 ? (
          <div className="mt-4"><Empty title="No country data recorded yet">Network telemetry is recorded on production visits after this release.</Empty></div>
        ) : (
          <div className="mt-4 flex flex-wrap gap-2">
            {seen.map(([code, count]) => <span key={code} className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[.03] px-3 py-1.5 text-xs text-slate-200">{countryName(code)} <span className="font-mono text-[10px] text-slate-500">{code} · {count}</span></span>)}
          </div>
        )}
      </section>
    </div>
  );
}
