import { eventPeriodDays, getTokyoDateString, getWeekendDates, isEventOnDay } from "./event-dates";
import { CHILD_EVENT_APPEAL_TIERS } from "./event-discovery";
import { weekendEventFit, weekendYoungestAgeReason } from "./weekend-event-fit";
import { eventParticipationForChild, participationForChild, weekendChildAge } from "./weekend-participation";
import { isChildRecommendationEligible } from "./facility-child-use";
import { RECOMMENDED_FOR_TAG_META } from "./recommended-tags";
import { buildEventSnapshot, buildFacilitySnapshot } from "./soudan/snapshot";
import { DEFAULT_WEEKEND_CONDITIONS, WEEKEND_RADII_KM, type WeekendConditions } from "./weekend-conditions";
import { distanceKm, type WeekendLocation, type WeekendPlaceIndex } from "./weekend-places";
import type { EventView } from "./events";
import type { RecommendationChild } from "./mypage-recommendations";
import type { Facility } from "../types/facility";

type Participation = { nickname: string; age: number | null; fits: boolean | null };
type WeekendChild = Omit<RecommendationChild, "interests"> & {
  interests: readonly { id: string; count: number; label?: string }[];
};

export { DEFAULT_WEEKEND_CONDITIONS, WEEKEND_RADII_KM } from "./weekend-conditions";
export type { WeekendConditions, WeekendRadiusKm } from "./weekend-conditions";

/**
 * Everything the selection used about one candidate. Eligibility, ranking, the
 * backup's role and the reasons on screen are all computed from this object and
 * nothing else, so a reason can never describe something the selection ignored.
 */
export type WeekendJudgement = {
  kind: "event" | "facility";
  reference: string;
  /** Chosen weekend days (today or later) on which the event runs. Empty for facilities. */
  days: string[];
  /** How many chosen days were open to pick from. */
  openDays: number;
  confirmed: boolean;
  children: number;
  childTarget: number;
  childReason: string | null;
  youngestFit: number;
  youngestReason: string | null;
  activity: { key: string; label: string } | null;
  booking: "not_required" | "needed" | "unknown";
  indoor: "indoor" | "rain_ok" | null;
  near: { from: string; km: number | null; municipality: string | null } | null;
  interest: { nickname: string; label: string } | null;
  interestScore: number;
  appeal: 0 | 1 | 2;
  tags: string[];
  free: boolean;
  /** "17:00" when the official hours start by noon and run to 15:00 or later. */
  afternoonUntil: string | null;
  period: number;
  /** Facilities only: position in the family's facility recommendations. */
  rank: number;
  id: number;
};

export type WeekendComplement = "rain" | "booking" | "other_day" | "afternoon" | "anytime" | "different";

export type WeekendPick = {
  kind: "event" | "facility";
  reference: string;
  facts: ReturnType<typeof buildEventSnapshot>;
  dates: string[];
  participation: Participation[];
  reservation: string;
  /** Why this one was chosen, built from `judgement`. */
  reasons: string[];
  /** Backup only: what it covers that the main pick does not. */
  role: string | null;
  judgement: WeekendJudgement;
};

export type WeekendHint = { id: string; label: string; count: number; conditions: WeekendConditions };

export type WeekendProposal = {
  picks: WeekendPick[];
  /** How many candidates met every condition. */
  eligible: number;
  weekend: string[];
  /** Weekend days that have not passed. */
  openDays: string[];
  /** Offered only when fewer than two picks were found; each widens exactly one condition. */
  hints: WeekendHint[];
  /** Weekend events in the chosen prefecture whose venue position is not in our data. */
  unlocated: number;
  placeFound: boolean;
};

type Candidate = { pick: WeekendPick; venues: string[] };

