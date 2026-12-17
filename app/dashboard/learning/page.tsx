import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { WorkerWorkspace, WorkerRail, StatusPill } from "@/components/worker-workspace";
import { getWorkerQualification } from "@/components/worker-qualification";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";

export const metadata: Metadata = { title: "Qualification guide", robots: { index: false, follow: false } };

export default async function LearningPage() {
  const userId = await currentUserId(); if (!userId) redirect("/login");
  const db = adminDb();
  const [profileResult, qualification] = await Promise.all([
    db.from("gamdir_profiles").select("email,role,tier_level").eq("id", userId).maybeSingle(),
    getWorkerQualification(userId, 0),
  ]);
  if (profileResult.error || !profileResult.data) redirect("/login?error=status");
  const steps = [
    { label: "AI voice interview", detail: "An 80/100 (80%) score passes automatically; lower scores await administrator review. Manual approval also unlocks documents.", done: qualification.qualified || qualification.document?.status === "approved" || qualification.document?.status === "pending" },
    { label: "Certificate & Resume", detail: qualification.document?.status === "approved" ? "Approved" : qualification.document?.status === "pending" ? "Awaiting administrator review" : "Submit both documents after automatic or manual interview approval.", done: qualification.document?.status === "approved" },
    { label: "Paid task access", detail: qualification.unavailable ? "Status unavailable; access stays locked until confirmed" : qualification.qualified ? "Eligible paid task details can be opened" : "Unlocks after administrator document approval", done: qualification.qualified },
  ];
  return <WorkerWorkspace active="learning" email={profileResult.data.email} isAdmin={profileResult.data.role === "admin"} eyebrow="Qualification" title="Your path to paid research tasks." description="Review the current onboarding requirements and status."><div className="mt-8 grid gap-5 lg:grid-cols-[1fr_280px]"><div className="space-y-5"><section className="rounded-2xl border border-white/[.08] bg-[#101c2a] p-6 sm:p-8"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-[10px] uppercase tracking-[.17em] text-[#7edfcf]">Current requirements</p><h2 className="mt-2 text-xl font-semibold">Four steps, one clear path</h2></div><StatusPill tone={qualification.unavailable ? "warn" : qualification.qualified ? "good" : "neutral"}>{qualification.unavailable ? "Status unavailable" : qualification.qualified ? "Approved" : "In progress"}</StatusPill></div><div className="mt-6 grid gap-3 sm:grid-cols-2"><article className="rounded-xl border border-white/10 bg-[#0b1523] p-5"><h3 className="font-medium text-white">Interview score</h3><p className="mt-2 text-sm leading-6 text-slate-400">The AI voice interview is the first step. A score of 80/100 (80%) or higher passes automatically. Lower scores remain pending administrator review, with document upload locked until approval.</p></article><article className="rounded-xl border border-white/10 bg-[#0b1523] p-5"><h3 className="font-medium text-white">Document review</h3><p className="mt-2 text-sm leading-6 text-slate-400">After automatic or manual interview approval, upload your Certificate and Resume for administrator document review. A manual interview pass unlocks the same upload step as an automatic pass.</p></article></div></section><section className="rounded-2xl border border-white/[.08] bg-[#101c2a] p-6 sm:p-8"><p className="text-[10px] uppercase tracking-[.17em] text-[#7edfcf]">Your path</p><ol className="mt-6 space-y-3">{steps.map((step,index)=><li key={step.label} className="flex gap-4 rounded-xl border border-white/10 bg-[#0b1523] p-4"><span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-semibold ${step.done ? "bg-[#5be0cd] text-[#09211e]" : "border border-white/15 text-slate-400"}`}>{step.done ? "✓" : index + 1}</span><div><p className="text-sm font-medium text-white">{step.label}</p><p className="mt-1 text-xs leading-5 text-slate-400">{step.detail}</p></div></li>)}</ol><Link href={qualification.qualified ? "/dashboard#marketplace" : "/dashboard/verify"} className="mt-6 inline-flex rounded-lg bg-[#5be0cd] px-4 py-3 text-sm font-semibold text-[#09211e]">{qualification.qualified ? "Browse marketplace" : "View qualification steps"} <span aria-hidden="true" className="ml-2">↗</span></Link></section></div><WorkerRail qualification={qualification} nextHref={qualification.qualified ? "/dashboard#marketplace" : "/dashboard/interview"} nextLabel={qualification.qualified ? "Open marketplace" : "Continue qualification"} /></div></WorkerWorkspace>;
}
