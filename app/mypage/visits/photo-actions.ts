"use server";

import { createClient } from "@/lib/supabase/server";
import {
  checkPhotoDay, DAILY_PHOTO_LIMIT_MESSAGE, isVisitDate, MAX_PHOTOS_PER_DAY,
  photoSlots,
} from "@/lib/visit-photo-days";
import type { VisitDetailColumns } from "@/lib/visit-record-fields";

type Supabase = Awaited<ReturnType<typeof createClient>>;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const lookupError = "この日の写真を確認できませんでした。もう一度お試しください。";

async function ownedVisit(supabase: Supabase, userId: string, visitId: string) {
  if (!uuid.test(visitId)) return null;
  const { data, error } = await supabase.from("visits").select("visited_on")
    .eq("user_id", userId).eq("id", visitId).maybeSingle();
  return error ? null : data;
}

async function dayPhotoCount(supabase: Supabase, userId: string, date: string, except?: string) {
  let query = supabase.from("visit_photos").select("id, visits!inner(visited_on)", { count: "exact", head: true })
    .eq("user_id", userId).eq("visits.visited_on", date);
  if (except) query = query.neq("visit_id", except);
  const { count, error } = await query;
  return error ? null : count;
}

export async function loadDayPhotoSlots(date: string, exceptVisitId?: string) {
  if (!isVisitDate(date)) return { error: "おでかけの日付を選んでください。" };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "ログインが必要です。" };
  const saved = await dayPhotoCount(supabase, user.id, date, exceptVisitId);
  return saved === null ? { error: lookupError } : { slots: photoSlots(saved) };
}

type UploadedPhoto = {
  id: string;
  extension: "webp" | "jpg";
  width: number;
  height: number;
  bytes: number;
  takenOn: string | null;
  sortOrder: number;
};

export async function registerVisitPhotos(visitId: string, photos: UploadedPhoto[]) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "ログインが必要です。" };
  const visit = await ownedVisit(supabase, user.id, visitId);
  if (!visit) return { error: "おでかけ記録を確認できませんでした。" };
  if (!Array.isArray(photos) || !photos.length || photos.length > MAX_PHOTOS_PER_DAY ||
    photos.some((photo) => !photo || !uuid.test(photo.id) ||
      (photo.extension !== "webp" && photo.extension !== "jpg") ||
      ![photo.width, photo.height, photo.bytes].every((n) => Number.isSafeInteger(n) && n > 0) ||
      !Number.isSafeInteger(photo.sortOrder) || photo.sortOrder < 0 ||
      (photo.takenOn !== null && !isVisitDate(photo.takenOn)))) {
    return { error: "写真の情報を確認できませんでした。" };
  }

  const saved = visit.visited_on ? await dayPhotoCount(supabase, user.id, visit.visited_on) : 0;
  if (saved === null) return { error: lookupError };
  const refusal = checkPhotoDay(visit.visited_on, saved, photos.length);
  if (refusal) return { error: refusal };

  // The per-visit DB trigger still serializes writes to one visit. Different
  // visits on the same day can race between this count and the insert.
  const { error } = await supabase.from("visit_photos").insert(photos.map((photo) => {
    const prefix = `${user.id}/${visitId}/${photo.id}`;
    return {
      id: photo.id, visit_id: visitId, user_id: user.id,
      storage_path: `${prefix}.${photo.extension}`,
      thumb_path: `${prefix}_thumb.${photo.extension}`,
      width: photo.width, height: photo.height, bytes: photo.bytes,
      taken_on: photo.takenOn, sort_order: photo.sortOrder,
    };
  }));
  if (error) return { error: error.message.includes("photo limit reached")
    ? DAILY_PHOTO_LIMIT_MESSAGE : "写真の登録に失敗しました。もう一度お試しください。" };
  return { ok: true } as const;
}

type VisitEditFields = VisitDetailColumns & {
  facility_name: string;
  facility_slug: string;
  visited_on: string | null;
  parent_memo: string | null;
  status?: "draft" | "published";
};

export async function updateVisitWithPhotoLimit(visitId: string, fields: VisitEditFields) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "ログインが必要です。" };
  const visit = await ownedVisit(supabase, user.id, visitId);
  if (!visit) return { error: "おでかけ記録を確認できませんでした。" };
  const date = fields.visited_on;
  if (date !== null && !isVisitDate(date)) return { error: "おでかけの日付を確認してください。" };

  if (date !== visit.visited_on) {
    const { count, error } = await supabase.from("visit_photos")
      .select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("visit_id", visitId);
    if (error || count === null) return { error: lookupError };
    if (count > 0) {
      const saved = date ? await dayPhotoCount(supabase, user.id, date, visitId) : 0;
      if (saved === null) return { error: lookupError };
      const refusal = checkPhotoDay(date, saved, count);
      if (refusal) return { error: refusal };
    }
  }

  const { error } = await supabase.from("visits").update({
    facility_name: fields.facility_name, facility_slug: fields.facility_slug, visited_on: date,
    family_revisit: fields.family_revisit, parent_fatigue: fields.parent_fatigue,
    expectation_vs_reality: fields.expectation_vs_reality, weather: fields.weather,
    crowding: fields.crowding, parking: fields.parking, stay_duration_min: fields.stay_duration_min,
    time_was_enough: fields.time_was_enough, food_rating: fields.food_rating, parent_memo: fields.parent_memo,
    ...(fields.status === "draft" || fields.status === "published" ? { status: fields.status } : {}),
    ...(date && date !== visit.visited_on ? {
      visited_year: Number(date.slice(0, 4)), visited_month: Number(date.slice(5, 7)), date_precision: "exact",
    } : {}),
    updated_at: new Date().toISOString(),
  }).eq("user_id", user.id).eq("id", visitId);
  return error ? { error: "記録の保存に失敗しました。入力内容を確認してください。" } : { ok: true } as const;
}
