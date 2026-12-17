import { notFound } from "next/navigation";
import { InterviewStudio } from "@/components/interview/interview-studio";

export const dynamic = "force-dynamic";

/** Development-only page that renders the real interview studio with mock props (no server calls until Start). */
export default function StudioCheckPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="mx-auto max-w-5xl p-6">
      <InterviewStudio resume={null} totalQuestions={5} maxSeconds={45} minSeconds={8} attemptsRemaining={10} />
    </main>
  );
}
