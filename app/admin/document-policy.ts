const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTENT_TYPES: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", webp: "image/webp" };

export function isDocumentId(value: string): boolean { return UUID.test(value); }

export function documentResponseInfo(path: unknown, userId: string, type: string): { contentType: string; filename: string } | null {
  if (typeof path !== "string" || !UUID.test(userId) || !["certificate", "resume"].includes(type)) return null;
  const parts = path.split("/");
  if (parts.length !== 3 || parts[0] !== userId || !UUID.test(parts[1])) return null;
  const match = type === "resume" ? /^resume\.(pdf)$/.exec(parts[2]) : /^certificate\.(pdf|png|jpg|webp)$/.exec(parts[2]);
  if (!match) return null;
  return { contentType: CONTENT_TYPES[match[1]], filename: `${type}.${match[1]}` };
}
