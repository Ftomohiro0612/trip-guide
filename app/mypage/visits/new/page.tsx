"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import ChildAvatar from "@/components/ChildAvatar";
import ChildRegistrationNudge from "@/components/ChildRegistrationNudge";
import { childAgeAtVisit } from "@/lib/child-age";
import { PHOTO_UPLOAD_ENABLED } from "@/lib/config";
import {
  clearGuestRecordDraft,
  readGuestRecordDraft,
  type GuestRecordDraft,
} from "@/lib/guest-record";
import { getRecommendedForTagMeta } from "@/lib/recommended-tags";
import { createClient } from "@/lib/supabase/client";
import {
  isMissingVisitEventSnapshotColumnError,
  makeEventFacilitySlug,
  type EventVisitPrefill,
} from "@/lib/visit-event";
import { encodeInterestOtherNote } from "@/lib/visit-other-note";
import {
  storeVisitCompletion,
  takeVisitPresetChildren,
} from "@/lib/visit-flow-session";
import VisitPhotoUploader, {
  type VisitPhotoUploaderHandle,
} from "../VisitPhotoUploader";

type Child = {
  id: string;
  nickname: string;
  birth_year: number;
  birth_month: number;
  avatar_url: string | null;
  avatarUrl?: string | null;
};

import { OptionButtons, VisitDetailQuestions } from "../VisitRecordFields";
import { VisitChildSatisfaction, VisitReactionQuestion } from "../VisitChildQuestions";
import {
  familyRevisitOptions, fatigueOptions, INTEREST_OTHER, isOtherReaction, optionalVisitEvaluations,
  type FamilyRevisit, type ParentFatigue, type ReactionTag, type Satisfaction, type VisitDetailColumns,
} from "@/lib/visit-record-fields";
import { tokyoVisitDate } from "@/lib/visit-photo-days";
import FromPhotoVisitDraftsClient from "../from-photo/FromPhotoVisitDraftsClient";

type DateChoice = "today" | "yesterday" | "custom";
type FacilitySuggestion = {
  slug: string;
  name: string;
  category: string;
  prefecture: string;
};

type VisitCompletionContext = {
  facilitySlug: string;
};

type OtherNotes = {
  interest: string;
  behavior: string;
};

function dateForChoice(choice: DateChoice, customDate: string): string {
  if (choice === "custom") return customDate;
  return tokyoVisitDate(new Date(Date.now() - (choice === "yesterday" ? 86_400_000 : 0)));
}

function makeFacilitySlug(name: string): string {
  const encoded = Array.from(name.trim())
    .map((char) => char.codePointAt(0)?.toString(36) ?? "")
    .filter(Boolean)
    .join("-");
  return `manual-${encoded.slice(0, 120) || Date.now().toString(36)}`;
}

function normalizeOtherNote(value: string, selected: boolean): string | null {
  if (!selected) return null;
  const note = value.trim();
  return note ? note : null;
}

function isBehaviorOtherTag(tag: ReactionTag): boolean {
  return tag.tag_type !== "interest" && isOtherReaction(tag);
}

