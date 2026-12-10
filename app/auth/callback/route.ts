import { NextResponse } from "next/server";
import { FALLBACK_AUTH_DEST, sanitizeAuthRedirect } from "@/lib/auth-dest";
import { createClient } from "@/lib/supabase/server";
import { needsSignupArea, signupAreaDestination } from "@/lib/signup-area";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type");
  const next = sanitizeAuthRedirect(url.searchParams.get("next"));

  const supabase = await createClient();

  const result = code
    // OAuth (Google) PKCE フロー
    ? await supabase.auth.exchangeCodeForSession(code)
    // メール確認リンクのフロー
    : tokenHash && type ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type: type as "signup" | "recovery" | "email" }) : null;

  const redirectUrl = new URL(next, url.origin);
  const safeRedirectUrl =
    redirectUrl.origin === url.origin
      ? redirectUrl
      : new URL(FALLBACK_AUTH_DEST, url.origin);

  const authUser = result?.data.user;
  if (!result?.error && authUser && type !== "recovery" && needsSignupArea(authUser.created_at, null)) {
    const { data, error } = await supabase.from("mypage_recommendation_settings")
      .select("prefecture_ids").eq("user_id", authUser.id).maybeSingle();
    if (!error && needsSignupArea(authUser.created_at, data)) {
      return NextResponse.redirect(new URL(signupAreaDestination(next), url.origin));
    }
  }

  return NextResponse.redirect(safeRedirectUrl);
}
