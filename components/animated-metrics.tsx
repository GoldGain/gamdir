"use client";

import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";

const METRICS = [
  { value: 10, suffix: "", label: "assessment questions" },
  { value: 80, suffix: "%", label: "passing score" },
  { value: 24, suffix: "h", label: "failed-attempt lockout" },
];

function Counter({ value, suffix }: { value: number; suffix: string }) {
  const [current, setCurrent] = useState(0);
  const reduceMotion = useReducedMotion();
  useEffect(() => {
    if (reduceMotion) {
      setCurrent(value);
      return;
    }
    let frame = 0;
    const started = performance.now();
    const duration = 900;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - started) / duration);
      setCurrent(Math.round(value * (1 - Math.pow(1 - progress, 3))));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [reduceMotion, value]);
  return <>{current}{suffix}</>;
}

export function AnimatedMetrics() {
  const reduceMotion = useReducedMotion();
  return (
    <div className="grid grid-cols-3 divide-x divide-white/10 border-y border-white/10 py-5">
      {METRICS.map((metric, index) => (
        <motion.div
          key={metric.label}
          initial={reduceMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: reduceMotion ? 0 : index * 0.1 }}
          className="px-4 first:pl-0 last:pr-0"
        >
          <p className="font-mono text-2xl font-medium tracking-tight text-white sm:text-3xl"><Counter value={metric.value} suffix={metric.suffix} /></p>
          <p className="mt-1.5 text-[9px] uppercase tracking-[.12em] text-slate-500 sm:text-[10px]">{metric.label}</p>
        </motion.div>
      ))}
    </div>
  );
}
