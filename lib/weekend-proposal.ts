import { eventPeriodDays, getTokyoDateString, getWeekendDates, isEventOnDay } from "./event-dates";
import { CHILD_EVENT_APPEAL_TIERS, getStrongAppealTags } from "./event-discovery";
import { participationForChild, weekendChildAge } from "./weekend-participation";
import { isChildRecommendationEligible } from "./facility-child-use";
import { buildEventSnapshot, buildFacilitySnapshot } from "./soudan/snapshot";
import type { EventView } from "./events";
import type { RecommendationChild } from "./mypage-recommendations";
import type { Facility } from "../types/facility";

type Participation = { nickname: string; age: number | null; fits: boolean | null };

export type WeekendPick = {
  kind: "event" | "facility";
  reference: string;
  facts: ReturnType<typeof buildEventSnapshot>;
  dates: string[];
  participation: Participation[];
  reservation: string;
};

type RankedPick = WeekendPick & { venues: string[]; confirmed: boolean };

function checkSiblings(children: readonly RecommendationChild[], label: string | null, dates: readonly string[]) {
  return children.map((child) => {
    const results = dates.map((date) => participationForChild(label, child, date));
    const fits = results.includes(false) ? false : results.includes(null) ? null : true;
    return { nickname: child.nickname, age: weekendChildAge(child, dates[0]), fits };
  });
}

function venueKeys(prefecture: string, name: string | null, facilityId: number | null) {
  const keys = facilityId === null ? [] : [`facility:${facilityId}`];
  const normalized = name?.normalize("NFKC").toLowerCase().replace(/[\s\p{P}]/gu, "");
  if (normalized) keys.push(`${prefecture}:${normalized}`);
  return keys;
}

