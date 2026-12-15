const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isTaskControlId(value: string) {
  return UUID.test(value);
}

/** Keep the database's microsecond precision intact for optimistic concurrency. */
export function taskControlTimestamp(value: string) {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    && Number.isFinite(Date.parse(value));
}

export function taskControlInput(formData: FormData, idKey: "submission_id" | "assignment_id", timestampKey: "submitted_at" | "updated_at") {
  const id = String(formData.get(idKey) ?? "").trim();
  const timestamp = String(formData.get(timestampKey) ?? "").trim();
  const note = String(formData.get("reviewer_note") ?? "").trim().replace(/\r\n/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
  const confirmed = formData.get("confirmed") === "1";
  const valid = isTaskControlId(id) && taskControlTimestamp(timestamp) && confirmed;
  return { id, timestamp, note, valid, validNote: note.length >= 12 && note.length <= 1200 };
}
