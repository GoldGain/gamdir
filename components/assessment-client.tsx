"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import type { AssessmentQuestion } from "@/lib/assessment";
import { BoxAnnotator } from "@/components/box-annotator";
import { submitAssessment } from "@/app/dashboard/assessment/actions";

type Props = {
  questions: AssessmentQuestion[];
  cooldownUntil?: string | null;
  result?: string;
  previousScore?: number | null;
};

function Cooldown({ until }: { until: string }) {
  const [remaining, setRemaining] = useState(() => Math.max(0, Date.parse(until) - Date.now()));
  useEffect(() => {
    const timer = window.setInterval(() => setRemaining(Math.max(0, Date.parse(until) - Date.now())), 1000);
    return () => window.clearInterval(timer);
  }, [until]);
  const hours = Math.floor(remaining / 3_600_000);
  const minutes = Math.floor((remaining % 3_600_000) / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1_000);
  if (remaining === 0) return <a href="/dashboard/assessment?cooldown=1" className="font-medium text-[#26d6c2] underline underline-offset-4">Refresh and continue</a>;
  return <span className="font-mono text-[#7eb6ff]">{hours.toString().padStart(2, "0")}:{minutes.toString().padStart(2, "0")}:{seconds.toString().padStart(2, "0")}</span>;
}

export function AssessmentClient({ questions, cooldownUntil, result, previousScore }: Props) {
  const formRef = useRef<HTMLFormElement>(null);
  const [answered, setAnswered] = useState(0);
  const reduceMotion = useReducedMotion();

  function refreshProgress() {
    const form = formRef.current;
    if (!form) return;
    setAnswered(questions.filter((question) => {
      if (question.kind === "multi") return Boolean(form.querySelector(`input[name="answer_${question.id}"]:checked`));
      if (question.kind === "box") return ["x", "y", "width", "height"].every((key) => {
        const field = form.querySelector<HTMLInputElement>(`input[name="box_${question.id}_${key}"]`);
        return Boolean(field?.value) && Number(field?.value) > 0;
      });
      const field = form.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="answer_${question.id}"]`);
      return Boolean(field?.value.trim());
    }).length);
  }

  return (
    <div>
      {result === "passed" && (
        <div className="mb-6 rounded-2xl border border-[#26d6c2]/30 bg-[#26d6c2]/10 p-5 text-sm text-[#9af0e3]">
          Assessment passed{typeof previousScore === "number" ? ` at ${previousScore}/10` : ""}. Your contributor board is unlocked.
        </div>
      )}
      {result === "failed" && (
        <div className="mb-6 rounded-2xl border border-amber-300/20 bg-amber-400/10 p-5 text-sm text-amber-100">
          You scored {previousScore ?? 0}/10. The qualification standard is 9/10. A failed attempt starts a 24-hour lockout; your next attempt becomes available when the countdown reaches zero.
        </div>
      )}
      {cooldownUntil && Date.parse(cooldownUntil) > Date.now() ? (
        <div className="rounded-2xl border border-white/10 bg-[#101b2b] p-7">
          <p className="text-xs uppercase tracking-[.16em] text-slate-400">Retake unavailable</p>
          <h2 className="mt-3 text-2xl font-semibold text-white">Quality has a cooldown.</h2>
          <p className="mt-3 text-sm leading-6 text-slate-300">A failed attempt cannot be repeated immediately. Your assessment unlocks in <Cooldown until={cooldownUntil} />.</p>
          <a href="/dashboard/verify" className="mt-6 inline-flex rounded-full border border-white/15 px-5 py-2.5 text-sm text-white hover:border-[#4f8cff]">Return to verification</a>
        </div>
      ) : (
        <form ref={formRef} action={submitAssessment} onChange={refreshProgress} className="space-y-4">
          <div className="sticky top-3 z-20 flex items-center justify-between rounded-xl border border-white/10 bg-[#0d1725]/90 px-4 py-3 shadow-xl backdrop-blur">
            <span className="text-xs text-slate-300">Assessment progress</span>
            <span className="font-mono text-xs text-[#7eb6ff]">{answered.toString().padStart(2, "0")} / {questions.length} completed</span>
          </div>
          {questions.map((question, index) => (
            <motion.fieldset
              key={question.id}
              initial={reduceMotion ? false : { opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.12 }}
              transition={{ duration: 0.35, delay: reduceMotion ? 0 : Math.min(index * 0.02, 0.16) }}
              className="rounded-2xl border border-white/10 bg-[#101b2b] p-5 sm:p-7"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <legend className="text-lg font-semibold tracking-tight text-white">{question.title}</legend>
                <span className="rounded-full border border-[#4f8cff]/30 bg-[#4f8cff]/10 px-3 py-1 text-[10px] uppercase tracking-[.14em] text-[#9dc4ff]">{question.discipline} · {index + 1}/10</span>
              </div>
              <p className="mt-3 whitespace-pre-line text-sm leading-6 text-slate-300">{question.prompt}</p>
              {question.helper && <p className="mt-3 text-xs leading-5 text-slate-400">{question.helper}</p>}

              {question.kind === "single" && (
                <div className="mt-5 grid gap-2">
                  {question.options?.map((option) => (
                    <label key={option.id} className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/8 bg-[#0c1624] px-4 py-3 text-sm text-slate-200 transition hover:border-[#4f8cff]/45 has-[:checked]:border-[#4f8cff]/70 has-[:checked]:bg-[#4f8cff]/10">
                      <input type="radio" name={`answer_${question.id}`} value={option.id} className="mt-1 accent-[#4f8cff]" />
                      <span>{option.label}</span>
                    </label>
                  ))}
                </div>
              )}
              {question.kind === "multi" && (
                <div className="mt-5 grid gap-2 sm:grid-cols-2">
                  {question.options?.map((option) => (
                    <label key={option.id} className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/8 bg-[#0c1624] px-4 py-3 text-sm text-slate-200 transition hover:border-[#4f8cff]/45 has-[:checked]:border-[#4f8cff]/70 has-[:checked]:bg-[#4f8cff]/10">
                      <input type="checkbox" name={`answer_${question.id}`} value={option.id} className="mt-1 accent-[#4f8cff]" />
                      <span>{option.label}</span>
                    </label>
                  ))}
                </div>
              )}
              {question.kind === "text" && (
                <input name={`answer_${question.id}`} type="text" maxLength={500} autoComplete="off" className="mt-5 w-full rounded-xl border border-white/10 bg-[#0c1624] px-4 py-3 font-mono text-sm text-white outline-none focus:border-[#4f8cff]" />
              )}
              {question.kind === "box" && <BoxAnnotator questionId={question.id} onChange={refreshProgress} />}
            </motion.fieldset>
          ))}
          <div className="rounded-2xl border border-[#4f8cff]/20 bg-[#4f8cff]/[.07] p-5 text-sm leading-6 text-slate-300">
            Passing requires at least <strong className="text-white">9 of 10</strong> correct. A failed attempt locks the assessment for 24 hours. Your answers and score are stored for security and authorized admin review.
          </div>
          <button type="submit" className="w-full rounded-full bg-[#4f8cff] px-6 py-3.5 text-sm font-semibold text-[#07101a] transition hover:bg-[#74a8ff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7eb6ff]">
            Submit qualification assessment
          </button>
        </form>
      )}
    </div>
  );
}
