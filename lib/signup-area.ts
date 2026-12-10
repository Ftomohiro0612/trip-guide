import { FALLBACK_AUTH_DEST, sanitizeAuthRedirect } from "./auth-dest";

export const SIGNUP_AREA_PATH = "/auth/area";
// Fixed activation boundary for the first production release. Later deploys
// must keep it so accounts made before the feature went live remain excluded.
const RELEASE_AT = "2026-12-10T02:10:00Z";

export function needsSignupArea(createdAt: string, settings: { prefecture_ids: unknown } | null): boolean {
  // The local production-build E2E runner can exercise the signup flow before
  // activation. This server process variable is absent from the deployed Worker.
  const releaseAt = process.env.MEMORIPS_SIGNUP_AREA_TEST_RELEASE_AT ?? RELEASE_AT;
  return settings === null && Date.parse(createdAt) >= Date.parse(releaseAt);
}

export function signupAreaNext(value: string | null): string {
  const next = sanitizeAuthRedirect(value);
  const path = new URL(next, "https://local.invalid").pathname.replace(/\/$/u, "");
  return path === SIGNUP_AREA_PATH ? FALLBACK_AUTH_DEST : next;
}

export function signupAreaDestination(next: string): string {
  return `${SIGNUP_AREA_PATH}?next=${encodeURIComponent(signupAreaNext(next))}`;
}
