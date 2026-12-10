import type { Metadata } from "next";
import { redirect } from "next/navigation";
import RecommendationPrefectureForm from "@/app/mypage/settings/RecommendationPrefectureForm";
import { buildLoginRedirect } from "@/lib/auth-dest";
import { prefectures } from "@/lib/facilities";
import { needsSignupArea, signupAreaNext } from "@/lib/signup-area";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "よく遊ぶ地域", robots: { index: false, follow: false } };

export default async function SignupAreaPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next: rawNext } = await searchParams;
  const next = signupAreaNext(typeof rawNext === "string" ? rawNext : null);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(buildLoginRedirect(next));
  if (!needsSignupArea(user.created_at, null)) redirect(next);
  const { data, error } = await supabase.from("mypage_recommendation_settings")
    .select("prefecture_ids").eq("user_id", user.id).maybeSingle();
  if (error || !needsSignupArea(user.created_at, data)) redirect(next);

  return (
    <main className="mx-auto max-w-xl px-4 py-6 sm:py-10">
      <RecommendationPrefectureForm options={prefectures.map(({ id, name }) => ({ id, name }))}
        initialPrefectureIds={[]} signupNext={next} />
    </main>
  );
}
