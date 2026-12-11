"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { storeVisitCompletion, storeVisitEdit } from "@/lib/visit-flow-session";
import { hasQuickReactions, insertQuickChildren, type QuickReactions, type VisitChildAnswers } from "@/lib/quick-visit";
import { isMissingVisitCoordinateColumnError } from "@/lib/visit-place-coordinates";
import {
  DAILY_PHOTO_LIMIT_MESSAGE, groupPhotosByDay, isVisitDate, photoSlots, togglePhotoSelection, tokyoVisitDate,
} from "@/lib/visit-photo-days";
import type { ReactionTag, VisitDetailColumns } from "@/lib/visit-record-fields";
import {
  createPhotoPreview, readPhotoGps, readPhotoCaptureTime, uploadVisitPhotos, validatePhotoFile, type GpsCoordinates,
} from "../VisitPhotoUploader";
import { VisitChildSatisfaction, VisitReactionQuestion } from "../VisitChildQuestions";
import { VisitDetailQuestions } from "../VisitRecordFields";
import { loadPhotoFacilityCatalog } from "./facility-catalog";

type CandidateFacility = Awaited<ReturnType<typeof loadPhotoFacilityCatalog>>[number];
type FacilityChoice = Pick<CandidateFacility, "slug" | "name">;
type FacilityCandidate = Omit<CandidateFacility, "latitude" | "longitude"> & { distanceKm: number };
type DraftPhoto = {
  localId: string;
  file: File;
  previewUrl: string;
  takenOn: string | null;
  captureTime: number | null;
  gps: GpsCoordinates | null;
};
type VisitDraft = {
  id: string;
  save: boolean;
  visitedOn: string;
  detectedDate: boolean;
  facility: FacilityChoice | null;
  candidates: FacilityCandidate[];
  photos: DraftPhoto[];
  selectedPhotoIds: string[];
  separate: boolean;
  reactions: QuickReactions;
  childAnswers: Record<string, VisitChildAnswers>;
  details: Partial<VisitDetailColumns>;
  parentMemo: string;
};
type DayVisit = {
  id: string;
  status: string;
  facility_slug: string;
  facility_name: string;
  visited_on: string;
  visit_photos: { count: number }[];
};
type DayVisits = Record<string, DayVisit[]>;
type ChildOption = { id: string; nickname: string };
type MissingField = { target: string; message: string };

const MAX_BATCH_PHOTOS = 10;
const defaultAnswers: VisitChildAnswers = { behaviorIds: [], behaviorNote: "", interestNote: "" };

const NEARBY_THRESHOLD_KM = 10;
const CLEAR_NEAREST_DISTANCE_KM = 0.5;
const CLEAR_NEAREST_GAP_KM = 1;
const CLEAR_NEAREST_RATIO = 3;
const EARTH_RADIUS_KM = 6371;

function toRadians(degrees: number) {
  return (degrees * Math.PI) / 180;
}

