import Link from "next/link";
import { formatUsd } from "@/lib/currency";
import { formatDueDate } from "@/lib/task-assignment";
import { REJECTED_TASK_MESSAGE, WORK_TYPE_META, isWorkType, ticketCode, ticketStatusMeta } from "@/lib/task-work";

export type BoardTicket = {
  assignment_id: string;
  task_id: string;
  title: string;
  description: string | null;
  instructions: string | null;
  category_name: string | null;
  assignment_status: string;
  note: string | null;
  due_at: string | null;
  assigned_at: string;
  is_sample: boolean;
  pay_rate_usd: number | string;
  work_type: string | null;
  project_code: string | null;
  submission_status: string | null;
  submission_id: string | null;
  submitted_at: string | null;
  reviewer_note: string | null;
};

const cta: Record<string, string> = {
  pending: "Open workspace",
  in_progress: "Continue work",
  submitted: "View submission",
  approved: "Review approved work",
  revision: "Revise & resubmit",
  rejected: "View rejected task",
  cancelled: "View ticket",
};

export function TaskTicket({ ticket }: { ticket: BoardTicket }) {
  const meta = ticketStatusMeta(ticket.assignment_status, ticket.submission_status);
  const work = isWorkType(ticket.work_type) ? WORK_TYPE_META[ticket.work_type] : WORK_TYPE_META.text;
  const rate = ticket.is_sample ? 0 : Number(ticket.pay_rate_usd);
  const overdue = ticket.due_at && Date.parse(ticket.due_at) < Date.now() && !["approved", "submitted", "cancelled", "rejected"].includes(meta.status);

  return (
    <article className="group relative flex flex-col overflow-hidden rounded-2xl border border-white/[.08] bg-[#0e1b2a] transition hover:border-white/[.16]">
      <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-[3px] ${meta.status === "approved" ? "bg-[#2ee6c8]" : meta.status === "submitted" ? "bg-amber-300" : meta.status === "rejected" ? "bg-red-500" : meta.status === "revision" ? "bg-rose-400" : meta.status === "in_progress" ? "bg-[#7db4ff]" : "bg-slate-600"}`} />
      <div className="flex flex-1 flex-col p-5 pl-6 sm:p-6 sm:pl-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[10px] uppercase tracking-[.16em] text-slate-500">{ticketCode(ticket.project_code, ticket.assignment_id)}</span>
            <span className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[10px] font-medium ${work.tint}`}>
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full" style={{ background: work.accent }} />
              {work.short}
            </span>
            {ticket.is_sample && <span className="rounded-md border border-white/10 bg-white/[.03] px-2 py-1 text-[10px] text-slate-400">Practice</span>}
          </div>
          <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[.08em] ${meta.tone}`}>
            <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
            {meta.label}
          </span>
        </div>

        <h3 className="mt-4 text-[17px] font-semibold leading-snug tracking-[-.01em] text-white">{ticket.title}</h3>
        {ticket.description && <p className="mt-2 line-clamp-2 text-[13px] leading-6 text-slate-400">{ticket.description}</p>}

        {meta.status === "revision" && ticket.reviewer_note && (
          <p className="mt-4 rounded-lg border border-rose-300/20 bg-rose-300/[.06] px-3 py-2.5 text-xs leading-5 text-rose-100">
            <span className="font-semibold">Reviewer feedback: </span>{ticket.reviewer_note}
          </p>
        )}

        {meta.status === "rejected" && (
          <div className="mt-4 rounded-lg border border-red-400/30 bg-red-500/[.10] px-3 py-2.5 text-xs leading-5 text-red-100">
            <p className="inline-flex items-center gap-2 font-semibold">
              <span aria-hidden="true" className="grid h-5 w-5 place-items-center rounded-full bg-red-500 text-[11px] font-bold text-white">!</span>
              {REJECTED_TASK_MESSAGE}
            </p>
            {ticket.reviewer_note && <p className="mt-1.5 text-red-100/80"><span className="font-semibold">Reviewer feedback: </span>{ticket.reviewer_note}</p>}
          </div>
        )}

        <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-white/[.06] pt-4 text-[11px] sm:grid-cols-3">
          <div>
            <dt className="font-mono text-[9px] uppercase tracking-[.14em] text-slate-600">Rate</dt>
            <dd className="mt-1 font-semibold text-slate-100">{ticket.is_sample ? "Practice" : rate > 0 ? formatUsd(rate) : "Rate not set"}</dd>
          </div>
          <div>
            <dt className="font-mono text-[9px] uppercase tracking-[.14em] text-slate-600">Due</dt>
            <dd className={`mt-1 ${overdue ? "font-semibold text-rose-200" : "text-slate-300"}`}>{formatDueDate(ticket.due_at)}{overdue ? " · overdue" : ""}</dd>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <dt className="font-mono text-[9px] uppercase tracking-[.14em] text-slate-600">Program</dt>
            <dd className="mt-1 truncate text-slate-300">{ticket.category_name || "General research"}</dd>
          </div>
        </dl>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-[11px] text-slate-500">
            {meta.status === "submitted" ? `Submitted ${ticket.submitted_at ? new Date(ticket.submitted_at).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""} · awaiting QA` : meta.status === "approved" ? "Quality approved" : meta.status === "rejected" ? "Rejected by QA · no retry" : meta.status === "revision" ? "Revision requested by QA" : "Assigned to you"}
          </p>
          <Link
            href={`/dashboard/work/${ticket.assignment_id}`}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold transition ${meta.status === "submitted" || meta.status === "approved" || meta.status === "rejected" ? "border border-white/12 text-slate-200 hover:border-white/30 hover:text-white" : "bg-[#2ee6c8] text-[#06211d] hover:bg-[#7bf3e3]"}`}
          >
            {cta[meta.status]}
            <span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>
    </article>
  );
}