export default function NewVisitPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const facilitySlugFromUrl = searchParams.get("facility") ?? "";
  const nameFromUrl = searchParams.get("name") ?? "";
  const eventIdFromUrl = searchParams.get("event")?.trim() ?? "";
  const restoreGuestDraft = searchParams.get("guestDraft") === "1";
  const photoUploaderRef = useRef<VisitPhotoUploaderHandle>(null);
  const submissionLockedRef = useRef(false);

  const [eventForVisit, setEventForVisit] =
    useState<EventVisitPrefill | null>(null);
  const [eventLoading, setEventLoading] = useState(Boolean(eventIdFromUrl));
  const [facilityName, setFacilityName] = useState(nameFromUrl);
  const [facilitySlug, setFacilitySlug] = useState(facilitySlugFromUrl);
  const [suggestions, setSuggestions] = useState<FacilitySuggestion[]>([]);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [dateChoice, setDateChoice] = useState<DateChoice>("today");
  const [customDate, setCustomDate] = useState("");
  const [children, setChildren] = useState<Child[]>([]);
  const [selectedChildIds, setSelectedChildIds] = useState<string[]>([]);
  const [satisfactions, setSatisfactions] = useState<Record<string, Satisfaction>>({});
  const [familyRevisit, setFamilyRevisit] = useState<FamilyRevisit | "">("");
  const [parentFatigue, setParentFatigue] = useState<ParentFatigue | "">("");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [details, setDetails] = useState<Partial<VisitDetailColumns>>({});
  const [reactionTagMaster, setReactionTagMaster] = useState<ReactionTag[]>([]);
  const [childTags, setChildTags] = useState<Record<string, string[]>>({});
  const [interestOtherSelected, setInterestOtherSelected] = useState<
    Record<string, boolean>
  >({});
  const [childOtherNotes, setChildOtherNotes] = useState<Record<string, OtherNotes>>(
    {},
  );
  const [childDiaries, setChildDiaries] = useState<Record<string, string>>({});
  const [parentMemo, setParentMemo] = useState("");
  const [restoredGuestDraft, setRestoredGuestDraft] =
    useState<GuestRecordDraft | null>(null);
  const [loading, setLoading] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdVisitId, setCreatedVisitId] = useState<string | null>(null);
  const [createdVisitContext, setCreatedVisitContext] =
    useState<VisitCompletionContext | null>(null);

  useEffect(() => {
    if (!eventIdFromUrl) return;
    let active = true;

    async function loadEvent() {
      setEventLoading(true);
      try {
        const response = await fetch(
          `/api/events/${encodeURIComponent(eventIdFromUrl)}`,
        );
        if (!response.ok) throw new Error("event_not_found");
        const event = (await response.json()) as EventVisitPrefill;
        if (!active) return;
        setEventForVisit(event);
        setError(null);
        setFacilityName(event.venueName);
        setFacilitySlug(event.facilitySlug ?? "");
        setDateChoice("custom");
        setCustomDate(event.visitedOn);
      } catch {
        if (!active) return;
        setEventForVisit(null);
        setError(
          "指定されたイベントが見つかりません。掲載ページからもう一度お試しください。",
        );
      } finally {
        if (active) setEventLoading(false);
      }
    }

    void loadEvent();
    return () => {
      active = false;
    };
  }, [eventIdFromUrl]);

  useEffect(() => {
    if (!restoreGuestDraft) return;
    const restoreId = window.setTimeout(() => {
      const guestDraft = readGuestRecordDraft();
      if (
        !guestDraft ||
        guestDraft.facilitySlug !== facilitySlugFromUrl ||
        guestDraft.facilityName !== nameFromUrl
      ) {
        return;
      }

      setRestoredGuestDraft(guestDraft);
      setDateChoice("custom");
      setCustomDate(guestDraft.visitedOn);
      setFamilyRevisit(guestDraft.familyRevisit);
      setParentFatigue(guestDraft.parentFatigue);
      setDetailsOpen(true);
      setParentMemo(guestDraft.note);
    }, 0);

    return () => window.clearTimeout(restoreId);
  }, [facilitySlugFromUrl, nameFromUrl, restoreGuestDraft]);

  useEffect(() => {
    let active = true;

    async function loadChildren() {
      const supabase = createClient();
      let childrenResult = await supabase
        .from("children")
        .select("id, nickname, birth_year, birth_month, avatar_url")
        .order("sort_order", { ascending: true });
      if (childrenResult.error?.message.includes("sort_order")) {
        childrenResult = await supabase
          .from("children")
          .select("id, nickname, birth_year, birth_month, avatar_url")
          .order("created_at", { ascending: true });
      }

      const { data: tagData } = await supabase
        .from("reaction_tags")
        .select("id, label, category, sort_order, tag_type")
        .eq("is_active", true)
        .order("sort_order");

      if (!active) return;
      if (tagData) setReactionTagMaster(tagData as ReactionTag[]);
      const { data, error: childrenError } = childrenResult;
      if (childrenError) {
        setError(childrenError.message);
      } else {
        const childRows = (data ?? []) as Child[];
        const guestDraft = restoreGuestDraft ? readGuestRecordDraft() : null;
        const matchingGuestDraft =
          guestDraft &&
          guestDraft.facilitySlug === facilitySlugFromUrl &&
          guestDraft.facilityName === nameFromUrl
            ? guestDraft
            : null;
        const avatarPaths = childRows
          .map((child) => child.avatar_url)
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
        setChildren(
          childRows.map((child) => ({
            ...child,
            avatarUrl: child.avatar_url
              ? avatarUrlByPath.get(child.avatar_url) ?? null
              : null,
          })),
        );
        if (matchingGuestDraft) {
          if (childRows.length === 0) {
            setParentMemo(
              `${matchingGuestDraft.note}\n\nお試しで選んだ興味：${matchingGuestDraft.interestTagIds
                  .map((tag) => getRecommendedForTagMeta(tag).label)
                  .join("、")}`,
            );
          } else {
            setChildTags(
              Object.fromEntries(
                childRows.map((child) => [
                  child.id,
                  matchingGuestDraft.interestTagIds,
                ]),
              ),
            );
          }
        }
        const childIdSet = new Set(childRows.map((child) => child.id));
        const presetChildIds = takeVisitPresetChildren();
        setSelectedChildIds(
          presetChildIds === null
            ? childRows.map((child) => child.id)
            : presetChildIds.filter((childId) => childIdSet.has(childId)),
        );
      }
      setInitializing(false);
    }

    loadChildren();
    return () => {
      active = false;
    };
  }, [facilitySlugFromUrl, nameFromUrl, restoreGuestDraft]);

  useEffect(() => {
    if (!loading) submissionLockedRef.current = false;
  }, [loading]);

  useEffect(() => {
    const query = facilityName.trim();
    if (
      eventIdFromUrl ||
      facilitySlugFromUrl ||
      facilitySlug ||
      query.length < 2
    ) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/facilities/search?q=${encodeURIComponent(query)}`,
          { signal: controller.signal },
        );
        if (!response.ok) return;
        const data = (await response.json()) as { results?: FacilitySuggestion[] };
        setSuggestions(data.results ?? []);
        setSuggestionsOpen(true);
      } catch (fetchError) {
        if ((fetchError as Error).name !== "AbortError") {
          setSuggestions([]);
          setSuggestionsOpen(false);
        }
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [eventIdFromUrl, facilityName, facilitySlug, facilitySlugFromUrl]);

  const visitedOn = useMemo(
    () => dateForChoice(dateChoice, customDate),
    [dateChoice, customDate],
  );

  const selectedChildren = children.filter((child) =>
    selectedChildIds.includes(child.id),
  );
  const interestTags = reactionTagMaster.filter(
    (tag) => tag.tag_type === "interest" && tag.id !== "other" && tag.label !== "その他",
  );
  const behaviorTags = reactionTagMaster.filter(
    (tag) => tag.tag_type !== "interest",
  );

  const allSelectedChildrenRated =
    selectedChildren.length === 0 ||
    selectedChildren.every((child) => satisfactions[child.id]);

  const canSubmit =
    facilityName.trim().length > 0 &&
    (!eventIdFromUrl || Boolean(eventForVisit)) &&
    Boolean(visitedOn) &&
    allSelectedChildrenRated &&
    !loading &&
    !eventLoading &&
    !initializing &&
    (!PHOTO_UPLOAD_ENABLED || !photoBusy);

  function toggleChild(childId: string) {
    setSelectedChildIds((current) =>
      current.includes(childId)
        ? current.filter((id) => id !== childId)
        : [...current, childId],
    );
  }

  function updateOtherNote(
    childId: string,
    field: keyof OtherNotes,
    value: string,
  ) {
    setChildOtherNotes((current) => ({
      ...current,
      [childId]: {
        interest: current[childId]?.interest ?? "",
        behavior: current[childId]?.behavior ?? "",
        [field]: value,
      },
    }));
  }

  function finishAfterSave(visitId: string) {
    setCreatedVisitId(null);
    setCreatedVisitContext(null);
    if (PHOTO_UPLOAD_ENABLED) {
      photoUploaderRef.current?.reset();
    }
    storeVisitCompletion({
      visitId,
      entryMethod: "standard",
      returnFacility: facilitySlugFromUrl || undefined,
    });
    if (restoredGuestDraft) clearGuestRecordDraft();
    router.replace("/mypage/visits/complete");
  }

  async function uploadPhotosForVisit(
    visitId: string,
    context: VisitCompletionContext,
  ) {
    if (!PHOTO_UPLOAD_ENABLED) return true;

    const photoResult = await photoUploaderRef.current?.upload(visitId);
    if (photoResult && !photoResult.ok) {
      setCreatedVisitId(visitId);
      setCreatedVisitContext(context);
      setError(`記録は保存済みです。写真だけ再試行できます。${photoResult.error}`);
      setLoading(false);
      return false;
    }
    return true;
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submissionLockedRef.current || !canSubmit) return;
    submissionLockedRef.current = true;

    setLoading(true);
    setError(null);

    if (createdVisitId) {
      const retryContext = createdVisitContext ?? {
        facilitySlug: facilitySlugFromUrl || facilitySlug || makeFacilitySlug(facilityName),
      };
      if (await uploadPhotosForVisit(createdVisitId, retryContext)) {
        finishAfterSave(createdVisitId);
      }
      return;
    }

    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      setError("ログインが必要です");
      setLoading(false);
      return;
    }

    const visitedDate = new Date(`${visitedOn}T00:00:00`);
    const visitedYear = visitedDate.getFullYear();
    const visitedMonth = visitedDate.getMonth() + 1;
    const today = tokyoVisitDate();
    const savedFacilitySlug = eventForVisit
      ? eventForVisit.facilitySlug ?? makeEventFacilitySlug(eventForVisit.id)
      : facilitySlugFromUrl || facilitySlug || makeFacilitySlug(facilityName);
    const savedFacilityName = eventForVisit
      ? eventForVisit.venueName
      : facilityName.trim();
    const visitCompletionContext: VisitCompletionContext = {
      facilitySlug: savedFacilitySlug,
    };

    const eventDateLabel = eventForVisit
      ? `${eventForVisit.dateLabel}${
          eventForVisit.timeLabel ? ` / ${eventForVisit.timeLabel}` : ""
        }`
      : null;
    const { data: visit, error: visitError } = await supabase
      .from("visits")
      .insert({
        user_id: user.id,
        facility_slug: savedFacilitySlug,
        facility_name: savedFacilityName,
        visited_on: visitedOn,
        visited_year: visitedYear,
        visited_month: visitedMonth,
        date_precision: "exact",
        is_past_entry: visitedOn < today,
        ...optionalVisitEvaluations(familyRevisit, parentFatigue),
        weather: details.weather ?? null,
        crowding: details.crowding ?? null,
        parking: details.parking ?? null,
        stay_duration_min: details.stay_duration_min ?? null,
        time_was_enough: details.time_was_enough ?? null,
        food_rating: details.food_rating ?? null,
        expectation_vs_reality: details.expectation_vs_reality ?? null,
        parent_memo: parentMemo.trim() || null,
        ...(eventForVisit
          ? {
              event_id: eventForVisit.id,
              event_title_snapshot: eventForVisit.title,
              event_date_label_snapshot: eventDateLabel,
              event_venue_name_snapshot: eventForVisit.venueName,
              event_prefecture_label_snapshot: eventForVisit.prefectureLabel,
            }
          : {}),
      })
      .select("id")
      .single();

    if (visitError || !visit) {
      setError(
        eventForVisit && isMissingVisitEventSnapshotColumnError(visitError)
          ? "イベント記録はデータベース更新後に利用できます。通常のおでかけ記録は引き続き利用できます。"
          : visitError?.message ?? "保存に失敗しました",
      );
      setLoading(false);
      return;
    }

    if (selectedChildren.length > 0) {
      const rows = selectedChildren.map((child) => ({
        visit_id: visit.id,
        child_id: child.id,
        satisfaction: satisfactions[child.id],
        child_age_at_visit: childAgeAtVisit(
          visitedOn,
          child.birth_year,
          child.birth_month,
        ),
        interest_other_note: encodeInterestOtherNote(
          childOtherNotes[child.id]?.interest ?? "",
          Boolean(interestOtherSelected[child.id]),
        ),
        behavior_other_note: normalizeOtherNote(
          childOtherNotes[child.id]?.behavior ?? "",
          (childTags[child.id] ?? []).some((tagId) => {
            const tag = reactionTagMaster.find((item) => item.id === tagId);
            return tag ? isBehaviorOtherTag(tag) : false;
          }),
        ),
        child_diary: childDiaries[child.id]?.trim() || null,
      }));

      const { data: visitChildRows, error: childError } = await supabase
        .from("visit_children")
        .insert(rows)
        .select("id, child_id");
      if (childError) {
        setError(childError.message);
        setLoading(false);
        return;
      }

      const tagRows = (visitChildRows ?? []).flatMap((row) =>
        (childTags[row.child_id] ?? []).map((tagId) => ({
          visit_child_id: row.id,
          tag_id: tagId,
        })),
      );

      if (tagRows.length > 0) {
        const { error: tagError } = await supabase
          .from("visit_child_tags")
          .insert(tagRows);
        if (tagError) {
          setError(tagError.message);
          setLoading(false);
          return;
        }
      }
    }

    if (!(await uploadPhotosForVisit(visit.id, visitCompletionContext))) {
      return;
    }
    finishAfterSave(visit.id);
  }

  return (
    <main className="min-h-screen bg-[#fffaf3]">
      <div className="mx-auto max-w-lg space-y-5 px-4 py-6">
        <Link
          href="/mypage"
          className="inline-flex text-sm font-bold text-slate-400 transition-colors hover:text-slate-600"
        >
          ← マイページ
        </Link>

        <header>
          <p className="text-xs font-black tracking-[0.18em] text-amber-600">
            {eventForVisit ? "EVENT MEMORY" : "NEW MEMORY"}
          </p>
          <h1 className="mt-1 text-2xl font-black text-slate-950">
            {eventForVisit
              ? "今日のイベント体験を残す"
              : "今日のおでかけを残す"}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            必須項目だけなら30秒で残せます。
          </p>
        </header>

        {restoredGuestDraft && (
          <section className="rounded-2xl bg-emerald-50 p-4 shadow-sm ring-1 ring-emerald-100">
            <p className="text-sm font-bold text-emerald-950">
              思い出カードの内容を引き継ぎました
            </p>
            <dl className="mt-2 space-y-1 text-xs leading-relaxed text-emerald-900">
              <div className="flex gap-2">
                <dt className="shrink-0 font-bold">訪問日</dt>
                <dd>{restoredGuestDraft.visitedOn}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="shrink-0 font-bold">ひとこと</dt>
                <dd>{restoredGuestDraft.note}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="shrink-0 font-bold">興味タグ</dt>
                <dd>
                  {restoredGuestDraft.interestTagIds
                    .map((tag) => getRecommendedForTagMeta(tag).label)
                    .join("、")}
                </dd>
              </div>
            </dl>
            <p className="mt-2 text-xs text-emerald-700">
              写真は安全のため引き継いでいません。
            </p>
          </section>
        )}

        {error && (
          <div className="rounded-xl bg-red-50 px-4 py-3 text-xs text-red-700 ring-1 ring-red-200">
            {error}
          </div>
        )}

        {PHOTO_UPLOAD_ENABLED && (eventIdFromUrl ? (
          <section className="rounded-2xl bg-white p-4 ring-1 ring-amber-100">
            <VisitPhotoUploader ref={photoUploaderRef} initialExistingCount={0}
              visitedOn={visitedOn} disabled={loading || initializing} onBusyChange={setPhotoBusy} />
          </section>
        ) : (
          <FromPhotoVisitDraftsClient childrenOptions={children} tags={reactionTagMaster}
            ready={!initializing} prefill={facilitySlugFromUrl && nameFromUrl ? {
              slug: facilitySlugFromUrl, name: nameFromUrl,
            } : undefined} />
        ))}

        <form onSubmit={handleSubmit} className="space-y-5">
          <section className="space-y-5 rounded-[2rem] bg-white p-4 shadow-lg shadow-amber-950/5 ring-1 ring-amber-100/70 sm:p-5">
            <div>
              <p className="text-xs font-black tracking-[0.16em] text-amber-600">
                01 · おでかけ先
              </p>
              <h2 className="mt-1 text-lg font-black text-slate-950">
                {PHOTO_UPLOAD_ENABLED && !eventIdFromUrl ? "写真なしで記録する" : "今日の景色と場所"}
              </h2>
            </div>

            {eventForVisit && (
              <div className="rounded-2xl bg-violet-50 p-4 ring-1 ring-violet-100">
                <span className="inline-flex rounded-full bg-violet-600 px-2.5 py-1 text-xs font-bold text-white">
                  イベント記録
                </span>
                <h2 className="mt-2 text-lg font-black leading-snug text-violet-950">
                  {eventForVisit.title}
                </h2>
                <p className="mt-1 text-sm font-medium text-violet-800">
                  {eventForVisit.dateLabel}
                  {eventForVisit.timeLabel ? ` / ${eventForVisit.timeLabel}` : ""}
                </p>
                <p className="mt-1 text-xs text-violet-700">
                  {eventForVisit.prefectureLabel} · {eventForVisit.venueName}
                </p>
              </div>
            )}

            <div className="space-y-2">
              <label className="block text-sm font-bold text-slate-800">
                {eventForVisit ? "会場・施設" : "施設名"}
              </label>
              {(eventForVisit || facilitySlugFromUrl) && (
                <p className="text-xs font-medium text-emerald-600">
                  {eventForVisit
                    ? "イベント情報から自動入力"
                    : "施設ページから自動入力"}
                </p>
              )}
              <input
                type="text"
                value={facilityName}
                readOnly={Boolean(eventIdFromUrl)}
                onChange={(event) => {
                  setFacilityName(event.target.value);
                  setFacilitySlug("");
                  setSuggestions([]);
                  setSuggestionsOpen(false);
                }}
                onFocus={() => {
                  if (!facilitySlugFromUrl && suggestions.length > 0) {
                    setSuggestionsOpen(true);
                  }
                }}
                placeholder="施設名を入力、例: 富士山こどもの国"
                className="w-full rounded-xl bg-slate-50 px-3 py-3 text-sm ring-1 ring-slate-200 transition-shadow focus:outline-none focus:ring-2 focus:ring-brand read-only:text-slate-600"
              />
              {!facilitySlugFromUrl &&
                suggestionsOpen &&
                suggestions.length > 0 && (
                  <div className="rounded-xl bg-white py-2 shadow-lg ring-1 ring-slate-200">
                    {suggestions.map((suggestion) => (
                      <button
                        key={suggestion.slug}
                        type="button"
                        onClick={() => {
                          setFacilityName(suggestion.name);
                          setFacilitySlug(suggestion.slug);
                          setSuggestionsOpen(false);
                        }}
                        className="w-full px-3 py-2 text-left transition-colors hover:bg-slate-50"
                      >
                        <span className="block text-sm font-medium text-slate-800">
                          {suggestion.name}
                        </span>
                        <span className="block text-xs text-slate-400">
                          {suggestion.prefecture} / {suggestion.category}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
            </div>

            <div className="space-y-2">
              <p className="text-sm font-bold text-slate-800">訪問日</p>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { value: "today", label: "今日" },
                  { value: "yesterday", label: "昨日" },
                  { value: "custom", label: "日付を選ぶ" },
                ].map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setDateChoice(option.value as DateChoice)}
                    className={`rounded-xl px-1 py-2 text-sm font-medium ring-1 transition-colors ${
                      dateChoice === option.value
                        ? "bg-brand text-white ring-brand"
                        : "bg-slate-50 text-slate-600 ring-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              {dateChoice === "custom" && (
                <input
                  type="date"
                  value={customDate}
                  onChange={(event) => setCustomDate(event.target.value)}
                  className="w-full rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-brand"
                />
              )}
            </div>

          </section>

          {children.length === 0 && (
            <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-amber-100/70">
              <div>
                <p className="text-xs font-black tracking-[0.16em] text-amber-600">
                  02 · 一緒に行った子ども
                </p>
                <p className="mt-1 text-sm text-slate-500">
                  子どもを登録すると、反応も一緒に残せます。
                </p>
              </div>
              <ChildRegistrationNudge />
            </section>
          )}

          {children.length > 0 && (
          <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-amber-100/70">
            <div>
              <p className="text-xs font-black tracking-[0.16em] text-amber-600">
                02 · 一緒に行った子ども
              </p>
              <h2 className="mt-1 text-lg font-black text-slate-950">
                今回行った子ども
              </h2>
            </div>
            <div className="space-y-2">
              {children.map((child) => (
                <label
                  key={child.id}
                  className="flex items-center gap-3 rounded-xl bg-slate-50 px-3 py-2.5 text-sm ring-1 ring-slate-200"
                >
                  <input
                    type="checkbox"
                    checked={selectedChildIds.includes(child.id)}
                    onChange={() => toggleChild(child.id)}
                    className="h-4 w-4 accent-brand"
                  />
                  <ChildAvatar
                    childId={child.id}
                    nickname={child.nickname}
                    avatarUrl={child.avatarUrl ?? null}
                    size="sm"
                  />
                  <span className="font-medium text-slate-800">{child.nickname}</span>
                </label>
              ))}
            </div>
          </section>
        )}

          {selectedChildren.length > 0 && (
          <section className="space-y-4 rounded-2xl bg-[#fffcf7] p-4 shadow-sm ring-1 ring-amber-100">
            <div>
              <p className="text-xs font-black tracking-[0.16em] text-amber-600">
                03 · その子の反応
              </p>
              <h2 className="mt-1 text-lg font-black text-slate-950">
                子どもごとの満足度
              </h2>
            </div>
            {selectedChildren.map((child) => (
              <div key={child.id} className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-100">
                <div className="flex items-center gap-2">
                  <ChildAvatar
                    childId={child.id}
                    nickname={child.nickname}
                    avatarUrl={child.avatarUrl ?? null}
                    size="sm"
                  />
                  <p className="text-sm font-semibold text-slate-800">{child.nickname}</p>
                </div>
                <VisitChildSatisfaction value={satisfactions[child.id] ?? ""}
                  onChange={(value) => setSatisfactions((current) => ({ ...current, [child.id]: value }))} />
                {reactionTagMaster.length > 0 && (
                  <div className="space-y-3">
                    {(["interest", "behavior"] as const).map((kind) => {
                      const tags = kind === "interest" ? interestTags : behaviorTags;
                      const selectedIds = (childTags[child.id] ?? []).filter((id) => tags.some((tag) => tag.id === id));
                      if (kind === "interest" && interestOtherSelected[child.id]) selectedIds.push(INTEREST_OTHER);
                      return <VisitReactionQuestion key={kind} nickname={child.nickname} kind={kind}
                        tags={tags} selectedIds={selectedIds} otherNote={childOtherNotes[child.id]?.[kind] ?? ""}
                        onNote={(note) => updateOtherNote(child.id, kind, note)}
                        onToggle={(id) => {
                          if (id === INTEREST_OTHER) {
                            setInterestOtherSelected((current) => ({ ...current, [child.id]: !current[child.id] }));
                          } else {
                            setChildTags((current) => {
                              const ids = current[child.id] ?? [];
                              return { ...current, [child.id]: ids.includes(id) ? ids.filter((tagId) => tagId !== id) : [...ids, id] };
                            });
                          }
                        }} />;
                    })}
                    {(childTags[child.id]?.length ?? 0) === 0 && !interestOtherSelected[child.id] &&
                      <p className="text-xs text-slate-400">スキップしてもOKです</p>}
                  </div>
                )}
                <div className="mt-4 space-y-1.5 rounded-xl bg-violet-50/70 p-3 ring-1 ring-violet-100">
                  <label
                    htmlFor={`child-diary-${child.id}`}
                    className="block text-xs font-bold text-violet-700"
                  >
                    {child.nickname}の日記
                  </label>
                  <p className="text-xs leading-relaxed text-slate-500">
                    {child.nickname}
                    の言葉で、今日の思い出を書いてみましょう。まだ自分で書けない子は、代わりに言葉を書いてあげてください。
                  </p>
                  <textarea
                    id={`child-diary-${child.id}`}
                    value={childDiaries[child.id] ?? ""}
                    onChange={(event) =>
                      setChildDiaries((current) => ({
                        ...current,
                        [child.id]: event.target.value,
                      }))
                    }
                    placeholder="例: おおきなぞうをみたよ。おはながながくてびっくりした！"
                    rows={4}
                    className="w-full rounded-xl bg-white/80 px-3 py-2 text-sm leading-relaxed ring-1 ring-violet-200 focus:outline-none focus:ring-2 focus:ring-violet-300"
                  />
                  <p className="text-[11px] text-slate-400">
                    親自身の感想や次回メモは、下の「日記・メモ」に分けて残せます。
                  </p>
                </div>
              </div>
            ))}
          </section>
        )}

          <section className="space-y-5 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-amber-100/70">
            <div>
              <p className="text-xs font-black tracking-[0.16em] text-amber-600">
                04 · 家族の振り返り
              </p>
            </div>
            <OptionButtons
              title="また行きたいか"
              options={familyRevisitOptions}
              value={familyRevisit}
              onChange={setFamilyRevisit}
              allowClear
            />

            <OptionButtons
              title="親の疲れ度"
              options={fatigueOptions}
              value={parentFatigue}
              onChange={setParentFatigue}
              allowClear
            />
          </section>

        <section className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-amber-100/70">
          <button
            type="button"
            onClick={() => setDetailsOpen((open) => !open)}
            className="flex w-full items-center justify-between px-4 py-4 text-left text-sm font-black text-slate-800 transition-colors hover:bg-amber-50/60"
          >
            <span>
              <span className="mr-2 text-xs tracking-[0.16em] text-amber-600">
                05
              </span>
              もっと詳しく記録する
            </span>
            <span aria-hidden="true">{detailsOpen ? "▲" : "▼"}</span>
          </button>

          <div className={`space-y-4 px-4 pb-4 ${detailsOpen ? "" : "hidden"}`}>
            <VisitDetailQuestions fields={details} onChange={(changes) => setDetails((current) => ({ ...current, ...changes }))} />

          </div>
        </section>

        <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
          <div>
            <p className="text-xs font-black tracking-[0.16em] text-slate-500">
              06 · 日記・メモ（任意）
            </p>
            <h2 className="mt-1 text-lg font-black text-slate-950">
              次の自分へ残しておくこと
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              親自身の感想や、次回に役立つことを書けます。
            </p>
          </div>
          <textarea
            aria-label="日記・メモ（任意）"
            value={parentMemo}
            onChange={(event) => setParentMemo(event.target.value)}
            placeholder="気づいたこと、次回メモなど"
            rows={4}
            className="w-full rounded-xl bg-slate-50 px-3 py-3 text-sm ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-brand"
          />
        </section>

        <button
          type="submit"
          disabled={!canSubmit}
          className="w-full rounded-xl bg-slate-950 py-3.5 text-sm font-black text-white transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-950 focus-visible:ring-offset-2 disabled:opacity-40 disabled:hover:bg-slate-950"
        >
          {loading
            ? PHOTO_UPLOAD_ENABLED && createdVisitId
              ? "写真を残しています..."
              : "思い出を残しています..."
            : PHOTO_UPLOAD_ENABLED && createdVisitId
              ? "写真の保存を再試行"
              : "思い出を残す"}
        </button>
      </form>
      </div>
    </main>
  );
}