function checkSiblings(
  children: readonly WeekendChild[],
  label: string | null,
  dates: readonly string[],
  check = participationForChild,
) {
  return children.map((child) => {
    const results = dates.map((date) => check(label, child, date));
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

/** Official hours that begin with one plain range, e.g. 「9:30～17:00（入館16:30まで）」. */
export function weekendAfternoonUntil(label: string | null | undefined): string | null {
  const range = /^(\d{1,2}):(\d{2})\s*[〜~\-–―−]\s*(\d{1,2}):(\d{2})(?![\d:])/u.exec((label ?? "").normalize("NFKC").trim());
  if (!range) return null;
  const [start, end] = [Number(range[1]) * 60 + Number(range[2]), Number(range[3]) * 60 + Number(range[4])];
  return start <= 12 * 60 && end >= 15 * 60 && end <= 24 * 60 ? `${Number(range[3])}:${range[4]}` : null;
}

export function facilityIndoor(facility: Pick<Facility, "indoor_outdoor" | "rain_friendly">): WeekendJudgement["indoor"] {
  if (facility.indoor_outdoor === "屋内") return "indoor";
  return facility.rain_friendly === "◎" && facility.indoor_outdoor !== "屋外" ? "rain_ok" : null;
}

const TIER_A: readonly string[] = CHILD_EVENT_APPEAL_TIERS.tierA;
const STRONG: readonly string[] = [...CHILD_EVENT_APPEAL_TIERS.tierA, ...CHILD_EVENT_APPEAL_TIERS.tierB];

const TAG_PHRASES: Record<string, string> = {
  animal: "動物に会える", animal_contact: "動物とふれあえる", animal_feed: "えさやりができる",
  water_play: "水遊びができる", pool: "プールで遊べる", playground: "遊具で遊べる",
  athletic: "アスレチックで遊べる", slide: "すべり台がある", running: "走り回れる",
  vehicle: "乗り物を楽しめる", craft: "工作ができる", science: "科学にふれられる",
  space: "宇宙・星を楽しめる", dinosaur: "恐竜を楽しめる", character: "キャラクターを楽しめる", food: "食を楽しめる",
};

function tagLabel(id: string) {
  return (RECOMMENDED_FOR_TAG_META as Record<string, { label: string } | undefined>)[id]?.label ?? id;
}

function interests(tags: readonly string[], children: readonly WeekendChild[]) {
  let score = 0;
  let best: { nickname: string; label: string; count: number } | null = null;
  for (const child of children) {
    for (const interest of child.interests) {
      if (!tags.includes(interest.id)) continue;
      score += interest.count;
      if (!best || interest.count > best.count) {
        best = { nickname: child.nickname, label: interest.label ?? tagLabel(interest.id), count: interest.count };
      }
    }
  }
  return { score, best: best && { nickname: best.nickname, label: best.label } };
}

function dayName(date: string) {
  return new Date(`${date}T00:00:00Z`).getUTCDay() === 6 ? "土曜" : "日曜";
}

function differentActivity(main: WeekendJudgement, candidate: WeekendJudgement) {
  const activity = candidate.activity;
  return activity && activity.key !== "experience" && activity.key !== main.activity?.key ? activity : null;
}

/** One-line reasons for a pick. Every phrase restates one field of the judgement. */
export function weekendReasons(j: WeekendJudgement, limit = 4): string[] {
  const reasons: string[] = [];
  if (j.kind === "event" && j.days.length > 0) {
    reasons.push(j.days.length === 2 ? "土日とも開催" : `${dayName(j.days[0])}に開催`);
  }
  if (j.near) {
    if (j.near.km !== null) reasons.push(`${j.near.from}から約${Math.max(1, Math.round(j.near.km))}km`);
    else if (j.near.municipality) reasons.push(`${j.near.municipality}で開催`);
  }
  if (j.childReason) reasons.push(j.childReason);
  if (j.youngestReason) reasons.push(j.youngestReason);
  if (j.interest) reasons.push(`${j.interest.nickname}の好きな「${j.interest.label}」`);
  if (j.activity && j.childReason !== "親子で体験") reasons.push(j.activity.label);
  else if (!j.interest && !j.childReason && j.tags.length > 0 && TAG_PHRASES[j.tags[0]]) reasons.push(TAG_PHRASES[j.tags[0]]);
  if (j.booking === "not_required") reasons.push("予約不要");
  if (j.indoor) reasons.push(j.indoor === "indoor" ? "屋内" : "雨でも楽しめる");
  if (j.free) reasons.push("無料");
  if (j.afternoonUntil) reasons.push(`午後も開催（${j.afternoonUntil}まで）`);
  if (j.confirmed && j.children > 1) reasons.push("きょうだい全員が年齢の条件に合う");
  return reasons.slice(0, limit);
}

/** What `candidate` covers that `main` does not. The backup is chosen and described by this list. */
export function weekendComplements(main: WeekendJudgement, candidate: WeekendJudgement): WeekendComplement[] {
  const list: WeekendComplement[] = [];
  if (candidate.indoor && !main.indoor) list.push("rain");
  if (candidate.booking === "not_required" && main.booking !== "not_required") list.push("booking");
  if (main.kind === "event" && candidate.days.some((day) => !main.days.includes(day))) list.push("other_day");
  if (candidate.afternoonUntil && !main.afternoonUntil) list.push("afternoon");
  if (candidate.kind === "facility" && main.kind === "event") list.push("anytime");
  if (differentActivity(main, candidate) ||
    (candidate.tags.length > 0 && !candidate.tags.some((tag) => main.tags.includes(tag)) &&
      (!candidate.activity || candidate.activity.key !== main.activity?.key))) list.push("different");
  return list;
}

// A hedge against rain or a full booking outweighs the rest. "anytime" only
// describes a backup; it does not move a facility ahead of a better-ranked event.
const COMPLEMENT_WEIGHT: Record<WeekendComplement, number> = { rain: 16, booking: 8, other_day: 4, different: 2, afternoon: 1, anytime: 0 };

function complementScore(main: WeekendJudgement, candidate: WeekendJudgement) {
  return weekendComplements(main, candidate).reduce((total, item) => total + COMPLEMENT_WEIGHT[item], 0);
}

export function weekendBackupRole(main: WeekendJudgement, backup: WeekendJudgement): string {
  const phrases = weekendComplements(main, backup).map((item) => {
    switch (item) {
      case "rain": return backup.indoor === "indoor" ? "雨の日でも行ける屋内" : "雨でも楽しめる";
      case "booking": return "予約なしで当日に決められる";
      case "other_day": return `${dayName(backup.days.find((day) => !main.days.includes(day))!)}にも行ける`;
      case "afternoon": return `午後も開催（${backup.afternoonUntil}まで）`;
      case "anytime": return "日時が決まっていない常設の施設";
      case "different": {
        const activity = differentActivity(main, backup);
        if (activity) return activity.label;
        const differentTag = backup.tags.find((tag) => !main.tags.includes(tag) && TAG_PHRASES[tag]);
        return differentTag ? TAG_PHRASES[differentTag] : "本命とは違う楽しみ方";
      }
    }
  });
  return phrases.slice(0, 2).join("・") || "条件に合う次の候補";
}

/**
 * Smaller sorts first. Uses the judgement only.
 * Child-directed events come first after eligibility checks. Within that group,
 * use the youngest child's age fit and recorded interests before convenience.
 */
export function compareWeekendJudgements(a: WeekendJudgement, b: WeekendJudgement): number {
  const tier = (j: WeekendJudgement) => (j.confirmed ? 0 : 4) +
    (j.interestScore > 0 || j.appeal > 0 ? 0 : 2) + (j.kind === "event" ? 0 : 1);
  const band = (j: WeekendJudgement) => !j.near ? 0 : j.near.km === null ? 1 : j.near.km <= 5 ? 3 : j.near.km <= 15 ? 2 : 1;
  const booking = (j: WeekendJudgement) => j.booking === "not_required" ? 2 : j.booking === "needed" ? 1 : 0;
  if (a.childTarget !== b.childTarget) return b.childTarget - a.childTarget;
  if (a.childTarget > 0) {
    return b.youngestFit - a.youngestFit || Number(b.confirmed) - Number(a.confirmed) ||
      b.interestScore - a.interestScore || b.appeal - a.appeal || a.period - b.period ||
      booking(b) - booking(a) || band(b) - band(a) ||
      Number(Boolean(b.indoor)) - Number(Boolean(a.indoor)) || Number(b.free) - Number(a.free) ||
      a.reference.localeCompare(b.reference);
  }
  if (tier(a) !== tier(b)) return tier(a) - tier(b);
  if (a.kind === "event") {
    return b.interestScore - a.interestScore || b.appeal - a.appeal || a.period - b.period ||
      booking(b) - booking(a) || band(b) - band(a) || a.reference.localeCompare(b.reference);
  }
  return a.rank - b.rank || b.interestScore - a.interestScore || b.appeal - a.appeal || band(b) - band(a) ||
    (a.near?.km ?? 0) - (b.near?.km ?? 0) || a.id - b.id;
}

type SelectInput = {
  children: readonly WeekendChild[];
  areas: readonly string[];
  events: readonly EventView[];
  facilities: readonly Facility[];
  rankedFacilities?: readonly number[];
  now?: Date;
  conditions?: WeekendConditions;
  /** Needed only when conditions.place is set. */
  places?: WeekendPlaceIndex;
};

function chosenDays(weekend: readonly string[], today: string, days: WeekendConditions["days"]) {
  return weekend.filter((date, index) => date >= today && (days === "both" || (days === "sat") === (index === 0)));
}

/** Every candidate that meets all conditions, best first. */
export function listWeekendCandidates(input: SelectInput): { candidates: Candidate[]; unlocated: number; placeFound: boolean } {
  const { children, areas, events, facilities, rankedFacilities = [], now = new Date(), places } = input;
  const conditions = input.conditions ?? DEFAULT_WEEKEND_CONDITIONS;
  const today = getTokyoDateString(now);
  const weekend = getWeekendDates(today);
  const days = chosenDays(weekend, today, conditions.days);
  const place = conditions.place;
  const origin = place && places ? places.findMunicipality(place.prefecture, place.municipality) : null;
  const empty = { candidates: [], unlocated: 0, placeFound: !place || origin !== null };
  if (!children.length || days.length === 0 || (place ? !origin : !areas.length)) return empty;
  const areaSet = new Set(areas);
  let unlocated = 0;

  // Returns undefined when the candidate is outside this week's area.
  function near(prefecture: string, location: WeekendLocation | null, isEvent: boolean): WeekendJudgement["near"] | undefined {
    if (!place || !origin) return areaSet.has(prefecture) ? null : undefined;
    if (place.radiusKm === null) {
      if (prefecture !== place.prefecture) return undefined;
    } else {
      if (!location) { if (isEvent && prefecture === place.prefecture) unlocated += 1; return undefined; }
      if (distanceKm(origin.point, location.point) > place.radiusKm) return undefined;
    }
    if (!location) return { from: origin.name, km: null, municipality: null };
    return { from: origin.name, municipality: location.municipality,
      km: location.precision === "exact" ? distanceKm(origin.point, location.point) : null };
  }

  const rank = new Map(rankedFacilities.map((id, index) => [id, index]));
  const candidates: Candidate[] = [];

  for (const view of events) {
    const { event } = view;
    const on = days.filter((date) => isEventOnDay(event, date));
    if (on.length === 0 || isWeekendApplicationClosed(event.reservation_label, today, on.at(-1)!)) continue;
    if (conditions.indoor && event.is_indoor !== true) continue;
    // Some records have a walk-in flag for weekdays and a separate weekend requirement.
    const reservation = event.reservation === "not_required" && /土日[^。]*予約制/u.test(event.reservation_label ?? "")
      ? "unknown" : event.reservation;
    if (conditions.noReservation && reservation !== "not_required") continue;
    const where = near(event.prefecture, place && places ? places.locateEvent(event) : null, true);
    if (where === undefined) continue;
    const facts = buildEventSnapshot(view);
    const participation = checkSiblings(children, facts.age, on, eventParticipationForChild);
    if (participation.some(({ fits }) => fits === false)) continue;
    const { target, reason, activity, tags } = weekendEventFit(event);
    const youngest = participation.reduce((a, b) => (a.age ?? Infinity) <= (b.age ?? Infinity) ? a : b);
    const youngestReason = youngest.fits === true ? weekendYoungestAgeReason(facts.age) : null;
    const liked = interests(tags, children);
    const judgement: WeekendJudgement = {
      kind: "event", reference: event.id, days: on, openDays: days.length,
      confirmed: participation.every(({ fits }) => fits === true), children: children.length,
      childTarget: target, childReason: reason, activity, youngestReason,
      youngestFit: youngestReason ? 2 : Number(youngest.fits === true),
      booking: reservation === "not_required" ? "not_required" : reservation === "unknown" ? "unknown" : "needed",
      indoor: event.is_indoor === true ? "indoor" : null,
      near: where, interest: liked.best, interestScore: liked.score,
      appeal: tags.some((tag) => TIER_A.includes(tag)) ? 2 : tags.length > 0 ? 1 : 0, tags,
      free: event.is_free === true, afternoonUntil: weekendAfternoonUntil(event.time_label),
      period: eventPeriodDays(event), rank: Infinity, id: 0,
    };
    candidates.push({
      pick: { kind: "event", reference: event.id, facts, dates: weekend.filter((date) => isEventOnDay(event, date)),
        participation, reservation: reservationText(reservation), reasons: weekendReasons(judgement), role: null, judgement },
      venues: venueKeys(event.prefecture, view.venueName, event.facility_id),
    });
  }

  // The facility canon has no reservation field, so "予約なし" cannot be confirmed for a facility.
  if (!conditions.noReservation) {
    for (const facility of facilities) {
      if (facility.closure_status || !isChildRecommendationEligible(facility) ||
        !/^https?:\/\/\S+$/u.test(facility.url ?? "")) continue;
      const indoor = facilityIndoor(facility);
      if (conditions.indoor && !indoor) continue;
      const where = near(facility.prefecture_id, place && places ? places.locateFacility(facility.id) : null, false);
      if (where === undefined) continue;
      const facts = buildFacilitySnapshot(facility);
      const participation = checkSiblings(children, facts.age, days);
      if (participation.some(({ fits }) => fits === false)) continue;
      const tags = STRONG.filter((tag) => (facility.recommended_for_tags as readonly string[] | undefined)?.includes(tag));
      const liked = interests(tags, children);
      const judgement: WeekendJudgement = {
        kind: "facility", reference: facility.slug, days: [], openDays: days.length,
        confirmed: participation.every(({ fits }) => fits === true), children: children.length,
        childTarget: 0, childReason: null, activity: null, youngestReason: null, youngestFit: 0,
        booking: "unknown", indoor, near: where, interest: liked.best, interestScore: liked.score,
        appeal: tags.some((tag) => TIER_A.includes(tag)) ? 2 : tags.length > 0 ? 1 : 0, tags,
        free: facility.is_free === true, afternoonUntil: null, period: 0,
        rank: rank.get(facility.id) ?? Infinity, id: facility.id,
      };
      candidates.push({
        pick: { kind: "facility", reference: facility.slug, facts, dates: [], participation,
          reservation: "予約の要否は公式で確認", reasons: weekendReasons(judgement), role: null, judgement },
        venues: venueKeys(facility.prefecture_id, facility.name, facility.id),
      });
    }
  }

  candidates.sort((a, b) => compareWeekendJudgements(a.pick.judgement, b.pick.judgement));
  return { candidates, unlocated, placeFound: true };
}

function pickTwo(candidates: readonly Candidate[]): WeekendPick[] {
  const main = candidates[0];
  if (!main) return [];
  // The backup is the confirmed candidate that best covers what the main pick
  // lacks (rain, booking, the other day, afternoon); ties keep the ranking order.
  const backup = candidates
    .map((candidate, index) => ({ candidate, index, score: complementScore(main.pick.judgement, candidate.pick.judgement) }))
    .filter(({ candidate, index }) => index > 0 && !candidate.venues.some((key) => main.venues.includes(key)))
    .sort((a, b) => Number(b.candidate.pick.judgement.childTarget > 0) - Number(a.candidate.pick.judgement.childTarget > 0) ||
      Number(b.candidate.pick.judgement.confirmed) - Number(a.candidate.pick.judgement.confirmed) ||
      b.score - a.score || a.index - b.index)[0]?.candidate;
  return backup
    ? [main.pick, { ...backup.pick, role: weekendBackupRole(main.pick.judgement, backup.pick.judgement) }]
    : [main.pick];
}

function placeLabel(place: NonNullable<WeekendConditions["place"]>) {
  return place.radiusKm === null ? "県全体" : `約${place.radiusKm}kmまで`;
}

/** The main pick, a backup, and (when short of two) what to widen to find more. */
export function proposeWeekend(input: SelectInput): WeekendProposal {
  const conditions = input.conditions ?? DEFAULT_WEEKEND_CONDITIONS;
  const today = getTokyoDateString(input.now ?? new Date());
  const weekend = getWeekendDates(today);
  const { candidates, unlocated, placeFound } = listWeekendCandidates(input);
  const picks = pickTwo(candidates);
  const hints: WeekendHint[] = [];
  if (picks.length < 2) {
    const options: Omit<WeekendHint, "count">[] = [];
    const { place } = conditions;
    if (place && placeFound) {
      const wider = [...WEEKEND_RADII_KM, null].filter((radius) =>
        place.radiusKm !== null && (radius === null || radius > place.radiusKm));
      for (const radiusKm of wider) {
        const next = { ...place, radiusKm };
        options.push({ id: `radius-${radiusKm ?? "all"}`, conditions: { ...conditions, place: next },
          label: radiusKm === null ? `${place.municipality}のある県全体から探す` : `${place.municipality}から${placeLabel(next)}広げる` });
      }
    }
    if (conditions.days !== "both") options.push({ id: "days", label: "土日どちらでもよい", conditions: { ...conditions, days: "both" } });
    if (conditions.indoor) options.push({ id: "indoor", label: "屋外も含める", conditions: { ...conditions, indoor: false } });
    if (conditions.noReservation) {
      options.push({ id: "reservation", label: "予約が要るもの・予約の要否が未確認の常設施設も含める", conditions: { ...conditions, noReservation: false } });
    }
    if (place && input.areas.length > 0) options.push({ id: "home", label: "登録した地域から探す", conditions: { ...conditions, place: null } });
    for (const option of options) {
      const count = listWeekendCandidates({ ...input, conditions: option.conditions }).candidates.length;
      if (count > candidates.length) hints.push({ ...option, count });
    }
  }
  return { picks, eligible: candidates.length, weekend, openDays: weekend.filter((date) => date >= today), hints, unlocated, placeFound };
}

export function selectWeekendPicks(input: SelectInput): WeekendPick[] {
  return proposeWeekend(input).picks;
}
