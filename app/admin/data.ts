import { adminDb } from "@/lib/db";

export const PAGE_SIZE = 25;

export function pageIndex(value?: string) {
  const parsed = Number.parseInt(value ?? "0", 10);
  return Number.isFinite(parsed) ? Math.max(0, Math.min(parsed, 20_000)) : 0;
}

export function searchTerm(value?: string) {
  return (value ?? "").trim().replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 120);
}

export async function emailsFor(ids: (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (!unique.length) return new Map<string, string>();
  const { data, error } = await adminDb().from("gamdir_accounts").select("id,email").in("id", unique).limit(1000);
  if (error) return new Map<string, string>();
  return new Map((data ?? []).map((row) => [row.id as string, row.email as string]));
}

export function waitingFor(value: string | null | undefined) {
  if (!value) return "—";
  const started = Date.parse(value);
  if (!Number.isFinite(started)) return "—";
  const hours = Math.floor((Date.now() - started) / 3_600_000);
  if (hours < 1) return "under 1 hour";
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"}`;
  return `${Math.floor(hours / 24)} days`;
}
