"use client";

import { useState } from "react";
import { savePayoutMethod } from "@/app/dashboard/payouts/actions";

type Method = "Wise" | "Bank" | "Airtm" | "Binance Pay (USDT)";

const inputClass = "mt-2 w-full rounded-xl border border-white/10 bg-[#0b1523] px-4 py-3 text-sm text-white outline-none placeholder:text-slate-600 focus:border-[#26d6c2]";
const labelClass = "block text-xs leading-5 text-slate-300";

export function PayoutMethodForm({ savedMethod }: { savedMethod?: string | null }) {
  const [method, setMethod] = useState<Method>(savedMethod === "Bank" || savedMethod === "Airtm" || savedMethod === "Binance Pay (USDT)" ? savedMethod : "Wise");

  return (
    <form action={savePayoutMethod} className="space-y-5">
      <label className={labelClass}>
        Withdrawal method
        <select name="method_type" value={method} onChange={(event) => setMethod(event.target.value as Method)} className={inputClass}>
          <option value="Wise">Wise</option>
          <option value="Bank">Bank Account</option>
          <option value="Airtm">Airtm</option>
          <option value="Binance Pay (USDT)">Binance Pay (USDT)</option>
        </select>
      </label>

      {method === "Wise" && <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="sr-only">Wise account details</legend>
        <label className={labelClass}>Wise email address<input className={inputClass} name="wise_email" type="email" autoComplete="email" maxLength={254} required /></label>
        <label className={labelClass}>Full name (as on Wise account)<input className={inputClass} name="wise_full_name" autoComplete="name" minLength={2} maxLength={150} required /></label>
      </fieldset>}

      {method === "Bank" && <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="sr-only">Bank account details</legend>
        <label className={labelClass}>Bank name<input className={inputClass} name="bank_name" autoComplete="organization" minLength={2} maxLength={120} required /></label>
        <label className={labelClass}>Account number<input className={inputClass} name="account_number" autoComplete="off" inputMode="numeric" minLength={4} maxLength={34} required /></label>
        <label className={labelClass}>Account name<input className={inputClass} name="account_name" autoComplete="name" minLength={2} maxLength={150} required /></label>
        <label className={labelClass}>Branch / SWIFT code<input className={inputClass} name="branch_swift" autoComplete="off" minLength={2} maxLength={35} required /></label>
      </fieldset>}

      {method === "Airtm" && <fieldset>
        <legend className="sr-only">Airtm account details</legend>
        <label className={labelClass}>Airtm email address<input className={inputClass} name="airtm_email" type="email" autoComplete="email" maxLength={254} required /></label>
      </fieldset>}

      {method === "Binance Pay (USDT)" && <fieldset>
        <legend className="sr-only">Binance Pay details</legend>
        <label className={labelClass}>Binance ID or email<input className={inputClass} name="binance_id_or_email" autoComplete="off" minLength={3} maxLength={254} pattern={"(?:[0-9]{3,254}|[^\\s@]+@[^\\s@]+\\.[^\\s@]+)"} title="Enter a numeric Binance ID (at least 3 digits) or a valid email address." aria-describedby="binance-destination-help" required /></label>
        <p id="binance-destination-help" className="mt-2 text-[11px] leading-5 text-slate-500">Use your numeric Binance ID or Binance account email, not a wallet address.</p>
      </fieldset>}

      <p className="text-[11px] leading-5 text-slate-500">Details are encrypted before storage and are never pre-filled here. To update a method, enter all its details again. This will not change the destination on a withdrawal request already in review.</p>
      <button type="submit" className="rounded-full bg-[#26d6c2] px-5 py-3 text-sm font-semibold text-[#07120f] transition hover:bg-[#64e7d6] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#26d6c2]">Save payout method</button>
    </form>
  );
}