function haversineDistanceKm(
  from: GpsCoordinates,
  to: Pick<CandidateFacility, "latitude" | "longitude">,
) {
  const deltaLat = toRadians(to.latitude - from.latitude);
  const deltaLng = toRadians(to.longitude - from.longitude);
  const lat1 = toRadians(from.latitude);
  const lat2 = toRadians(to.latitude);
  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

function formatDistance(distanceKm: number): string {
  if (distanceKm < 1) return `約${Math.round(distanceKm * 1000)}m`;
  return `約${distanceKm.toFixed(distanceKm < 10 ? 1 : 0)}km`;
}

function nearestCandidates(
  gps: GpsCoordinates,
  facilities: CandidateFacility[],
): FacilityCandidate[] {
  const nearby = facilities
    .map((facility) => ({
      slug: facility.slug,
      name: facility.name,
      category: facility.category,
      prefecture: facility.prefecture,
      distanceKm: haversineDistanceKm(gps, facility),
    }))
    .filter((facility) => facility.distanceKm <= NEARBY_THRESHOLD_KM)
    .sort((a, b) => a.distanceKm - b.distanceKm);

  const first = nearby[0];
  if (!first) return [];

  const second = nearby[1];
  if (
    first.distanceKm <= CLEAR_NEAREST_DISTANCE_KM &&
    (!second ||
      second.distanceKm - first.distanceKm >= CLEAR_NEAREST_GAP_KM ||
      second.distanceKm / Math.max(first.distanceKm, 0.01) >=
        CLEAR_NEAREST_RATIO)
  ) {
    return [first];
  }

  return nearby.slice(0, 3);
}

function makeManualFacilitySlug(name: string): string {
  const encoded = Array.from(name.trim())
    .map((char) => char.codePointAt(0)?.toString(36) ?? "")
    .filter(Boolean)
    .join("-");
  return `manual-${encoded.slice(0, 120) || Date.now().toString(36)}`;
}


function isManualFacilitySlug(slug: string) {
  return slug.startsWith("manual-");
}

function countPhotos(visit: DayVisit) {
  return visit.visit_photos[0]?.count ?? 0;
}

function slotsForDay(visits: DayVisit[]) {
  return photoSlots(visits.reduce((sum, visit) => sum + countPhotos(visit), 0));
}

function existingMatch(draft: VisitDraft, visits: DayVisit[]) {
  const facility = draft.facility;
  if (!facility || draft.separate) return undefined;
  return visits.find((visit) => facility.slug === visit.facility_slug ||
    (isManualFacilitySlug(facility.slug) && facility.name === visit.facility_name.trim()));
}

function createDrafts(photos: DraftPhoto[], facilities: CandidateFacility[], prefill?: FacilityChoice): VisitDraft[] {
  return Array.from(groupPhotosByDay(photos, tokyoVisitDate()), ([visitedOn, group]) => {
    const bySlug = new Map<string, FacilityCandidate>();
    for (const photo of group) {
      if (!photo.gps) continue;
      for (const candidate of nearestCandidates(photo.gps, facilities)) {
        const previous = bySlug.get(candidate.slug);
        if (!previous || candidate.distanceKm < previous.distanceKm) bySlug.set(candidate.slug, candidate);
      }
    }
    const candidates = [...bySlug.values()].sort((a, b) => a.distanceKm - b.distanceKm).slice(0, 3);
    return {
      id: crypto.randomUUID(), save: true, visitedOn, detectedDate: group.some((photo) => Boolean(photo.takenOn)),
      facility: candidates[0] ?? prefill ?? null, candidates, photos: group,
      selectedPhotoIds: group.slice(0, photoSlots(0)).map((photo) => photo.localId),
      separate: false, reactions: {}, childAnswers: {}, details: {}, parentMemo: "",
    };
  });
}

async function readDayVisits(dates: string[], userId: string): Promise<DayVisits> {
  const result: DayVisits = Object.fromEntries(dates.map((date) => [date, []]));
  if (dates.length === 0) return result;
  const { data, error } = await createClient().from("visits")
    .select("id, status, facility_slug, facility_name, visited_on, visit_photos(count)")
    .eq("user_id", userId).in("visited_on", dates).order("created_at", { ascending: false });
  if (error) throw new Error("この日の保存済み写真を確認できませんでした。");
  for (const visit of (data ?? []) as DayVisit[]) result[visit.visited_on]?.push(visit);
  return result;
}

async function saveManualPlaceCoordinatesForExistingVisit({
  supabase,
  visitId,
  facilitySlug,
  selectedPhotos,
}: {
  supabase: ReturnType<typeof createClient>;
  visitId: string;
  facilitySlug: string;
  selectedPhotos: DraftPhoto[];
}): Promise<void> {
  if (!isManualFacilitySlug(facilitySlug)) return;

  const coordinates = selectedPhotos.find((photo) => photo.gps)?.gps;
  if (!coordinates) return;

  const { error } = await supabase
    .from("visits")
    .update({
      place_latitude: coordinates.latitude,
      place_longitude: coordinates.longitude,
    })
    .eq("id", visitId);

  if (isMissingVisitCoordinateColumnError(error)) {
    console.warn(
      "visit place coordinate columns are not applied; keeping the existing visit unchanged",
    );
    return;
  }
  if (error) throw new Error("場所を保存できませんでした。");
}


function focusField(target: string) {
  const field = document.getElementById(target);
  field?.focus({ preventScroll: true });
  field?.scrollIntoView({ behavior: "smooth", block: "center" });
}

function missingFields({
  draft, index, children, slots, matches, duplicate,
}: {
  draft: VisitDraft; index: number; children: ChildOption[];
  slots: number | undefined; matches: boolean; duplicate: boolean;
}): MissingField[] {
  const label = `候補${index + 1}`;
  const missing: MissingField[] = [];
  const add = (field: string, message: string) => missing.push({ target: `${draft.id}-${field}`, message: `${label}：${message}` });
  if (!isVisitDate(draft.visitedOn)) add("date", "日付を選んでください");
  else if (slots === undefined) add("date", "この日の写真を確認しています");
  else if (duplicate) add("date", "同じ日付の候補は1件を選んでください");
  else if (slots === 0) add("photos", "この日は写真を追加できません");
  else if (!draft.selectedPhotoIds.length) add("photos", "残す写真を選んでください");

  if (!draft.facility) add("facility", "施設を選んでください");
  if (matches) return missing;
  const checked = children.filter((child) => child.id in draft.reactions);
  if (!checked.length) add("children", children.length ? "一緒に行った子どもを選んでください" : "先に子どもを登録してください");
  for (const child of checked) {
    if (!draft.reactions[child.id].length) add(`interest-${child.id}`, `${child.nickname}の反応タグを1つ選んでください`);
    if (!draft.childAnswers[child.id]?.satisfaction) add(`satisfaction-${child.id}`, `${child.nickname}の満足度を選んでください`);
  }
  return missing;
}

export default function FromPhotoVisitDraftsClient({ childrenOptions, tags, ready, prefill }: {
  childrenOptions: ChildOption[];
  tags: ReactionTag[];
  ready: boolean;
  prefill?: FacilityChoice;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const previews = useRef<string[]>([]);
  const catalog = useRef<CandidateFacility[] | null>(null);
  const done = useRef(new Map<string, { visitId: string; created: boolean; status: string }>());
  const lock = useRef(false);
  const [drafts, setDrafts] = useState<VisitDraft[]>([]);
  const [days, setDays] = useState<DayVisits>({});
  const [preparing, setPreparing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [retryDays, setRetryDays] = useState(0);
  const [daysFailed, setDaysFailed] = useState(false);
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const datesKey = Array.from(new Set(drafts.map((draft) => draft.visitedOn).filter(isVisitDate))).sort().join(",");
  const dateCounts = new Map<string, number>();
  for (const draft of drafts) {
    if (draft.save) dateCounts.set(draft.visitedOn, (dateCounts.get(draft.visitedOn) ?? 0) + 1);
  }

  useEffect(() => () => {
    previews.current.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  useEffect(() => {
    if (!datesKey || saving) return;
    const dates = datesKey.split(",");
    let active = true;
    async function refresh() {
      try {
        const { data: { user } } = await createClient().auth.getUser();
        if (!user) throw new Error("ログインが必要です。");
        const visits = await readDayVisits(dates, user.id);
        if (!active) return;
        setDays(visits);
        setDaysFailed(false);
        setDrafts((current) => current.map((draft) => {
          if (done.current.has(draft.id) || !visits[draft.visitedOn]) return draft;
          const slots = slotsForDay(visits[draft.visitedOn]);
          return { ...draft, selectedPhotoIds: draft.selectedPhotoIds.slice(0, slots) };
        }));
      } catch {
        if (active) setDaysFailed(true);
      }
    }
    void refresh();
    return () => { active = false; };
  }, [datesKey, retryDays, saving]);

  const interestTags = useMemo(() => tags.filter((tag) => tag.tag_type === "interest"), [tags]);
  const behaviorTags = useMemo(() => tags.filter((tag) => tag.tag_type === "behavior"), [tags]);
  const selected = drafts.filter((draft) => draft.save);
  const missing = drafts.flatMap((draft, index) => {
    if (!draft.save || savedIds.includes(draft.id)) return [];
    const visits = days[draft.visitedOn];
    return missingFields({
      draft, index, children: childrenOptions, slots: visits && slotsForDay(visits),
      matches: Boolean(visits && existingMatch(draft, visits)), duplicate: (dateCounts.get(draft.visitedOn) ?? 0) > 1,
    });
  });

  function updateDraft(id: string, patch: Partial<VisitDraft>) {
    setDrafts((current) => current.map((draft) => draft.id === id ? { ...draft, ...patch } : draft));
  }

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length || lock.current) return;
    lock.current = true;
    setPreparing(true);
    setError(null);
    setNotice(files.length > MAX_BATCH_PHOTOS
      ? `一度に選べるのは${MAX_BATCH_PHOTOS}枚までです。先頭の${MAX_BATCH_PHOTOS}枚を読み取ります。` : null);
    const photos: DraftPhoto[] = [];
    let fileError: string | null = null;
    try {
      for (const file of files.slice(0, MAX_BATCH_PHOTOS)) {
        const validation = validatePhotoFile(file);
        if (validation) {
          fileError ??= validation;
          continue;
        }
        try {
          const captured = await readPhotoCaptureTime(file);
          const gps = await readPhotoGps(file);
          photos.push({
            localId: crypto.randomUUID(), file, previewUrl: await createPhotoPreview(file),
            takenOn: captured?.date ?? null, captureTime: captured?.time ?? null, gps,
          });
        } catch {
          fileError ??= "読み込めなかった写真があります。";
        }
      }
      if (!photos.length) throw new Error(fileError ?? "読み取れる写真がありませんでした。");

      if (!catalog.current && photos.some((photo) => photo.gps)) {
        try {
          catalog.current = await loadPhotoFacilityCatalog();
        } catch {
          setNotice("施設候補を読み込めませんでした。施設名を入力してください。");
        }
      }
      const nextDrafts = createDrafts(photos, catalog.current ?? [], prefill);
      const { data: { user } } = await createClient().auth.getUser();
      if (!user) throw new Error("ログインが必要です。");
      const visits = await readDayVisits(nextDrafts.map((draft) => draft.visitedOn), user.id);
      setDays(visits);
      setDaysFailed(false);
      setDrafts(nextDrafts.map((draft) => {
        const slots = slotsForDay(visits[draft.visitedOn]);
        return { ...draft, save: slots > 0, selectedPhotoIds: draft.selectedPhotoIds.slice(0, slots) };
      }));
      previews.current.forEach((url) => URL.revokeObjectURL(url));
      previews.current = photos.map((photo) => photo.previewUrl);
      if (fileError) setError(fileError);
    } catch (caughtError) {
      photos.forEach((photo) => URL.revokeObjectURL(photo.previewUrl));
      setError(caughtError instanceof Error ? caughtError.message : "写真を読み込めませんでした。");
    } finally {
      lock.current = false;
      setPreparing(false);
    }
  }

  async function persistDraft(draft: VisitDraft, userId: string) {
    const saved = done.current.get(draft.id);
    if (saved) return saved;
    const supabase = createClient();
    if (!draft.facility) throw new Error("施設を選んでください。");
    const visits = (await readDayVisits([draft.visitedOn], userId))[draft.visitedOn];
    const match = existingMatch(draft, visits);
    const photos = draft.photos.filter((photo) => draft.selectedPhotoIds.includes(photo.localId));
    if (!photos.length || photos.length > slotsForDay(visits)) throw new Error(DAILY_PHOTO_LIMIT_MESSAGE);

    if (match) {
      await uploadVisitPhotos({ photos, visitId: match.id, userId, startOrder: countPhotos(match) });
      try {
        await saveManualPlaceCoordinatesForExistingVisit({
          supabase, visitId: match.id, facilitySlug: match.facility_slug, selectedPhotos: photos,
        });
      } catch {
        setNotice("写真は保存されました。地図用の位置を更新できませんでした。");
      }
      return { visitId: match.id, created: false, status: match.status };
    }

    if (!hasQuickReactions(draft.reactions)) throw new Error("子どもの反応タグを選んでください。");
    const { slug, name } = draft.facility;
    const payload = {
      user_id: userId, facility_slug: slug, facility_name: name, status: "published",
      visited_on: draft.visitedOn, visited_year: Number(draft.visitedOn.slice(0, 4)), visited_month: Number(draft.visitedOn.slice(5, 7)),
      date_precision: "exact", is_past_entry: draft.visitedOn < tokyoVisitDate(),
      family_revisit: null, parent_fatigue: null, ...draft.details, parent_memo: draft.parentMemo.trim() || null,
    };
    const position = isManualFacilitySlug(slug) ? photos.find((photo) => photo.gps)?.gps : null;
    const withCoordinates = position
      ? { ...payload, place_latitude: position.latitude, place_longitude: position.longitude }
      : payload;
    let result = await supabase.from("visits").insert(withCoordinates).select("id").single();
    if (position && isMissingVisitCoordinateColumnError(result.error)) {
      result = await supabase.from("visits").insert(payload).select("id").single();
    }
    if (result.error || !result.data) throw new Error("記録を保存できませんでした。");
    const visitId = result.data.id;
    try {
      await insertQuickChildren(visitId, draft.visitedOn, draft.reactions, draft.childAnswers);
      await uploadVisitPhotos({ photos, visitId, userId, startOrder: 0 });
    } catch (error) {
      const cleanup = await supabase.from("visits").delete().eq("id", visitId).eq("user_id", userId);
      if (cleanup.error) {
        const result = { visitId, created: true, status: "published" };
        done.current.set(draft.id, result);
        setSavedIds([...done.current.keys()]);
        throw new Error("写真の保存を完了できませんでした。この候補はおでかけ履歴から確認してください。");
      }
      throw error;
    }
    return { visitId, created: true, status: "published" };
  }

  async function saveDrafts() {
    if (lock.current || !selected.length || daysFailed) return;
    if (missing.length) {
      focusField(missing[0].target);
      return;
    }
    lock.current = true;
    setSaving(true);
    setError(null);
    try {
      const { data: { user } } = await createClient().auth.getUser();
      if (!user) throw new Error("ログインが必要です。");
      for (const draft of selected) {
        done.current.set(draft.id, await persistDraft(draft, user.id));
        setSavedIds([...done.current.keys()]);
      }
      const results = [...done.current.values()];
      const created = results.filter((result) => result.created).map((result) => result.visitId);
      const matchedPublished = results.filter((result) => !result.created && result.status === "published").map((result) => result.visitId);
      const draftVisit = results.find((result) => result.status === "draft");
      if (created.length || matchedPublished.length) {
        const visitIds = [...created, ...matchedPublished];
        storeVisitCompletion({
          visitId: visitIds[0], batchIds: [...visitIds, ...(draftVisit ? [draftVisit.visitId] : [])],
          entryMethod: "photo_publish", createdCount: created.length,
        });
        router.push("/mypage/visits/complete");
      } else if (draftVisit) {
        storeVisitEdit({ visitId: draftVisit.visitId });
        router.push("/mypage/visits/edit");
      }
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "一括作成に失敗しました。");
      setSaving(false);
    } finally {
      lock.current = false;
    }
  }

  return <section className="space-y-4" aria-label="写真から記録する">
    <div className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-amber-100">
      <h2 className="text-lg font-black text-slate-950">写真から記録する</h2>
      <p className="text-sm font-bold text-slate-800">写真は1日2枚まで</p>
      <p className="text-xs leading-relaxed text-slate-600">撮影日で写真をまとめ、場所の候補を出すために端末で位置情報を読み取り、写真からはアップロード前に取り除きます。</p>
      <button type="button" disabled={!ready || preparing || saving || savedIds.length > 0}
        onClick={() => inputRef.current?.click()}
        className="w-full rounded-xl bg-brand px-4 py-3 text-sm font-bold text-white hover:bg-brand-dark disabled:opacity-50">
        {preparing ? "写真を読み取り中..." : drafts.length ? "写真を選び直す" : "写真を選ぶ"}
      </button>
      <input ref={inputRef} type="file" accept="image/*" multiple className="hidden" onChange={handleFileChange} />
      <p className="text-xs text-slate-500">一度に{MAX_BATCH_PHOTOS}枚まで選べます。</p>
      {notice && <p className="text-xs text-amber-800">{notice}</p>}
    </div>
    {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
    {drafts.map((draft, index) => {
      const visits = days[draft.visitedOn];
      const slots = visits && slotsForDay(visits);
      const match = visits && existingMatch(draft, visits);
      const complete = savedIds.includes(draft.id);
      return <article key={draft.id} className="space-y-4 rounded-2xl bg-white p-4 ring-1 ring-slate-200" aria-label={`候補${index + 1}`}>
        <fieldset disabled={preparing || saving || complete} className="min-w-0 space-y-4">
          <legend className="sr-only">候補{index + 1}</legend>
          <label className="flex items-center gap-2 text-sm font-bold">
            <input type="checkbox" className="accent-brand" checked={draft.save}
              disabled={slots === 0 && !draft.save}
              onChange={() => updateDraft(draft.id, { save: !draft.save })} />
            候補{index + 1}を保存 {complete && "（保存済み）"}
          </label>
          <label className="block text-sm font-bold">
            訪問日
            <input id={`${draft.id}-date`} type="date" value={draft.visitedOn}
              onChange={(event) => updateDraft(draft.id, {
                visitedOn: event.target.value, save: days[event.target.value] ? slotsForDay(days[event.target.value]) > 0 : true,
                selectedPhotoIds: draft.photos.slice(0, days[event.target.value]
                  ? slotsForDay(days[event.target.value]) : photoSlots(0)).map((photo) => photo.localId),
              })}
              className="mt-1 block max-w-full rounded-lg border border-slate-200 px-3 py-2" />
          </label>
          {!draft.detectedDate && <p className="text-xs text-slate-600">撮影日を読み取れませんでした。訪問日を確認してください。</p>}
          <FacilityPicker id={draft.id} facility={draft.facility} candidates={draft.candidates}
            onSelect={(facility) => updateDraft(draft.id, { facility, separate: false })} />
          {draft.separate && <button type="button" className="text-xs font-bold text-brand underline"
            onClick={() => updateDraft(draft.id, { separate: false })}>保存済みの記録に戻す</button>}
          <section id={`${draft.id}-photos`} tabIndex={-1} className="space-y-2">
            <h3 className="text-sm font-bold">残す写真 {draft.selectedPhotoIds.length}枚</h3>
            {slots === 0
              ? <p className="text-xs font-bold text-amber-800">この日は写真を追加できません。写真は1日2枚までです。</p>
              : slots === 1
                ? <p className="text-xs text-slate-600">この日はあと1枚</p>
                : null}
            {Boolean(slots && draft.photos.length > slots) &&
              <p className="text-xs text-slate-600">別の写真をタップすると入れ替わります。</p>}
            <div className="flex flex-wrap gap-2">
              {draft.photos.map((photo, photoIndex) => {
                const kept = draft.selectedPhotoIds.includes(photo.localId);
                return <button type="button" key={photo.localId} aria-label={`写真${photoIndex + 1}を残す`}
                  aria-pressed={kept} disabled={!slots} onClick={() => updateDraft(draft.id, {
                    selectedPhotoIds: togglePhotoSelection(draft.selectedPhotoIds, photo.localId, slots ?? 0),
                  })}
                  className={`w-[4.75rem] overflow-hidden rounded-lg border-2 text-[10px] disabled:opacity-70 ${kept ? "border-brand bg-emerald-50" : "border-slate-200 bg-white"}`}>
                  <div className="relative aspect-square bg-slate-100">
                    <Image src={photo.previewUrl} alt="" fill sizes="76px" className="object-contain" unoptimized />
                  </div>
                  <span className="block px-1 py-1">{kept ? "残す" : "保存しない"}</span>
                </button>;
              })}
            </div>
          </section>
          {match ? (
            <div className="space-y-2 rounded-lg bg-sky-50 p-3 text-xs text-slate-700">
              <p>同じ日・場所の<Link className="font-bold text-brand underline" href={`/mypage/visits/${match.id}`}>保存済みの記録</Link>に写真を追加します。</p>
              {Boolean(slots) && <button type="button" className="font-bold text-brand underline"
                onClick={() => updateDraft(draft.id, { separate: true })}>新しい記録にする</button>}
              {slots === 0 && <p>写真を入れ替えるときは、保存済みの記録を開いて編集してください。</p>}
            </div>
          ) : Boolean(slots) && <>
            <fieldset id={`${draft.id}-children`} tabIndex={-1} className="min-w-0 space-y-3">
              <legend className="text-sm font-bold">参加した子ども・反応タグ</legend>
              {!childrenOptions.length && <Link href="/mypage/children/new" className="text-sm font-bold text-brand underline">子どもを登録する</Link>}
              {childrenOptions.map((child) => {
                const checked = child.id in draft.reactions;
                const answers = draft.childAnswers[child.id] ?? defaultAnswers;
                const changeAnswers = (patch: Partial<VisitChildAnswers>) =>
                  updateDraft(draft.id, { childAnswers: { ...draft.childAnswers, [child.id]: { ...answers, ...patch } } });
                return <div key={child.id} className="min-w-0 space-y-3 rounded-xl border border-slate-200 p-3">
                  <label className="flex items-center gap-2 text-sm font-bold">
                    <input type="checkbox" className="accent-brand" checked={checked} onChange={() => {
                      const reactions = { ...draft.reactions };
                      if (checked) delete reactions[child.id]; else reactions[child.id] = [];
                      updateDraft(draft.id, { reactions });
                    }} />{child.nickname}
                  </label>
                  {checked && <>
                    <div id={`${draft.id}-interest-${child.id}`} tabIndex={-1}>
                      <VisitReactionQuestion nickname={child.nickname} kind="interest" tags={interestTags}
                        selectedIds={draft.reactions[child.id]} otherNote={answers.interestNote} limit={2}
                        onNote={(interestNote) => changeAnswers({ interestNote })}
                        onToggle={(id) => {
                          const ids = draft.reactions[child.id];
                          updateDraft(draft.id, { reactions: { ...draft.reactions, [child.id]: togglePhotoSelection(ids, id, 2) } });
                        }} />
                    </div>
                    <div id={`${draft.id}-satisfaction-${child.id}`} tabIndex={-1}>
                      <VisitChildSatisfaction value={answers.satisfaction ?? ""} onChange={(satisfaction) => changeAnswers({ satisfaction })} />
                    </div>
                    <details>
                      <summary className="cursor-pointer text-sm font-bold text-slate-700">{child.nickname}の様子（任意）</summary>
                      <div className="mt-2">
                        <VisitReactionQuestion nickname={child.nickname} kind="behavior" tags={behaviorTags}
                          selectedIds={answers.behaviorIds} otherNote={answers.behaviorNote}
                          onNote={(behaviorNote) => changeAnswers({ behaviorNote })}
                          onToggle={(id) => changeAnswers({
                            behaviorIds: answers.behaviorIds.includes(id)
                              ? answers.behaviorIds.filter((item) => item !== id) : [...answers.behaviorIds, id],
                          })} />
                      </div>
                    </details>
                  </>}
                </div>;
              })}
            </fieldset>
            <details className="rounded-lg bg-slate-50 p-3">
              <summary className="cursor-pointer text-sm font-bold">くわしく記録</summary>
              <div className="mt-3">
                <VisitDetailQuestions fields={draft.details} includeFamily
                  onChange={(fields) => updateDraft(draft.id, { details: { ...draft.details, ...fields } })} />
              </div>
            </details>
            <label className="block text-sm font-bold">
              日記・メモ（任意）
              <textarea value={draft.parentMemo} onChange={(event) => updateDraft(draft.id, { parentMemo: event.target.value })}
                rows={2} className="mt-1 block w-full rounded-lg border border-slate-200 p-2 text-sm font-normal" />
            </label>
          </>}
        </fieldset>
      </article>;
    })}
    {drafts.length > 0 && <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
      {error && <p className="text-xs text-red-700">{error}</p>}
      {daysFailed && <button type="button" className="text-sm font-bold text-brand underline"
        onClick={() => setRetryDays((value) => value + 1)}>保存済み写真をもう一度確認する</button>}
      {missing.length > 0 && <ul className="space-y-1" aria-label="保存前に確認する項目">
        {missing.map(({ target, message }) => <li key={target}>
          <button type="button" className="text-left text-xs font-bold text-brand underline"
            onClick={() => focusField(target)}>{message}</button>
        </li>)}
      </ul>}
      {!selected.length && <p className="text-xs text-slate-600">保存できる候補がありません。写真と訪問日を確認してください。</p>}
      <button type="button" onClick={saveDrafts} disabled={preparing || saving || daysFailed || !selected.length}
        className="w-full rounded-xl bg-brand px-3 py-3 text-sm font-bold text-white hover:bg-brand-dark disabled:opacity-50">
        {saving ? "保存中..." : `チェックした${selected.length}件を一括作成`}
      </button>
    </div>}
  </section>;
}

function FacilityPicker({ id, candidates, facility, onSelect }: {
  id: string;
  candidates: FacilityCandidate[];
  facility: FacilityChoice | null;
  onSelect: (facility: FacilityChoice) => void;
}) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<{ query: string; results: FacilityChoice[]; error?: boolean } | null>(null);
  const term = query.trim();
  useEffect(() => {
    if (term.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/facilities/search?q=${encodeURIComponent(term)}`, { signal: controller.signal });
        if (!response.ok) throw new Error();
        const data = (await response.json()) as { results?: FacilityChoice[] };
        if (!controller.signal.aborted) setSearch({ query: term, results: data.results ?? [] });
      } catch {
        if (!controller.signal.aborted) setSearch({ query: term, results: [], error: true });
      }
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [term]);

  const results = term.length >= 2 && search?.query === term ? search.results : [];
  const selectedInCandidates = candidates.some((item) => item.slug === facility?.slug);
  function select(choice: FacilityChoice) {
    onSelect(choice);
    setQuery("");
  }
  return <section className="space-y-2">
    <label htmlFor={`${id}-facility`} className="text-sm font-bold">おでかけ先</label>
    {facility && !selectedInCandidates && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-900">{facility.name}</p>}
    {candidates.map((candidate) => <button type="button" key={candidate.slug} onClick={() => select(candidate)}
      aria-pressed={candidate.slug === facility?.slug}
      className={`block w-full rounded-lg border px-3 py-2 text-left text-sm ${candidate.slug === facility?.slug ? "border-brand bg-emerald-50 font-bold text-emerald-900" : "border-slate-200"}`}>
      {candidate.name}<span className="block text-xs text-slate-600">{candidate.prefecture} / {formatDistance(candidate.distanceKm)}</span>
    </button>)}
    <input id={`${id}-facility`} placeholder="施設名で検索" value={query} onChange={(event) => setQuery(event.target.value)}
      className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
    {term.length >= 2 && search?.query !== term && <p className="text-xs text-slate-500">検索中...</p>}
    {search?.query === term && search.error && <p className="text-xs text-red-700">施設を検索できませんでした。</p>}
    {results.map((choice) => <button type="button" key={choice.slug} onClick={() => select(choice)}
      className="block w-full rounded-lg border border-slate-200 px-3 py-2 text-left text-sm">{choice.name}</button>)}
    {term.length >= 2 && search?.query === term && !search.error && !results.some((choice) => choice.name === term) &&
      <div className="space-y-1 rounded-lg bg-emerald-50 p-2">
        <button type="button" onClick={() => select({ slug: makeManualFacilitySlug(term), name: term })}
          className="text-left text-sm font-bold text-brand">「{term}」をこの名前で記録する</button>
        <p className="text-xs text-slate-600">自分だけの場所には地図表示用の座標を保存します。</p>
      </div>}
  </section>;
}
