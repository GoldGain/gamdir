import Link from "next/link";
import { redirect } from "next/navigation";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { TaskCard } from "@/components/task-card";

export const metadata = { title: "Task board — Gamdir" };

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ verified?: string; category?: string }> }) {
  const userId = await currentUserId();
  if (!userId) redirect("/login");
  const { verified, category } = await searchParams;

  const db = adminDb();
  const [{ data: profile }, { data: categories }, { data: tasks }] = await Promise.all([
    db.from("gamdir_profiles").select("email,tier_level,wallet_balance_usd,identity_status").eq("id", userId).maybeSingle(),
    db.from("gamdir_categories").select("id,name"),
    db.from("gamdir_tasks").select("id,title,description,pay_rate_usd,tier_requirement,category_id,status").eq("status", "open").order("tier_requirement"),
  ]);

  const tier = profile?.tier_level ?? 0;
  const catMap = new Map((categories ?? []).map((cat) => [cat.id, cat.name]));
  const rows = (tasks ?? []).filter((task) => !category || catMap.get(task.category_id) === category);

  return (
    <main className="min-h-screen bg-slate-50/70">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
          <Link href="/" className="text-[15px] font-semibold tracking-tight">
            gam<span className="text-[#0b5fff]">dir</span>
          </Link>
          <div className="flex items-center gap-4 text-[12.5px] text-slate-600">
            <span className="hidden sm:inline">{profile?.email}</span>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] uppercase tracking-[0.1em]">
              Tier {tier}
            </span>
            <a href="/dashboard/verify" className="rounded-full bg-[#0b5fff] px-3.5 py-1.5 text-[12px] font-medium text-white">
              Verify
            </a>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-5 py-8">
        {verified && (
          <p className="mb-6 rounded-xl border border-[#00c2a8]/40 bg-[#00c2a8]/10 px-4 py-3 text-[13px] text-[#04786b]">
            Verification approved. Your tier is now {tier} — matching tasks are unlocked.
          </p>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          {[
            { label: "Wallet balance", value: `$${Number(profile?.wallet_balance_usd ?? 0).toFixed(2)}` },
            { label: "Open tasks", value: String(rows.length) },
            { label: "Your tier", value: tier === 0 ? "Unverified" : `Tier ${tier}` },
          ].map((stat) => (
            <div key={stat.label} className="rounded-2xl border border-slate-200 bg-white p-5">
              <p className="text-[10.5px] uppercase tracking-[0.16em] text-slate-500">{stat.label}</p>
              <p className="mt-1.5 text-[24px] font-semibold tracking-tight text-[#0b1220]">{stat.value}</p>
            </div>
          ))}
        </div>

        <div className="mt-8 flex flex-wrap items-center gap-2">
          <a href="/dashboard" className={`rounded-full px-3.5 py-1.5 text-[12px] ${!category ? "bg-slate-900 text-white" : "border border-slate-300 text-slate-700"}`}>
            All work
          </a>
          {(categories ?? []).map((cat) => (
            <a
              key={cat.id}
              href={`/dashboard?category=${encodeURIComponent(cat.name)}`}
              className={`rounded-full px-3.5 py-1.5 text-[12px] ${category === cat.name ? "bg-slate-900 text-white" : "border border-slate-300 text-slate-700"}`}
            >
              {cat.name}
            </a>
          ))}
        </div>

        {tier === 0 && (
          <div className="mt-6 flex flex-col items-start justify-between gap-3 rounded-2xl border border-[#0b5fff]/25 bg-[#0b5fff]/5 p-5 sm:flex-row sm:items-center">
            <div>
              <p className="text-[14px] font-medium text-[#0b1220]">Your board is locked</p>
              <p className="mt-1 text-[12.5px] text-slate-600">
                Every task requires a verified certification. Submit yours to unlock tier 1.
              </p>
            </div>
            <a href="/dashboard/verify" className="rounded-full bg-[#0b5fff] px-4 py-2.5 text-[12.5px] font-medium text-white">
              Verify certification
            </a>
          </div>
        )}

        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((task) => (
            <TaskCard
              key={task.id}
              title={task.title}
              category={catMap.get(task.category_id) ?? "General"}
              description={task.description ?? ""}
              pay={`$${Number(task.pay_rate_usd).toFixed(2)}`}
              tier={task.tier_requirement}
              locked={tier < task.tier_requirement}
            />
          ))}
        </div>
      </div>
    </main>
  );
}
