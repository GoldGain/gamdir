import type { AuthRateSubject } from "@/lib/auth-rate-limit";

/**
 * Sign-in abuse limits. The IP bucket is intentionally generous so shared
 * offices, campus networks and mobile carriers are not locked out of normal
 * use: 50 attempts per 15 minutes per IP. Per-email lockouts are short so a
 * mistaken password cannot block a verified account for longer than 60 sec.
 */
export const LOGIN_IP_LIMIT = 50;
export const LOGIN_IP_WINDOW_SECONDS = 15 * 60;
export const LOGIN_IP_BLOCK_SECONDS = 60;

export const LOGIN_EMAIL_LIMIT = 8;
export const LOGIN_EMAIL_WINDOW_SECONDS = 60;
export const LOGIN_EMAIL_BLOCK_SECONDS = 60;

export function loginRateSubjects(ip: string, email: string): AuthRateSubject[] {
  return [
    { kind: "ip", value: ip, limit: LOGIN_IP_LIMIT, windowSeconds: LOGIN_IP_WINDOW_SECONDS, blockSeconds: LOGIN_IP_BLOCK_SECONDS },
    { kind: "email", value: email, limit: LOGIN_EMAIL_LIMIT, windowSeconds: LOGIN_EMAIL_WINDOW_SECONDS, blockSeconds: LOGIN_EMAIL_BLOCK_SECONDS },
  ];
}
