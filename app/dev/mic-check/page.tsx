import { notFound } from "next/navigation";
import { MicCheck } from "./mic-check";

export const dynamic = "force-dynamic";

/** Development-only page used to verify the getUserMedia → MediaRecorder path in real browsers. */
export default function MicCheckPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <MicCheck />;
}