export function isWeekendApplicationClosed(label: string | null, today: string, eventDate: string) {
  const text = label?.normalize("NFKC") ?? "";
  if (/(?:申[込し][込み]?|申し込み|受付|募集|応募|予約|販売)(?:期間)?(?:は|を|が)?(?:すでに|既に)?(?:終了済み|終了(?:しました|しています|[。・、(（]|$)|締切済み|締め切りました)|(?:満席|満員|完売|定員に達しました)(?:[。・、(（]|$)/u.test(text)) {
    // Do not treat a sub-session or a conditional sell-out as a blanket closure.
    if (!/当日(?:券|受付|参加|販売)|通常(?:入館|入場|販売)|次第|予定枚数|定員(?:で|到達時)|(?:満席|満員|完売)(?:時|に|日)/u.test(text)) return true;
  }
  // An explicit, single deadline can be compared at date precision. Keep multiple
  // or per-session deadlines as official text, including same-day time limits.
  if (/各回|各日|ごと|当日受付|当日扱い|当日参加|当日券|空きがあれば/u.test(text)) return false;
  const dates = [...text.matchAll(/(?:(\d{4})[年/-])?(\d{1,2})[月/-](\d{1,2})日?(?:\([月火水木金土日祝]\))?(?:\s*\d{1,2}:\d{2})?\s*(?:締切|締め切り)/gu)];
  if (dates.length !== 1) return false;
  const [, year, month, day] = dates[0];
  const eventYear = Number(eventDate.slice(0, 4));
  const monthDay = `${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  const inferredYear = Number(month) > Number(eventDate.slice(5, 7)) ? eventYear - 1 : eventYear;
  const deadline = `${year ?? inferredYear}-${monthDay}`;
  const parsed = Date.parse(`${deadline}T00:00:00Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === deadline && deadline < today;
}

function reservationText(reservation: string) {
  switch (reservation) {
    case "not_required": return "予約不要";
    case "required": return "要予約";
    case "same_day": return "当日受付";
    case "first_come": return "先着順";
    case "recommended": return "予約推奨";
    case "optional": return "予約は任意";
    default: return "予約の要否は公式で確認";
  }
}

function interestScore(tags: readonly string[], children: readonly RecommendationChild[]) {
  return children.reduce((score, child) => score + child.interests.reduce(
    (total, interest) => total + (tags.includes(interest.id) ? interest.count : 0), 0), 0);
}

export function selectWeekendPicks({ children, areas, events, facilities, rankedFacilities = [], now = new Date() }: {
  children: readonly RecommendationChild[];
  areas: readonly string[];
  events: readonly EventView[];
  facilities: readonly Facility[];
  rankedFacilities?: readonly number[];
  now?: Date;
}): WeekendPick[] {
  if (!children.length || !areas.length) return [];
  const today = getTokyoDateString(now);
  const weekend = getWeekendDates(today);
  const areaSet = new Set(areas);
  const tierA: readonly string[] = CHILD_EVENT_APPEAL_TIERS.tierA;
  const eventPicks = events.flatMap((view) => {
    const { event } = view;
    if (!areaSet.has(event.prefecture)) return [];
    const dates = weekend.filter((date) => isEventOnDay(event, date));
    if (!dates.some((date) => date >= today) || isWeekendApplicationClosed(event.reservation_label, today, dates.at(-1)!)) return [];
    const facts = buildEventSnapshot(view);
    const participation = checkSiblings(children, facts.age, dates.filter((date) => date >= today));
    if (participation.some(({ fits }) => fits === false)) return [];
    const strong = getStrongAppealTags(event, Infinity);
    const pick: RankedPick = {
      kind: "event", reference: event.id, facts, dates, participation,
      reservation: reservationText(event.reservation),
      venues: venueKeys(event.prefecture, view.venueName, event.facility_id),
      confirmed: participation.every(({ fits }) => fits === true),
    };
    return [{ pick, period: eventPeriodDays(event), interests: interestScore(strong, children),
      appeal: strong.some((tag) => tierA.includes(tag)) ? 2 : Number(strong.length > 0),
      booking: event.reservation === "not_required" ? 2 : event.reservation === "unknown" ? 0 : 1 }];
  }).sort((a, b) => b.booking - a.booking || b.appeal - a.appeal || b.interests - a.interests ||
    a.period - b.period || a.pick.reference.localeCompare(b.pick.reference)).map(({ pick }) => pick);

  const picks: RankedPick[] = [];
  function take(options: readonly RankedPick[]) {
    for (const pick of options) {
      if (picks.length === 2) break;
      if (!picks.some(({ venues }) => venues.some((key) => pick.venues.includes(key)))) picks.push(pick);
    }
  }

  // Confirmed events first, then confirmed permanent options. Unclear event
  // conditions can fill a remaining slot, including the main slot if none is confirmed.
  take(eventPicks.filter(({ confirmed }) => confirmed));
  if (picks.length === 2) return picks;

  const rank = new Map(rankedFacilities.map((id, index) => [id, index]));
  const facilityPicks = facilities.flatMap((facility) => {
    if (!areaSet.has(facility.prefecture_id) ||
      facility.closure_status ||
      !isChildRecommendationEligible(facility) || !/^https?:\/\/\S+$/u.test(facility.url ?? "")) return [];
    const facts = buildFacilitySnapshot(facility);
    const participation = checkSiblings(children, facts.age, weekend.filter((date) => date >= today));
    if (participation.some(({ fits }) => fits === false)) return [];
    const pick: RankedPick = {
      kind: "facility", reference: facility.slug, facts, dates: [], participation,
      reservation: "予約の要否は公式で確認",
      venues: venueKeys(facility.prefecture_id, facility.name, facility.id),
      confirmed: participation.every(({ fits }) => fits === true),
    };
    return [{ pick, rank: rank.get(facility.id) ?? Infinity, id: facility.id }];
  }).sort((a, b) => a.rank - b.rank || a.id - b.id).map(({ pick }) => pick);

  take(facilityPicks.filter(({ confirmed }) => confirmed));
  take(eventPicks.filter(({ confirmed }) => !confirmed));
  take(facilityPicks.filter(({ confirmed }) => !confirmed));
  return picks;
}
