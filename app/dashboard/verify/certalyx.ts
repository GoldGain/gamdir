import "server-only";
export type CertalyxOutcome = "valid" | "invalid" | "unavailable";
export async function checkCertalyx(certificateId: string, send: typeof fetch = fetch): Promise<{ outcome: CertalyxOutcome; note: string }> {
  let outcome: CertalyxOutcome = "unavailable";
  let note = "Certalyx registry unavailable or inconclusive. Manual document review required.";
  try {
    const response = await send("https://certalyx.com/api/verify-certificate", {
      method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ certificate_id: certificateId }), cache: "no-store", signal: AbortSignal.timeout(8000),
    });
    // The service can return structured JSON for 404, revoked and signature errors.
    // Never interpret an empty or unparseable error response as a confirmed invalid ID.
    const payload: unknown = await response.json();
    const status = payload && typeof payload === "object" && "status" in payload ? payload.status : null;
    const conflictingInvalid = payload && typeof payload === "object" && "valid" in payload && payload.valid === false;
    if (response.ok && status === "valid" && !conflictingInvalid) {
      outcome = "valid";
      note = "Certalyx reported a valid ID. Manual document and holder review is still required.";
    } else if (((response.status === 404 || response.ok) && status === "not_found") ||
               (response.status === 409 && status === "invalid_signature") ||
               (response.ok && (status === "revoked" || status === "invalid"))) {
      outcome = "invalid";
      note = "Certalyx could not validate this ID. Manual document review is still required.";
    }
  } catch { /* Leave the submission in the manual review queue. */ }
  return { outcome, note };
}
