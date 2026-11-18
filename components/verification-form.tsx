import { LEGAL_DISCLAIMER, PROVIDERS } from "@/app/dashboard/verify/qualification";

const input = "mt-2 w-full rounded-xl border border-white/10 bg-[#0b1523] px-4 py-3 text-sm text-white outline-none focus:border-[#4f8cff]";

export function VerificationForm() {
  return <form method="post" action="/dashboard/verify/submit" encType="multipart/form-data" className="mt-6 space-y-4">
    <label className="block text-xs text-slate-300">Select your Certification Provider.<select name="issuer" required defaultValue="" className={input}><option value="" disabled>Select a provider</option>{PROVIDERS.map((provider) => <option value={provider} key={provider}>{provider}</option>)}</select></label>
    <p className="!mt-2 text-[11px] leading-5 text-slate-500">{LEGAL_DISCLAIMER}</p>
    <label className="block text-xs text-slate-300">If Other, provider name<input name="other_issuer" maxLength={100} className={input} /></label>
    <label className="block text-xs text-slate-300">Certificate ID / Number<input name="certificate_id" required minLength={2} maxLength={160} autoComplete="off" className={input} /></label>
    <label className="block text-xs text-slate-300">Holder name as shown on certificate<input name="holder_name" required minLength={2} maxLength={150} autoComplete="name" className={input} /></label>
    <label className="block text-xs text-slate-300">Upload Certificate (PDF or image; max 2 MB)<input name="certificate_file" type="file" accept="application/pdf,image/png,image/jpeg,image/webp" required className={input} /></label>
    <label className="block text-xs text-slate-300">Upload Resume (PDF; max 2 MB)<input name="resume_file" type="file" accept="application/pdf" required className={input} /></label>
    <label className="block text-xs text-slate-300">Public verification link (optional)<input name="evidence_url" type="url" maxLength={2048} placeholder="https://" className={input} /></label>
    <label className="flex items-start gap-2 text-xs leading-5 text-slate-400"><input type="checkbox" name="holder_attested" required className="mt-1 accent-[#4f8cff]"/><span>I confirm this credential belongs to me and authorize Gamdir administrators to review my certificate, resume, and identity information.</span></label>
    <button className="w-full rounded-full bg-[#4f8cff] px-5 py-3 text-sm font-semibold text-[#07101a] hover:bg-[#74a8ff]">Submit documents for admin review</button>
  </form>;
}
