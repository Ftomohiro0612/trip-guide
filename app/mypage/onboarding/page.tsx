import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import OnboardingContent from "./OnboardingContent";

export const metadata: Metadata = { title: "ようこそ | マイページ" };

export default async function MypageOnboardingPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/auth/login?redirectTo=/mypage/onboarding");
  }

  const [{ count: childCount }, { count: visitCount }, { data: settings }] = await Promise.all([
    supabase
      .from("children")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id),
    supabase
      .from("visits")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("status", "published"),
    supabase.from("mypage_recommendation_settings").select("prefecture_ids").eq("user_id", user.id).maybeSingle(),
  ]);

  if ((childCount ?? 0) > 0 || (visitCount ?? 0) > 0) {
    redirect("/mypage");
  }

  return <OnboardingContent hasArea={Boolean(settings?.prefecture_ids?.length)} />;
}
