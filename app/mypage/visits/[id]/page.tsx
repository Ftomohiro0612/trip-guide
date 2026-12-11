import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  findGrowthRecordOnOrBefore,
  growthRecordHeight,
  type ChildGrowthRecord,
} from "@/lib/child-growth";
import { PHOTO_UPLOAD_ENABLED } from "@/lib/config";
import { getFacilityBySlug, isFacilityVisible } from "@/lib/facilities";
import { createClient } from "@/lib/supabase/server";
import { isInterestOtherSelected } from "@/lib/visit-other-note";
import {
  findPreviousVisit,
  formatVisitDuration,
} from "@/lib/visit-comparison";
import {
  isEventFacilitySlug,
  isMissingVisitEventSnapshotColumnError,
  visitDisplayName,
  type VisitEventSnapshot,
} from "@/lib/visit-event";
import {
  crowdingLabels,
  expectationLabels,
  familyRevisitLabels,
  fatigueLabels,
  foodLabels,
  parkingLabels,
  timeWasEnoughLabels,
  visitLabel,
  weatherLabels,
} from "@/lib/visit-labels";
import VisitPhotoGallery, {
  type VisitPhotoGalleryPhoto,
} from "./VisitPhotoGallery";
import {
  VisitComparison,
  type ComparisonVisit,
} from "./VisitComparison";
import {
  getVisitChildProfile,
  VisitChildCard,
  type VisitChildCardData,
} from "./VisitChildCard";

export const metadata: Metadata = {
  title: "おでかけ記録詳細",
  robots: {
    index: false,
    follow: false,
    googleBot: { index: false, follow: false },
  },
  openGraph: null,
  twitter: null,
};

type Visit = VisitEventSnapshot & {
  id: string;
  user_id: string;
  facility_slug: string;
  facility_name: string;
  status: "draft" | "published";
  visited_on: string | null;
  created_at: string | null;
  family_revisit: string | null;
  parent_fatigue: string | null;
  expectation_vs_reality: string | null;
  parent_memo: string | null;
  weather: string | null;
  stay_duration_min: number | null;
  time_was_enough: string | null;
  food_rating: string | null;
  crowding: string | null;
  parking: string | null;
};

type VisitPhoto = {
  id: string;
  storage_path: string;
  thumb_path: string;
  taken_on: string | null;
};

function chipLabel(labels: Record<string, string>, value: string | null): string | null {
  if (!value) return null;
  const label = visitLabel(labels, value);
  return label === "未記録" ? null : label;
}

function hasReactionTags(row: VisitChildCardData): boolean {
  return (row.visit_child_tags ?? []).some((tag) => {
    if (Array.isArray(tag.reaction_tags)) {
      return Boolean(tag.reaction_tags[0]?.label);
    }
    return Boolean(tag.reaction_tags?.label);
  });
}

function hasOtherNotes(row: VisitChildCardData): boolean {
  return (
    isInterestOtherSelected(row.interest_other_note) ||
    Boolean(row.behavior_other_note?.trim()) ||
    Boolean(row.child_diary?.trim())
  );
}

