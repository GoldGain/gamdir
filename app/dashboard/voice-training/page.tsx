import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { acceptVoiceInvite, consentVoiceSession, createVoiceInvite } from "@/app/dashboard/voice-actions";
import { VoiceRoom } from "@/components/voice/voice-room";
import { getWorkerQualification } from "@/components/worker-qualification";
import { WorkerNavigation } from "@/components/worker-navigation";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { voiceInfrastructureReady } from "@/lib/voice-livekit";

export const metadata: Metadata = { title: "Voice Conversation Training", robots: { index: false, follow: false } };
const messageByError: Record<string,string> = { email: "Enter the friend's verified Gamdir account email.", qualification: "Current Annotation Tier 1 qualification is required.", friend: "Your friend must have an active, email-verified Gamdir account with current Annotation Tier 1 qualification.", cleanup: "New sessions are paused because recording cleanup is not healthy.", setup: "Sessions are paused until private recording credentials and the monitored cleanup worker are configured.", busy: "Finish the current voice session or invitation before starting another.", invite: "The invitation could not be created.", consent: "Both participants must consent before recording can start.", invite_expired: "This invitation expired or was already accepted." };

export default async function VoiceTrainingPage({ searchParams }: { searchParams: Promise<Record<string,string|undefined>> }) {
  const userId = await currentUserId();
  if (!userId) redirect("/login");
  const db = adminDb();
  const [profileResult, query] = await Promise.all([
    db.from("gamdir_profiles").select("email,tier_level,role").eq("id", userId).maybeSingle(),
    searchParams,
  ]);
  const profile = profileResult.data;
  if (profileResult.error || !profile || profile.role !== "worker" || Number(profile.tier_level ?? 0) < 1) redirect("/dashboard");
  const qualification = await getWorkerQualification(userId, Number(profile.tier_level));
  if (!qualification.qualified) redirect("/dashboard?voice=qualification");
  const [health, infraReady] = await Promise.all([db.rpc("gamdir_voice_cleanup_healthy"), Promise.resolve(voiceInfrastructureReady())]);
  const sessionReady = infraReady && !health.error && health.data === true;
  const { data: sessions, error } = await db.from("gamdir_voice_sessions")
    .select("id,host_user_id,guest_user_id,status,host_consented_at,guest_consented_at,created_at,deadline_at,recording_delete_after,recording_deleted_at")
    .or(`host_user_id.eq.${userId},guest_user_id.eq.${userId}`)
    .order("created_at", { ascending: false }).limit(20);
  const rows = sessions ?? [];
  return <main className="min-h-screen bg-[#09111c] text-white">
    <WorkerNavigation active="dashboard" email={profile.email} isAdmin={false} />
    <div className="mx-auto max-w-4xl px-5 pb-16 pt-8 sm:px-8 sm:pt-11">
      <Link href="/dashboard" className="text-xs text-[#8de7d9] hover:text-white">← Dashboard</Link>
      <p className="mt-7 text-[10px] font-semibold uppercase tracking-[.19em] text-[#7edfcf]">Annotation Tier 1 · Voice training</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-[-.04em]">Voice Conversation Training</h1>
      <p className="mt-4 rounded-xl border border-[#5be0cd]/20 bg-[#12302e]/35 p-4 text-sm leading-6 text-white">Voice Training: Invite a friend to have a 10-minute conversation. You will both be paid $0.25 for a successful 10-minute session.</p>
      <p className="mt-3 text-xs leading-5 text-slate-400">Both participants must be active, independently qualified for Annotation Tier 1, and explicitly consent before audio recording starts. Each $0.25 credit stays pending until an admin reviews and approves the recording. Rejection or an incomplete session pays neither participant. Recordings are private and target deletion within one hour; cleanup is monitored and best-effort, and outages can exceed one hour.</p>
      {query.error && <p role="alert" className="mt-4 rounded-lg border border-rose-300/20 bg-rose-300/[.06] p-3 text-sm text-rose-100">{messageByError[query.error] ?? "Something went wrong."}</p>}
      {!sessionReady && <p role="status" className="mt-4 rounded-lg border border-amber-200/15 bg-amber-200/[.04] p-3 text-sm leading-5 text-amber-50">Voice sessions are currently paused until private recording is configured and the cleanup worker has a fresh successful heartbeat. Outages can delay deletion beyond one hour.</p>}
      {query.sent && <p role="status" className="mt-4 rounded-lg border border-white/10 p-3 text-sm text-slate-200">Invitation created. Your friend can accept it from their Voice Training page.</p>}
      {query.accepted && <p role="status" className="mt-4 rounded-lg border border-white/10 p-3 text-sm text-slate-200">Invitation accepted. Both people must record consent.</p>}
      {error && <p role="alert" className="mt-4 rounded-lg border border-rose-300/20 p-3 text-sm text-rose-100">Sessions could not be loaded reliably.</p>}
      <section className="mt-8 rounded-xl border border-white/[.08] bg-[#101c2a] p-5 sm:p-6">
        <h2 className="text-lg font-semibold">Invite a qualified friend</h2>
        <form action={createVoiceInvite} className="mt-4 flex flex-col gap-3 sm:flex-row">
          <label className="sr-only" htmlFor="friend-email">Friend's Gamdir account email</label>
          <input id="friend-email" name="friend_email" type="email" required maxLength={254} placeholder="Friend's verified Gamdir email" className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#09111c] px-3 py-3 text-sm placeholder:text-slate-500 focus:border-[#5be0cd]" />
          <button disabled={!sessionReady} className="rounded-lg bg-[#5be0cd] px-5 py-3 text-sm font-semibold text-[#09211e] disabled:cursor-not-allowed disabled:opacity-50">Send invitation</button>
        </form>
      </section>
      <section className="mt-8">
        <h2 className="text-lg font-semibold">Your voice sessions</h2>
        {!rows.length && <p className="mt-3 rounded-xl border border-white/[.08] bg-[#101c2a] p-5 text-sm text-slate-400">No sessions yet. Invite a qualified friend to begin.</p>}
        <div className="mt-4 space-y-3">{rows.map((session) => {
          const host = session.host_user_id === userId;
          const ownConsent = host ? session.host_consented_at : session.guest_consented_at;
          const otherConsent = host ? session.guest_consented_at : session.host_consented_at;
          const consentReady = Boolean(session.host_consented_at && session.guest_consented_at);
          const ended = ["pending_review","approved","rejected","incomplete","expired"].includes(session.status);
          return <article key={session.id} className="rounded-xl border border-white/[.08] bg-[#101c2a] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-medium">{host ? "You invited a friend" : "Friend invitation"}</p><p className="mt-1 text-xs text-slate-400">{new Date(session.created_at).toLocaleString()} · {session.status.replaceAll("_"," ")}</p></div><span className="rounded-full border border-white/10 px-2.5 py-1 text-[10px] uppercase tracking-wide text-slate-400">{host ? "Host" : "Friend"}</span></div>
            {session.status === "invited" && !host && <form action={acceptVoiceInvite} className="mt-4"><input type="hidden" name="session_id" value={session.id} /><button className="rounded-lg bg-[#5be0cd] px-4 py-2.5 text-sm font-semibold text-[#09211e]">Accept invitation</button></form>}
            {["accepted","consenting"].includes(session.status) && <div className="mt-4"><p className="text-xs text-slate-300">Your consent: {ownConsent ? "recorded" : "needed"} · Friend's consent: {otherConsent ? "recorded" : "needed"}</p>{!ownConsent && <form action={consentVoiceSession} className="mt-3 rounded-lg border border-white/10 bg-[#0b1623] p-3"><input type="hidden" name="session_id" value={session.id} /><label className="flex items-start gap-2 text-xs leading-5 text-slate-300"><input required type="checkbox" name="consent" className="mt-1 accent-[#5be0cd]" />I consent to audio recording for this conversation. The recording will be private, reviewed by authorized admins, and targeted for deletion within one hour; service outages may delay deletion beyond one hour.</label><button className="mt-3 rounded-lg border border-[#5be0cd]/30 px-3 py-2 text-xs font-medium text-[#8de7d9]">Record my consent</button></form>}</div>}
            {consentReady && !ended && <VoiceRoom sessionId={session.id} isHost={host} canStart={session.status === "consenting" && host} />}
            {ended && <p className="mt-3 text-xs text-slate-400">{session.status === "pending_review" ? "Recording is awaiting admin review; credits are not available yet." : session.status === "approved" ? "Approved. Each participant received $0.25." : session.status === "rejected" ? "Rejected. No credits were paid." : "No payment is due for this session."}{session.recording_deleted_at ? " The recording has been deleted." : session.recording_delete_after ? ` Review deadline: ${new Date(session.recording_delete_after).toLocaleString()}.` : ""}</p>}
          </article>;
        })}</div>
      </section>
    </div>
  </main>;
}
