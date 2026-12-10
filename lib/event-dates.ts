export interface EventDateFields {
  end_date: string | null;
  facility_id: number | null;
  occurrence_dates?: readonly string[];
  official_url: string;
  source_checked_at: string;
  start_date: string | null;
  status: string;
  venue_name?: string;
}

export interface DateAwareEventView<TEvent extends EventDateFields = EventDateFields> {
  event: TEvent;
  isThisMonth: boolean;
  isThisWeekend: boolean;
}

const DAY_MS = 86_400_000;
const VISIBLE_EVENT_STATUSES = new Set(["scheduled", "ongoing"]);
const WEEKDAYS_JA = "日月火水木金土";

function formatEventDay(date: string): string {
  const day = new Date(date);
  return String(day.getUTCMonth() + 1) + "/" + day.getUTCDate() +
    "(" + WEEKDAYS_JA[day.getUTCDay()] + ")";
}

export function formatUpcomingEventDates(
  event: Pick<EventDateFields, "start_date" | "end_date" | "occurrence_dates">,
  today: string | Date = new Date(),
): string | null {
  const todayString = normalizeDateInput(today);
  if (event.occurrence_dates?.length) {
    const dates = upcomingOccurrenceDates(event.occurrence_dates, todayString);
    if (!dates.length) return null;
    const shown = dates.slice(0, 3).map(formatEventDay).join("・");
    return dates.length > 3 ? shown + " ほか " + (dates.length - 3) + "日" : shown;
  }
  if (!getNextEventDate(event, todayString) || !isDateOnly(event.start_date)) return null;
  const start = formatEventDay(event.start_date);
  return isDateOnly(event.end_date) && event.end_date !== event.start_date
    ? start + "〜" + formatEventDay(event.end_date)
    : start;
}