export default async function VisitDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string; p?: string }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  // アルバムから開いたときは、アルバムの同じページへ戻れるようにする
  const albumPage = Number(query.p);
  const albumPosition = query.from === "album" &&
    Number.isInteger(albumPage) && albumPage > 0 && albumPage < 1000 ? `#p=${albumPage}` : "";
  const fromCompletion = query.from === "complete";
  const backHref = fromCompletion ? "/mypage/visits/complete" : `/mypage/album${albumPosition}`;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect(`/auth/login?redirectTo=${encodeURIComponent(`/mypage/visits/${id}`)}`);
  }

  const visitSelect =
    "id, user_id, facility_slug, facility_name, status, visited_on, created_at, family_revisit, parent_fatigue, expectation_vs_reality, parent_memo, weather, stay_duration_min, time_was_enough, food_rating, crowding, parking";
  const visitWithEvent = await supabase
    .from("visits")
    .select(
      `${visitSelect}, event_id, event_title_snapshot, event_date_label_snapshot, event_venue_name_snapshot, event_prefecture_label_snapshot`,
    )
    .eq("id", id)
    .maybeSingle();
  const visit = isMissingVisitEventSnapshotColumnError(visitWithEvent.error)
    ? (
        await supabase
          .from("visits")
          .select(visitSelect)
          .eq("id", id)
          .maybeSingle()
      ).data
    : visitWithEvent.data;

  if (!visit) notFound();

  const visitRow = visit as Visit;
  if (visitRow.user_id !== user.id) notFound();
  const isDraft = visitRow.status === "draft";

  const comparisonVisitSelect =
    "id, visited_on, created_at, family_revisit, parent_fatigue, stay_duration_min, crowding";
  const [
    { data: visitChildren },
    { data: publishedOtherVisits },
    { count: otherVisitCount },
  ] = await Promise.all([
    supabase
      .from("visit_children")
      .select(
        "id, child_id, child_age_at_visit, satisfaction, interest_other_note, behavior_other_note, child_diary, children(nickname, birth_year, birth_month, avatar_url), visit_child_tags(tag_id, reaction_tags(label, tag_type))",
      )
      .eq("visit_id", visitRow.id),
    supabase
      .from("visits")
      .select(comparisonVisitSelect)
      .eq("user_id", user.id)
      .eq("facility_slug", visitRow.facility_slug)
      .eq("status", "published")
      .neq("id", visitRow.id),
    supabase
      .from("visits")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("facility_slug", visitRow.facility_slug)
      .neq("id", visitRow.id),
  ]);

  const publishedOtherVisitRows = (publishedOtherVisits ?? []) as ComparisonVisit[];
  const previousVisit = findPreviousVisit<ComparisonVisit>(
    visitRow,
    publishedOtherVisitRows,
  );
  const hasSameFacilityHistory =
    (otherVisitCount ?? publishedOtherVisitRows.length) > 0;
  let previousChildRows: VisitChildCardData[] = [];
  if (previousVisit) {
    const { data: previousVisitChildren } = await supabase
      .from("visit_children")
      .select(
        "id, child_id, child_age_at_visit, satisfaction, interest_other_note, behavior_other_note, child_diary, children(nickname, birth_year, birth_month, avatar_url), visit_child_tags(tag_id, reaction_tags(label, tag_type))",
      )
      .eq("visit_id", previousVisit.id);
    previousChildRows = (previousVisitChildren ?? []) as VisitChildCardData[];
  }

  const childRows = (visitChildren ?? []) as VisitChildCardData[];
  const childIds = Array.from(new Set(childRows.map((row) => row.child_id)));
  const { data: growthRecords } =
    visitRow.visited_on && childIds.length > 0
      ? await supabase
          .from("child_growth_records")
          .select("id, child_id, recorded_on, height_cm, created_at")
          .in("child_id", childIds)
          .lte("recorded_on", visitRow.visited_on)
          .order("recorded_on", { ascending: false })
      : { data: [] };
  const growthRows = (growthRecords ?? []) as ChildGrowthRecord[];
  const avatarPaths = childRows
    .map((row) => getVisitChildProfile(row.children)?.avatar_url)
    .filter((path): path is string => Boolean(path));
  const { data: signedAvatars } =
    avatarPaths.length > 0
      ? await supabase.storage
          .from("child-avatars")
          .createSignedUrls(avatarPaths, 60 * 60)
      : { data: [] };
  const avatarUrlByPath = new Map(
    (signedAvatars ?? []).map((row) => [row.path, row.signedUrl]),
  );
  const facility =
    visitRow.facility_slug.startsWith("manual-") ||
    isEventFacilitySlug(visitRow.facility_slug)
    ? undefined
    : getFacilityBySlug(visitRow.facility_slug);
  const hasFacilityPage = isFacilityVisible(facility);
  const isEventRecord = Boolean(visitRow.event_id);
  const displayName = visitDisplayName(visitRow);
  let photos: VisitPhotoGalleryPhoto[] = [];

  if (PHOTO_UPLOAD_ENABLED) {
    const { data: photoRows } = await supabase
      .from("visit_photos")
      .select("id, storage_path, thumb_path, taken_on")
      .eq("visit_id", visitRow.id)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    const visitPhotos = (photoRows ?? []) as VisitPhoto[];
    const photoPaths = Array.from(
      new Set(visitPhotos.flatMap((photo) => [photo.thumb_path, photo.storage_path])),
    );
    const { data: signedPhotoUrls } =
      photoPaths.length > 0
        ? await supabase.storage
            .from("visit-photos")
            .createSignedUrls(photoPaths, 60 * 60)
        : { data: [] };
    const signedPhotoUrlByPath = new Map(
      (signedPhotoUrls ?? []).map((row) => [row.path, row.signedUrl]),
    );
    photos = visitPhotos.map((photo) => ({
      id: photo.id,
      storagePath: photo.storage_path,
      thumbPath: photo.thumb_path,
      thumbUrl: signedPhotoUrlByPath.get(photo.thumb_path) ?? null,
      fullUrl: signedPhotoUrlByPath.get(photo.storage_path) ?? null,
      takenOn: photo.taken_on,
    }));
  }

  const reflectiveChildRows = childRows.filter(
    (row) => Boolean(row.satisfaction) || hasReactionTags(row) || hasOtherNotes(row),
  );
  const summaryItems = [
    { label: "また行きたいか", value: chipLabel(familyRevisitLabels, visitRow.family_revisit) },
    { label: "親の疲れ度", value: chipLabel(fatigueLabels, visitRow.parent_fatigue) },
    { label: "天気", value: chipLabel(weatherLabels, visitRow.weather) },
    { label: "混雑", value: chipLabel(crowdingLabels, visitRow.crowding) },
    { label: "アクセス・移動", value: chipLabel(parkingLabels, visitRow.parking) },
    {
      label: "滞在時間",
      value: visitRow.stay_duration_min
        ? formatVisitDuration(visitRow.stay_duration_min)
        : null,
    },
    {
      label: "時間は足りたか",
      value: chipLabel(timeWasEnoughLabels, visitRow.time_was_enough),
    },
    { label: "ごはん・食事", value: chipLabel(foodLabels, visitRow.food_rating) },
    {
      label: "期待との比較",
      value: chipLabel(expectationLabels, visitRow.expectation_vs_reality),
    },
  ].filter((item): item is { label: string; value: string } => Boolean(item.value));
  return (
    <main data-visit-memory-screen className="min-h-screen bg-[#fbf6ee] text-stone-800">
      <div className="mx-auto max-w-3xl space-y-7 px-4 pb-10 pt-5 sm:px-8 sm:pt-8">
        <div className="flex items-center justify-between gap-4">
          <Link href={backHref} className="py-2 text-sm font-bold text-stone-600 underline underline-offset-4">
            {fromCompletion ? "← 保存結果に戻る" : "← アルバムに戻る"}
          </Link>
          <Link href={`/mypage/visits/${visitRow.id}/edit`} className="rounded-full border border-stone-300 px-4 py-2 text-xs font-bold text-stone-600 hover:bg-white">
            {isDraft ? "下書きを編集" : "編集"}
          </Link>
        </div>

        <header className="space-y-2">
          {visitRow.visited_on && (
            <time dateTime={visitRow.visited_on} className="text-sm font-black tracking-widest text-amber-800">
              {visitRow.visited_on.replaceAll("-", "/")}
            </time>
          )}
          <h1 className="break-words text-3xl font-black leading-tight text-stone-900 sm:text-4xl">{displayName}</h1>
          {isDraft && <p className="text-xs font-bold text-amber-800">下書き</p>}
          {isEventRecord && visitRow.event_date_label_snapshot && (
            <p className="text-sm text-stone-600">{visitRow.event_date_label_snapshot}</p>
          )}
          {isEventRecord && visitRow.event_venue_name_snapshot && (
            <p className="text-sm text-stone-600">
              {visitRow.event_venue_name_snapshot}
              {visitRow.event_prefecture_label_snapshot ? `（${visitRow.event_prefecture_label_snapshot}）` : ""}
            </p>
          )}
        </header>

        {photos.length > 0 && (
          <div className="overflow-hidden rounded-[1.5rem] bg-white shadow-sm ring-1 ring-amber-900/10">
            <VisitPhotoGallery visitId={visitRow.id} initialPhotos={photos} deletable={false} variant="large" />
          </div>
        )}

        {visitRow.parent_memo?.trim() && (
          <blockquote className="border-l-4 border-amber-400 pl-4">
            <p className="mb-1 text-xs font-bold text-amber-800">日記・メモ</p>
            <p className="whitespace-pre-wrap break-words text-base leading-relaxed">{visitRow.parent_memo.trim()}</p>
          </blockquote>
        )}

        {reflectiveChildRows.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-lg font-black text-stone-900">子どもたちの思い出</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {reflectiveChildRows.map((row) => {
                const child = getVisitChildProfile(row.children);
                if (!child) return null;
                const growthRecord = findGrowthRecordOnOrBefore(growthRows, row.child_id, visitRow.visited_on);
                return (
                  <VisitChildCard
                    key={row.id}
                    row={row}
                    visitedOn={visitRow.visited_on}
                    avatarUrl={child.avatar_url ? avatarUrlByPath.get(child.avatar_url) ?? null : null}
                    approximateHeightCm={growthRecord ? growthRecordHeight(growthRecord) : null}
                  />
                );
              })}
            </div>
          </section>
        )}

        {summaryItems.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-lg font-black text-stone-900">この日のおでかけ</h2>
            <dl className="grid gap-x-6 gap-y-2 border-y border-amber-900/15 py-4 text-sm sm:grid-cols-2">
              {summaryItems.map(({ label, value }) => (
                <div key={label} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <dt className="text-xs font-bold text-stone-600">{label}</dt>
                  <dd className="font-medium">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        {previousVisit && (
          <details className="space-y-3">
            <summary className="cursor-pointer text-sm font-bold text-stone-600">前に行ったときの記録と見比べる</summary>
            <VisitComparison
              previousVisit={previousVisit}
              currentVisit={visitRow}
              previousChildren={previousChildRows}
              currentChildren={childRows}
            />
          </details>
        )}

        {(hasSameFacilityHistory || hasFacilityPage) && (
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-bold text-stone-600">
            {hasSameFacilityHistory && (
              <Link href={`/mypage/visits/facility/${visitRow.facility_slug}`} className="underline underline-offset-4">
                この場所での思い出をすべて見る
              </Link>
            )}
            {hasFacilityPage && (
              <Link href={`/facilities/${facility.slug}`} className="underline underline-offset-4">
                施設ページを見る
              </Link>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
