import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUserId } from "@/lib/session";
import { submitVerification } from "./actions";

export const metadata = { title: "Verify certification — Gamdir" };

export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (!(await currentUserId())) redirect("/login");
  const { error } = await searchParams;

  return (
    <main className="min-h-screen bg-slate-50/70">
      <div className="mx-auto max-w-3xl px-5 py-10">
        <Link href="/dashboard" className="text-[12px] text-slate-500 hover:text-slate-900">← Back to the board</Link>

        <h1 className="mt-4 text-[30px] font-semibold tracking-tight text-[#0b1220]">Verify your certification</h1>
        <p className="mt-2 max-w-xl text-[13.5px] leading-relaxed text-slate-600">
          Tasks are assigned by verified tier. Submit your certificate ID and we will check it against the issuing
          registry. A valid certificate unlocks tier 1 immediately.
        </p>

        {error === "invalid" && (
          <p className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[12.5px] text-red-700">
            That certificate ID could not be verified. Check the ID and try again.
          </p>
        )}
        {error === "missing" && (
          <p className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[12.5px] text-amber-800">
            Enter your certificate ID to continue.
          </p>
        )}

        <form action={submitVerification} className="mt-6 space-y-4 rounded-2xl border border-slate-200 bg-white p-6">
          <label className="block">
            <span className="text-[11px] uppercase tracking-[0.14em] text-slate-500">Certificate ID</span>
            <input
              name="certificate_id"
              required
              placeholder="CERT-US-XXXX-XXXX-KE"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-mono text-[13.5px] uppercase outline-none focus:border-[#0b5fff]"
            />
            <span className="mt-1 block text-[11px] text-slate-500">Printed on your certificate, below your name.</span>
          </label>

          <label className="block">
            <span className="text-[11px] uppercase tracking-[0.14em] text-slate-500">Resume (PDF)</span>
            <input
              name="resume"
              type="file"
              accept="application/pdf"
              className="mt-1.5 w-full rounded-lg border border-dashed border-slate-300 px-3 py-3 text-[12.5px] text-slate-600"
            />
            <span className="mt-1 block text-[11px] text-slate-500">Used by our review team to match work to your background.</span>
          </label>

          <button type="submit" className="w-full rounded-full bg-[#0b5fff] px-4 py-3 text-[14px] font-medium text-white hover:bg-[#0a54e0]">
            Submit for verification
          </button>
        </form>

        <p className="mt-4 text-[11.5px] leading-relaxed text-slate-500">
          Verification checks your certificate against the issuing registry over a secure server-to-server request.
          We never see or store your certificate password.
        </p>
      </div>
    </main>
  );
}