export function formatEventCardTime(
  event: Pick<EventDateFields, "start_date" | "end_date" | "occurrence_dates"> & { time_label: string | null },
): string | null {
  const time = event.time_label?.trim();
  if (!time || (event.end_date && event.end_date !== event.start_date) ||
    (event.occurrence_dates && event.occurrence_dates.length > 1)) return time ?? null;

  const datePrefix = /^(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日\s*(?:[（(][日月火水木金土祝]+[）)]\s*)?(?=[0-9０-９]{1,2}\s*[:：])/u.exec(time);
  if (!datePrefix) return time;
  const publishedDate = [datePrefix[1], datePrefix[2].padStart(2, "0"), datePrefix[3].padStart(2, "0")].join("-");
  const onlyOccurrence = event.occurrence_dates?.[0] ?? event.start_date;
  return publishedDate === onlyOccurrence ? time.slice(datePrefix[0].length) : time;
}

export function getTokyoDateString(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const pick = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}

export function getEventLastDate(event: EventDateFields): string | null {
  if (isDateOnly(event.end_date)) return event.end_date;

  const occurrenceDates = (event.occurrence_dates ?? [])
    .filter(isDateOnly)
    .sort((a, b) => a.localeCompare(b));
  if (occurrenceDates.length > 0) {
    return occurrenceDates[occurrenceDates.length - 1];
  }

  return isDateOnly(event.start_date) ? event.start_date : null;
}

export function isEventCurrentOnDate(
  event: EventDateFields,
  today: string | Date,
): boolean {
  const lastDate = getEventLastDate(event);
  return lastDate !== null && lastDate >= normalizeDateInput(today);
}

export function isEventDiscoverableOnDate(
  event: EventDateFields,
  today: string | Date,
  maxAgeDays: number | null,
  facilityIds?: ReadonlySet<number>,
): boolean {
  const todayString = normalizeDateInput(today);
  // Client views have already passed the server's facility ID lookup.
  const hasValidVenue =
    event.facility_id === null
      ? Boolean(event.venue_name?.trim())
      : facilityIds?.has(event.facility_id) ?? true;

  if (
    !VISIBLE_EVENT_STATUSES.has(event.status) ||
    !hasValidVenue ||
    !isEventCurrentOnDate(event, todayString) ||
    !/^https?:\/\/\S+$/u.test(event.official_url.trim())
  ) {
    return false;
  }

  const checkedAgeDays = daysBetween(event.source_checked_at, todayString);
  return (
    checkedAgeDays !== null &&
    checkedAgeDays >= 0 &&
    (maxAgeDays === null || checkedAgeDays <= maxAgeDays)
  );
}

export function refreshEventViewsForDate<
  TEvent extends EventDateFields,
  TView extends DateAwareEventView<TEvent>,
>(
  views: readonly TView[],
  today: string,
  maxAgeDays: number | null,
): TView[] {
  return views
    .filter((view) =>
      isEventDiscoverableOnDate(view.event, today, maxAgeDays),
    )
    .map((view) => ({
      ...view,
      isThisWeekend: isThisWeekend(view.event, today),
      isThisMonth: isThisMonth(view.event, today),
    }));
}

export function getNextEventDate(
  event: Pick<EventDateFields, "end_date" | "occurrence_dates" | "start_date">,
  today: string | Date = getTokyoDateString(),
): string | null {
  const todayString = normalizeDateInput(today);
  if (event.occurrence_dates && event.occurrence_dates.length > 0) {
    return upcomingOccurrenceDates(event.occurrence_dates, todayString)[0] ?? null;
  }
  if (!isDateOnly(event.start_date)) return null;
  const endDate = isDateOnly(event.end_date) ? event.end_date : event.start_date;
  if (endDate < todayString) return null;
  return event.start_date <= todayString ? todayString : event.start_date;
}

function upcomingOccurrenceDates(dates: readonly string[], today: string): string[] {
  return [...new Set(dates.filter((date) => isDateOnly(date) && date >= today))].sort();
}

type ListEvent = Pick<EventDateFields, "start_date" | "end_date" | "occurrence_dates"> & {
  id: string;
  display_priority: number;
};

export function eventPeriodDays(event: Pick<ListEvent, "start_date" | "end_date">): number {
  if (!event.end_date) return 1;
  if (!event.start_date) return Infinity;
  return (daysBetween(event.start_date, event.end_date) ?? Infinity) + 1;
}

export function compareEventListOrder(a: ListEvent, b: ListEvent, today: string): number {
  const periodOrder = eventPeriodDays(a) - eventPeriodDays(b);
  if (periodOrder) return periodOrder;
  const nextA = getNextEventDate(a, today) ?? "9999-99-99";
  const nextB = getNextEventDate(b, today) ?? "9999-99-99";
  return nextA.localeCompare(nextB) || b.display_priority - a.display_priority ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export function isThisWeekend(
  event: Pick<EventDateFields, "end_date" | "occurrence_dates" | "start_date">,
  today: string | Date = getTokyoDateString(),
): boolean {
  const weekend = weekendStartMs(today);
  return weekend !== null && eventDateRangeIntersects(event, weekend, weekend + DAY_MS);
}

function weekendStartMs(today: string | Date): number | null {
  const todayMs = parseDateOnly(normalizeDateInput(today));
  if (todayMs === null) return null;
  const day = new Date(todayMs).getUTCDay();
  return todayMs + (day === 0 ? -1 : 6 - day) * DAY_MS;
}

export function getWeekendDates(today: string | Date = new Date()): string[] {
  const saturday = weekendStartMs(today);
  if (saturday === null) return [];
  return [saturday, saturday + DAY_MS].map((day) => new Date(day).toISOString().slice(0, 10));
}

export function isEventOnDay(
  event: Pick<EventDateFields, "end_date" | "occurrence_dates" | "start_date">,
  date: string,
): boolean {
  const day = parseDateOnly(date);
  return day !== null && eventDateRangeIntersects(event, day, day);
}

export function isThisMonth(
  event: Pick<EventDateFields, "end_date" | "occurrence_dates" | "start_date">,
  today: string | Date = getTokyoDateString(),
): boolean {
  const todayMs = parseDateOnly(normalizeDateInput(today));
  if (todayMs === null) return false;
  const todayDate = new Date(todayMs);
  const monthStart = Date.UTC(
    todayDate.getUTCFullYear(),
    todayDate.getUTCMonth(),
    1,
  );
  const monthEnd = Date.UTC(
    todayDate.getUTCFullYear(),
    todayDate.getUTCMonth() + 1,
    0,
  );
  return eventDateRangeIntersects(event, monthStart, monthEnd);
}

function normalizeDateInput(date: string | Date): string {
  return typeof date === "string" ? date : getTokyoDateString(date);
}

function daysBetween(fromDate: string, toDate: string): number | null {
  const from = parseDateOnly(fromDate);
  const to = parseDateOnly(toDate);
  if (from === null || to === null) return null;
  return Math.floor((to - from) / DAY_MS);
}

function isDateOnly(value: string | null | undefined): value is string {
  return typeof value === "string" && parseDateOnly(value) !== null;
}

function parseDateOnly(value: string | null): number | null {
  if (value === null || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = Date.UTC(year, month - 1, day);
  const canonical = new Date(parsed).toISOString().slice(0, 10);
  return canonical === value ? parsed : null;
}

function eventDateRangeIntersects(
  event: Pick<EventDateFields, "end_date" | "occurrence_dates" | "start_date">,
  rangeStart: number,
  rangeEnd: number,
): boolean {
  if (event.occurrence_dates && event.occurrence_dates.length > 0) {
    return event.occurrence_dates.some((date) => {
      const occurrence = parseDateOnly(date);
      return (
        occurrence !== null && occurrence >= rangeStart && occurrence <= rangeEnd
      );
    });
  }
  const start = parseDateOnly(event.start_date);
  if (start === null) return false;
  const end = parseDateOnly(event.end_date) ?? start;
  return start <= rangeEnd && end >= rangeStart;
}
