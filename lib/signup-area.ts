import { FALLBACK_AUTH_DEST, sanitizeAuthRedirect } from "./auth-dest";

export const SIGNUP_AREA_PATH = "/auth/area";
const RELEASE_AT = "2026-12-10T00:00:00Z";

export function needsSignupArea(createdAt: string, settings: { prefecture_ids: unknown } | null): boolean {
  return settings === null && Date.parse(createdAt) >= Date.parse(RELEASE_AT);
}

export function signupAreaNext(value: string | null): string {
  const next = sanitizeAuthRedirect(value);
  const path = new URL(next, "https://local.invalid").pathname.replace(/\/$/u, "");
  return path === SIGNUP_AREA_PATH ? FALLBACK_AUTH_DEST : next;
}

export function signupAreaDestination(next: string): string {
  return `${SIGNUP_AREA_PATH}?next=${encodeURIComponent(signupAreaNext(next))}`;
}
