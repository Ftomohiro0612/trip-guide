export const MAX_PHOTOS_PER_DAY = 2;
export const DAILY_PHOTO_LIMIT_MESSAGE = "写真は1日2枚までです。この日の保存済み写真を確認してください。";
export const PHOTO_DATE_REQUIRED = "写真を保存するには、おでかけの日付を選んでください。";

const tokyo = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
});

export function tokyoVisitDate(date = new Date()): string {
  return tokyo.format(date);
}

export function isVisitDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function photoCaptureTime(exifDate: string, offset?: string | null) {
  const match = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}:\d{2}:\d{2})$/.exec(exifDate);
  if (!match) return null;
  const date = `${match[1]}-${match[2]}-${match[3]}`;
  if (!isVisitDate(date)) return null;
  // EXIF without OffsetTime records a wall-clock time. Treat it as Japan time.
  const zone = offset && /^(?:Z|[+-]\d{2}:\d{2})$/.test(offset) ? offset : "+09:00";
  const time = Date.parse(`${date}T${match[4]}${zone}`);
  return Number.isFinite(time) ? { date: tokyoVisitDate(new Date(time)), time } : null;
}

export function photoSlots(saved: number): number {
  return Math.max(0, MAX_PHOTOS_PER_DAY - saved);
}

export function checkPhotoDay(date: string | null, saved: number, adding: number): string | null {
  if (!adding) return null;
  if (!date) return PHOTO_DATE_REQUIRED;
  return adding > photoSlots(saved) ? DAILY_PHOTO_LIMIT_MESSAGE : null;
}

export function groupPhotosByDay<T extends { takenOn: string | null; captureTime: number | null }>(
  photos: readonly T[],
  fallbackDate: string,
): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  const ordered = [...photos].sort((a, b) =>
    (a.captureTime ?? Infinity) - (b.captureTime ?? Infinity));
  for (const photo of ordered) {
    const date = photo.takenOn ?? fallbackDate;
    const group = groups.get(date) ?? [];
    group.push(photo);
    groups.set(date, group);
  }
  return groups;
}

export function togglePhotoSelection(ids: string[], id: string, limit: number): string[] {
  if (ids.includes(id)) return ids.filter((item) => item !== id);
  if (!limit) return ids;
  // At capacity one tap swaps the last kept photo; the first stays selected.
  return [...ids.slice(0, limit - 1), id];
}
