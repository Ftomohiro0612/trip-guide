import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import ts from "typescript";

// Compile the pure TypeScript selectors, including their existing dependencies,
// in memory so this runs with the repository's Node test runner.
const modules = new Map();
function load(file) {
  const path = resolve(file);
  if (modules.has(path)) return modules.get(path).exports;
  const compiled = { exports: {} };
  modules.set(path, compiled);
  const { outputText } = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  new Function("require", "module", "exports", outputText)((name) => {
    return load(name.startsWith("@/") ? `${name.slice(2)}.ts` : resolve(dirname(path), `${name}.ts`));
  }, compiled, compiled.exports);
  return compiled.exports;
}

const { getWeekendDates } = load("lib/event-dates.ts");
const { weekendChildAge, participationForChild } = load("lib/weekend-participation.ts");
const {
  selectWeekendPicks, isWeekendApplicationClosed, proposeWeekend, listWeekendCandidates, weekendReasons,
  weekendBackupRole, weekendComplements, compareWeekendJudgements, weekendAfternoonUntil, facilityIndoor,
} = load("lib/weekend-proposal.ts");
const { buildWeekendPlaceIndex, municipalityOf } = load("lib/weekend-places.ts");
const { parseWeekendConditions, DEFAULT_WEEKEND_CONDITIONS } = load("lib/weekend-conditions.ts");
const { haversineDistanceKm } = load("lib/distance.ts");
const { needsSignupArea, signupAreaNext, signupAreaDestination } = load("lib/signup-area.ts");

const saturday = "2026-12-12";
const sunday = "2026-12-13";
const now = new Date("2026-12-10T10:00:00+09:00");
const young = { id: "young", nickname: "A", birthYear: 2023, birthMonth: 11, interests: [] };
const older = { id: "older", nickname: "B", birthYear: 2018, birthMonth: 11, interests: [{ id: "space", count: 3 }] };

function event(id, options = {}) {
  return {
    venueName: options.venue_name ?? id,
    prefectureLabel: "東京都",
    event: {
      id, title: id, prefecture: "tokyo", facility_id: null, start_date: saturday,
      end_date: null, official_url: "https://example.org/", age_label: "どなたでも",
      recommended_for_tags: [], reservation: "not_required", ...options,
    },
  };
}

function facility(id, options = {}) {
  return { id, name: `施設${id}`, slug: `facility-${id}`, url: "https://example.org/",
    prefecture_id: "tokyo", target_age: "全年齢", ...options };
}

function choose(events, facilities = [], options = {}) {
  return selectWeekendPicks({ children: [young, older], areas: ["tokyo"], events, facilities, now, ...options });
}

test("Tokyo weekend rolls only after Sunday at midnight, across month and year boundaries", () => {
  for (const date of ["2026-12-07T00:00:00+09:00", "2026-12-11T23:59:59+09:00", "2026-12-12T00:00:00+09:00", "2026-12-13T00:00:00+09:00", "2026-12-13T23:59:59+09:00"]) {
    assert.deepEqual(getWeekendDates(new Date(date)), [saturday, sunday]);
  }
  assert.deepEqual(getWeekendDates(new Date("2026-12-13T15:00:00Z")), ["2026-12-19", "2026-12-20"]);
  assert.deepEqual(getWeekendDates("2026-12-31"), ["2027-01-02", "2027-01-03"]);
});

test("age uses the selected weekend day's birth month comparison", () => {
  const child = { birthYear: 2022, birthMonth: 11 };
  assert.equal(weekendChildAge(child, "2026-10-31"), 3);
  assert.equal(weekendChildAge(child, "2026-11-01"), 4);
  assert.equal(weekendChildAge({ birthYear: 2026, birthMonth: 10 }, "2026-11-01"), 0);
  assert.equal(weekendChildAge({ ...child, birthMonth: null }, "2026-11-01"), null);
});

test("only whole, unambiguous labels establish age or school cohort fit", () => {
  assert.equal(participationForChild("３歳以上", young, saturday), true);
  assert.equal(participationForChild("4歳以上", young, saturday), false);
  assert.equal(participationForChild("3歳以上", { ...young, birthMonth: 12 }, saturday), null);
  assert.equal(participationForChild("3歳以上", { ...young, birthMonth: 12 }, "2026-12-31"), true);
  assert.equal(participationForChild("3〜8歳", older, saturday), true);
  assert.equal(participationForChild("年齢制限なし", young, saturday), true);
  assert.equal(participationForChild("小学生", young, saturday), false);
  assert.equal(participationForChild("小学生", older, saturday), true);
  assert.equal(participationForChild("未就学児", young, saturday), true);
  assert.equal(participationForChild("未就学児", older, saturday), false);
  assert.equal(participationForChild("小学生", { birthYear: 2020, birthMonth: 4 }, saturday), null);
  assert.equal(participationForChild("小学生", { birthYear: 2020, birthMonth: 3 }, saturday), true);
  assert.equal(participationForChild("小学生", { birthYear: 2020, birthMonth: 5 }, saturday), false);
  for (const label of [null, "親子", "年齢制限の記載なし", "どなたでも（身長110cm以上）", "3歳以上、保護者同伴", "8〜3歳", "未就学児〜小学生"]) {
    assert.equal(participationForChild(label, young, saturday), null, label);
  }
});

test("each sibling must fit and explicit occurrence dates control weekend dates", () => {
  const picks = choose([
    event("older-only", { age_label: "小学生" }),
    event("younger-only", { age_label: "未就学児" }),
    event("sunday-only", { end_date: sunday, occurrence_dates: [sunday] }),
    event("unclear", { age_label: "親子" }),
    event("no-occurrence", { end_date: sunday, occurrence_dates: ["2026-12-11"] }),
    event("wrong-area", { prefecture: "osaka" }),
  ]);
  assert.deepEqual(picks.map(({ reference }) => reference), ["unclear", "sunday-only"]);
  assert.deepEqual(picks[1].dates, [sunday]);
  assert.deepEqual(picks[1].participation, [
    { nickname: "A", age: 3, fits: true }, { nickname: "B", age: 8, fits: true },
  ]);
  assert.ok(picks[0].participation.every(({ fits }) => fits === null));
  assert.deepEqual(choose([event("saturday-only")], [], { now: new Date("2026-12-13T23:59:00+09:00") }), []);
});

test("ranking uses interests before booking, then appeal and short runs as applicable", () => {
  const refs = (events) => choose(events).map(({ reference }) => reference);
  assert.deepEqual(refs([event("reserved", { reservation: "required", recommended_for_tags: ["space"] }), event("walk-in", { recommended_for_tags: ["science"] })]), ["reserved", "walk-in"]);
  // Something a child has a reason to want comes before something without one; the walk-in then backs it up.
  const wanted = choose([event("reserved", { reservation: "required", recommended_for_tags: ["space"] }), event("walk-in")]);
  assert.deepEqual(wanted.map(({ reference }) => reference), ["reserved", "walk-in"]);
  assert.equal(wanted[1].role, "予約なしで当日に決められる");
  assert.deepEqual(refs([event("experience", { recommended_for_tags: ["experience"] }), event("science", { recommended_for_tags: ["science"] })]), ["science", "experience"]);
  assert.deepEqual(refs([
    event("craft", { recommended_for_tags: ["craft"] }),
    event("space-long", { recommended_for_tags: ["space"], end_date: sunday }),
    event("space-z", { recommended_for_tags: ["space"] }),
    event("space-a", { recommended_for_tags: ["space"] }),
  ]), ["space-a", "space-long"]);
  assert.deepEqual(refs([
    event("craft", { recommended_for_tags: ["craft"], summary: "飾りを工作する。" }),
    event("space-z", { recommended_for_tags: ["space"] }),
    event("space-a", { recommended_for_tags: ["space"] }),
  ]), ["craft", "space-a"]);
});

test("a child activity beats a free all-ages display and a past workshop is not an activity", () => {
  const display = event("artisans", {
    title: "宝飾の匠・技能五輪展", age_label: "子どもから大人まで",
    summary: "職人の作品を紹介する企画展示。", is_free: true, recommended_for_tags: ["craft", "exhibition"],
    start_date: "2026-10-31", end_date: "2027-03-01",
  });
  const priorWorkshop = event("prior", {
    title: "巣箱展", summary: "10月の巣箱づくりワークショップ参加者の作品を展示。",
    age_label: "親子・一般", recommended_for_tags: ["craft"],
  });
  const limitedWorkshop = event("limited", {
    title: "クリスマス月間", start_date: "2026-12-01", end_date: "2026-12-25",
    summary: "12月12・13日はマルシェ、一部日程には親子で楽しめる手作り体験があります。",
    recommended_for_tags: ["craft", "experience"],
  });
  const activity = event("activity", {
    title: "親子で体験する工作教室", age_label: "３歳から", reservation: "required",
    summary: "飾りを工作する。", recommended_for_tags: ["craft"],
  });
  const picks = choose([display, priorWorkshop, limitedWorkshop, activity]);
  assert.equal(picks[0].reference, "activity");
  assert.ok(picks[0].reasons.includes("親子で体験"));
  assert.ok(picks[0].reasons.includes("3歳から参加できる"));
  for (const item of [display, priorWorkshop, limitedWorkshop]) {
    const [fallback] = choose([item]);
    assert.equal(fallback.judgement.childTarget, 0);
    assert.equal(fallback.judgement.activity, null);
    assert.ok(!weekendReasons(fallback.judgement, Infinity).includes("工作ができる"));
  }
});

test("the youngest child's confirmed fit beats generic eligibility and compound minimums rule out younger children", () => {
  const activity = { title: "親子で工作体験", summary: "飾りを工作する。" };
  const picks = choose([
    event("broad", { ...activity, age_label: "どなたでも", is_free: true }),
    event("young-fit", { ...activity, age_label: "3〜8歳", reservation: "required" }),
    event("older-only", { ...activity, age_label: "4歳～大人 ※小学2年生以下は保護者同伴" }),
    event("school-only", { ...activity, age_label: "小学生以上で、保護者同伴" }),
  ]);
  assert.deepEqual(picks.map(({ reference }) => reference), ["young-fit", "broad"]);
  assert.ok(picks[0].reasons.includes("3歳から参加できる"));
  assert.ok(!picks[1].reasons.some((reason) => reason.includes("歳から")));
});

test("facility fallback checks area, closure and all siblings, and avoids duplicate venues", () => {
  const offered = [facility(1), facility(2, { closure_status: "temporarily_closed" }),
    facility(3, { target_age: "小学生以上" }), facility(4), facility(5), facility(6, { prefecture_id: "osaka" })];
  const events = [event("first", { venue_name: "施設1" }), event("same-venue", { venue_name: "施設 1" }), event("unknown", { age_label: "年齢は公式で確認" })];
  assert.deepEqual(choose(events, offered, { rankedFacilities: [5, 4, 1] }).map(({ reference }) => reference), ["first", "facility-5"]);
  assert.deepEqual(choose([], offered).map(({ reference }) => reference), ["facility-1", "facility-4"]);
  assert.deepEqual(choose(events, offered, { areas: [] }), []);
  assert.deepEqual(choose(events, offered, { children: [] }), []);
  assert.deepEqual(choose([event("unclear", { age_label: null })]).map(({ reference }) => reference), ["unclear"]);
});

test("closed applications are excluded, including explicit deadlines in the past", () => {
  assert.equal(isWeekendApplicationClosed("受付終了（9月30日締切・通期抽選）", "2026-12-10", saturday), true);
  assert.equal(isWeekendApplicationClosed("公式フォーム12/9(水)16:00締切", "2026-12-10", saturday), true);
  assert.equal(isWeekendApplicationClosed("各回先着。定員で受付終了", "2026-12-10", saturday), false);
  assert.equal(isWeekendApplicationClosed("公式フォーム12/10(木)締切", "2026-12-10", saturday), false);
  assert.equal(isWeekendApplicationClosed("12月30日締切", "2027-01-01", "2027-01-03"), true);
  assert.deepEqual(choose([event("closed", { reservation: "required", reservation_label: "申込は終了しました" })]), []);
});

test("skip and save rows suppress the signup step; old accounts are excluded", () => {
  const newAccount = "2026-12-11T00:00:00Z";
  assert.equal(needsSignupArea(newAccount, null), true);
  assert.equal(needsSignupArea(newAccount, { prefecture_ids: [] }), false);
  assert.equal(needsSignupArea(newAccount, { prefecture_ids: ["tokyo"] }), false);
  assert.equal(needsSignupArea("2026-12-09T23:59:59Z", null), false);
  assert.equal(needsSignupArea("2026-12-10T02:59:59Z", null), false);
  assert.equal(needsSignupArea("2026-12-10T03:00:00Z", null), true);
  assert.equal(needsSignupArea("invalid", null), false);
  assert.equal(signupAreaNext("/events?prefecture=tokyo#event-list-heading"), "/events?prefecture=tokyo#event-list-heading");
  assert.equal(signupAreaNext("//example.org"), "/mypage");
  assert.equal(signupAreaNext("/prefix/../auth/area?next=/auth/area"), "/mypage");
  assert.equal(signupAreaDestination("/events?q=foo"), "/auth/area?next=%2Fevents%3Fq%3Dfoo");
});

// ---- This week's conditions: place, day, indoor, no reservation ----

// Two areas about 100 km apart, with facilities that double as event venues.
const town = (id, name, prefecture, prefecture_id, address, latitude, longitude, options = {}) => ({
  id, name, slug: `facility-${id}`, url: "https://example.org/", prefecture, prefecture_id, address,
  latitude, longitude, target_age: "全年齢", indoor_outdoor: "屋外", rain_friendly: "×", ...options,
});
const map = [
  town(101, "晴海こども広場", "東京都", "tokyo", "中央区晴海1-1", 35.655, 139.785, { recommended_for_tags: ["playground"] }),
  town(102, "銀座こども科学館", "東京都", "tokyo", "東京都中央区銀座1-1", 35.672, 139.765, { indoor_outdoor: "屋内", rain_friendly: "◎", recommended_for_tags: ["science"] }),
  town(103, "八王子の森公園", "東京都", "tokyo", "八王子市元本郷町3-24", 35.666, 139.316, { recommended_for_tags: ["athletic"] }),
  town(201, "富士山こども水族館", "山梨県", "yamanashi", "南都留郡忍野村忍草3098", 35.46, 138.84, { indoor_outdoor: "屋内", rain_friendly: "◎", recommended_for_tags: ["animal"] }),
  town(202, "富士吉田ふれあい牧場", "山梨県", "yamanashi", "富士吉田市新屋1-1", 35.48, 138.79, { recommended_for_tags: ["animal_contact"] }),
  town(203, "富士吉田工作館", "山梨県", "yamanashi", "〒403-0005 山梨県富士吉田市上吉田2-5-1", 35.487, 138.806, { indoor_outdoor: "屋内", rain_friendly: "◎" }),
  town(301, "御殿場こども館", "静岡県", "shizuoka", "御殿場市萩原1", 35.309, 138.935, { indoor_outdoor: "屋内", rain_friendly: "◎" }),
];
const places = buildWeekendPlaceIndex(map);
const mapEvents = [
  event("harumi-sat-craft", { prefecture: "tokyo", facility_id: 101, summary: "飾りを工作する。", recommended_for_tags: ["craft"], is_indoor: false, time_label: "10:00～12:00" }),
  event("ginza-sun-science", { prefecture: "tokyo", facility_id: 102, start_date: sunday, recommended_for_tags: ["science"], is_indoor: true, time_label: "9:30～17:00（入館16:30まで）" }),
  event("hachioji-both", { prefecture: "tokyo", facility_id: 103, end_date: sunday, recommended_for_tags: ["athletic"], reservation: "required" }),
  event("tokyo-unlocated", { prefecture: "tokyo", venue_name: "どこかの会場", recommended_for_tags: ["dinosaur"], end_date: sunday }),
  event("fuji-sun-craft", { prefecture: "yamanashi", facility_id: 203, start_date: sunday, summary: "飾りを工作する。", recommended_for_tags: ["craft"], is_indoor: true, is_free: true }),
  event("fuji-sat-reserved", { prefecture: "yamanashi", facility_id: 202, recommended_for_tags: ["animal_contact"], reservation: "required", is_indoor: false }),
  event("oshino-area", { prefecture: "yamanashi", venue_name: "忍野村民ふれあいホール", summary: "子ども向けの催し。", recommended_for_tags: ["character"], end_date: sunday, is_indoor: true }),
].map((view) => ({ ...view, prefectureLabel: { tokyo: "東京都", yamanashi: "山梨県" }[view.event.prefecture] }));
const harumi = { prefecture: "tokyo", municipality: "中央区", radiusKm: 15 };
const fuji = { prefecture: "yamanashi", municipality: "富士吉田市", radiusKm: 15 };
const base = DEFAULT_WEEKEND_CONDITIONS;
function propose(conditions, extra = {}) {
  return proposeWeekend({ children: [young, older], areas: ["tokyo"], events: mapEvents, facilities: map, now, conditions, places, ...extra });
}
const titles = (proposal) => proposal.picks.map(({ reference }) => reference);

test("municipalities come from facility addresses, including irregular names", () => {
  const cases = [["中央区晴海五丁目", "東京都", "中央区"], ["東京都中央区晴海5", "東京都", "中央区"], ["南都留郡山中湖村平野", "山梨県", "山中湖村"],
    ["〒403-0005 山梨県富士吉田市上吉田", "山梨県", "富士吉田市"], ["西八代郡市川三郷町市川大門", "山梨県", "市川三郷町"],
    ["東村山市本町1", "東京都", "東村山市"], ["四日市市安島1", "三重県", "四日市市"], ["愛知県蒲郡市竹島町1-6", "愛知県", "蒲郡市"],
    ["佐波郡玉村町下新田", "群馬県", "玉村町"], ["市川市鬼高1", "千葉県", "市川市"], ["横浜市西区みなとみらい", "神奈川県", "横浜市"],
    ["新津駅〜会津若松駅", "新潟県", null], ["", "東京都", null]];
  for (const [address, prefecture, expected] of cases) assert.equal(municipalityOf(address, prefecture), expected, address);
  assert.deepEqual(places.municipalities.get("yamanashi").map(({ name }) => name).sort(), ["富士吉田市", "忍野村"].sort());
  // A facility-linked event has the facility's position; a venue that only names a town is known by area.
  assert.equal(places.locateEvent(mapEvents[0].event).precision, "exact");
  assert.deepEqual(places.locateEvent(mapEvents[6].event), { point: [35.46, 138.84], precision: "area", municipality: "忍野村" });
  assert.equal(places.locateEvent(mapEvents[3].event), null);
});

test("the starting place and the chosen days change the main pick, the backup and their reasons", () => {
  const home = propose(base);
  assert.ok(home.picks.every(({ facts }) => facts.prefecture_label === "東京都"));
  assert.ok(!home.picks[0].reasons.some((reason) => reason.includes("km")));

  const tokyo = propose({ ...base, place: harumi });
  assert.deepEqual(titles(tokyo), ["harumi-sat-craft", "ginza-sun-science"]);
  assert.deepEqual(tokyo.picks[0].reasons, ["土曜に開催", "中央区から約1km", "工作ができる", "予約不要"]);
  assert.equal(tokyo.picks[1].role, "雨の日でも行ける屋内・日曜にも行ける");
  assert.equal(tokyo.unlocated, 1);

  const yamanashi = propose({ ...base, place: fuji });
  assert.deepEqual(titles(yamanashi), ["fuji-sun-craft", "fuji-sat-reserved"]);
  assert.deepEqual(yamanashi.picks[0].reasons, ["日曜に開催", "富士吉田市から約1km", "工作ができる", "予約不要"]);
  assert.ok(yamanashi.picks[1].role.includes("土曜にも行ける"));
  // Nothing from the registered prefecture, 100 km away, leaks into a Fuji weekend.
  assert.ok(listWeekendCandidates({ children: [young, older], areas: ["tokyo"], events: mapEvents, facilities: map, now, conditions: { ...base, place: fuji }, places })
    .candidates.every(({ pick }) => pick.facts.prefecture_label !== "東京都"));

  const saturday_ = propose({ ...base, place: fuji, days: "sat" });
  assert.equal(titles(saturday_)[0], "fuji-sat-reserved");
  assert.ok(saturday_.picks.some(({ reasons }) => reasons.includes("忍野村で開催")));
  assert.ok(saturday_.picks.every(({ judgement }) => judgement.kind === "facility" || judgement.days.every((day) => day === saturday)));
  assert.deepEqual(propose({ ...base, place: fuji, days: "sun" }).picks[0].reasons.slice(0, 1), ["日曜に開催"]);

  // A 40 km radius reaches across the prefecture border; the whole prefecture brings back unlocated events.
  const wide = listWeekendCandidates({ children: [young, older], areas: [], events: mapEvents, facilities: map, now, conditions: { ...base, place: { ...fuji, radiusKm: 40 } }, places });
  assert.ok(wide.candidates.some(({ pick }) => pick.reference === "facility-301"));
  const whole = listWeekendCandidates({ children: [young, older], areas: [], events: mapEvents, facilities: map, now, conditions: { ...base, place: { ...harumi, radiusKm: null } }, places });
  assert.ok(whole.candidates.some(({ pick }) => pick.reference === "tokyo-unlocated"));
  assert.equal(whole.unlocated, 0);
});

test("indoor and no-reservation are never dropped silently; hints say what to widen", () => {
  const strict = propose({ ...base, place: fuji, days: "sat", indoor: true, noReservation: true });
  assert.deepEqual(titles(strict), ["oshino-area"]);
  for (const { judgement } of strict.picks) {
    assert.equal(judgement.booking, "not_required");
    assert.equal(judgement.indoor, "indoor");
  }
  // Each hint widens exactly one condition, and its count is what that search really finds.
  assert.deepEqual(strict.hints.map(({ id }) => id), ["days", "reservation"]);
  for (const hint of strict.hints) {
    const changed = ["place", "days", "indoor", "noReservation"].filter((key) => JSON.stringify(hint.conditions[key]) !== JSON.stringify({ ...base, place: fuji, days: "sat", indoor: true, noReservation: true }[key]));
    assert.equal(changed.length, 1, hint.id);
    assert.equal(propose(hint.conditions).eligible, hint.count, hint.id);
    assert.ok(hint.count > strict.eligible);
  }
  // No reservation data exists for facilities, so they are not offered as "予約なし".
  assert.ok(propose({ ...base, noReservation: true }).picks.every(({ kind }) => kind === "event"));
  assert.deepEqual(choose([event("weekday-only-walk-in", { reservation_label: "平日予約不要、土日祝のひろば利用は予約制" })],
    [], { conditions: { ...base, noReservation: true } }), []);
  assert.ok(propose({ ...base, indoor: true }).picks.every(({ judgement }) => judgement.indoor));
  // Nothing matches: no picks, and the radius can be widened step by step.
  const none = propose({ ...base, place: { prefecture: "shizuoka", municipality: "御殿場市", radiusKm: 15 }, noReservation: true });
  assert.deepEqual(none.picks, []);
  assert.deepEqual(none.hints.map(({ id }) => id), ["radius-40", "reservation", "home"]);
  assert.equal(propose({ ...base, place: { ...fuji, municipality: "存在しない町" } }).placeFound, false);
  assert.equal(propose(base).hints.length, 0);
});

test("the backup is the candidate that covers what the main pick lacks", () => {
  const outdoor = { kind: "event", days: [saturday], booking: "needed", indoor: null, afternoonUntil: null, tags: ["craft"] };
  const cover = { kind: "event", days: [saturday, sunday], booking: "not_required", indoor: "indoor", afternoonUntil: "17:00", tags: ["science"] };
  assert.deepEqual(weekendComplements(outdoor, cover), ["rain", "booking", "other_day", "afternoon", "different"]);
  assert.deepEqual(weekendComplements(cover, outdoor), ["different"]);
  assert.equal(weekendBackupRole(outdoor, cover), "雨の日でも行ける屋内・予約なしで当日に決められる");
  assert.equal(weekendBackupRole(cover, { ...cover, activity: { key: "drawing", label: "お絵かきができる" } }), "お絵かきができる");
  assert.equal(weekendBackupRole(cover, { ...cover, tags: ["science"] }), "条件に合う次の候補");
  assert.equal(weekendBackupRole(outdoor, { ...outdoor, kind: "facility", days: [], booking: "unknown", indoor: "rain_ok" }), "雨でも楽しめる・日時が決まっていない常設の施設");
  assert.equal(weekendAfternoonUntil("9:30～17:00（入館16:30まで）"), "17:00");
  assert.equal(weekendAfternoonUntil("9:30～11:30／13:00～16:30"), null);
  assert.equal(weekendAfternoonUntil("14:00〜16:00"), null);
  assert.equal(weekendAfternoonUntil("開園時間内"), null);
  assert.equal(facilityIndoor({ indoor_outdoor: "屋内", rain_friendly: "△" }), "indoor");
  assert.equal(facilityIndoor({ indoor_outdoor: "両方", rain_friendly: "◎" }), "rain_ok");
  assert.equal(facilityIndoor({ indoor_outdoor: "屋外", rain_friendly: "◎" }), null);
  assert.equal(facilityIndoor({ indoor_outdoor: "両方", rain_friendly: "△" }), null);
});

test("every reason on screen is true of the source data and is the reason used to select", () => {
  // Deterministic pseudo-random scenarios mixing events, facilities, days, siblings, areas, bookings and likes.
  let seed = 20261210;
  const random = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const pickOne = (list) => list[random(list.length)];
  const tagPool = ["craft", "science", "animal", "space", "playground", "exhibition", "experience"];
  const phrase = { craft: "工作ができる", science: "科学にふれられる", animal: "動物に会える", space: "宇宙・星を楽しめる", playground: "遊具で遊べる" };
  const dayOf = { 土曜: saturday, 日曜: sunday };
  let checked = 0;
  for (let round = 0; round < 300; round += 1) {
    const facilities = map.map((facility) => ({ ...facility,
      indoor_outdoor: pickOne(["屋内", "屋外", "両方"]), rain_friendly: pickOne(["◎", "△", "×"]),
      target_age: pickOne(["全年齢", "3歳以上", "小学生以上", "親子"]), is_free: random(2) === 0,
      recommended_for_tags: [pickOne(tagPool)] }));
    const events = Array.from({ length: 2 + random(8) }, (_, index) => event(`e${index}`, {
      prefecture: pickOne(["tokyo", "yamanashi"]), facility_id: pickOne([null, 101, 102, 103, 201, 202, 203]),
      venue_name: pickOne(["忍野村の広場", "中央区の公園", "不明な会場"]),
      start_date: pickOne([saturday, sunday]), end_date: pickOne([null, sunday]),
      reservation: pickOne(["not_required", "required", "unknown"]), is_indoor: pickOne([true, false, null]),
      is_free: pickOne([true, false, null]), age_label: pickOne(["どなたでも", "3歳以上", "小学生", "親子", null]),
      time_label: pickOne(["9:00～17:00", "10:00～11:30", "13:00-16:00", null]),
      recommended_for_tags: [pickOne(tagPool), pickOne(tagPool)],
    })).filter(({ event: item }) => !item.end_date || item.end_date >= item.start_date);
    const children = [young, { ...older, interests: [{ id: pickOne(tagPool), count: 1 + random(3), label: "好き" }] }].slice(0, 1 + random(2));
    const conditions = { place: pickOne([null, harumi, fuji, { ...fuji, radiusKm: 40 }, { ...harumi, radiusKm: null }]),
      days: pickOne(["both", "sat", "sun"]), indoor: random(3) === 0, noReservation: random(3) === 0 };
    const input = { children, areas: [pickOne(["tokyo", "yamanashi"])], events, facilities, now, conditions, places };
    const { candidates } = listWeekendCandidates(input);
    const proposal = proposeWeekend(input);
    assert.equal(proposal.eligible, candidates.length);

    // The main pick is the best judgement; the list order is the comparator's order.
    for (let index = 1; index < candidates.length; index += 1) {
      assert.ok(compareWeekendJudgements(candidates[index - 1].pick.judgement, candidates[index].pick.judgement) <= 0);
    }
    assert.equal(proposal.picks[0]?.reference, candidates[0]?.pick.reference);
    if (proposal.picks[1]) assert.equal(proposal.picks[1].role, weekendBackupRole(proposal.picks[0].judgement, proposal.picks[1].judgement));

    for (const pick of proposal.picks) {
      const { judgement } = pick;
      // Shown reasons are exactly the ones derived from the judgement the ranking used.
      assert.deepEqual(pick.reasons, weekendReasons(judgement));
      const source = pick.kind === "event" ? events.find(({ event: item }) => item.id === pick.reference).event
        : facilities.find(({ slug }) => slug === pick.reference);
      const allowedDays = [saturday, sunday].filter((_, index) => conditions.days === "both" || (conditions.days === "sat") === (index === 0));
      const runsOn = (date) => source.start_date <= date && (source.end_date ?? source.start_date) >= date;
      const position = pick.kind === "event" ? (source.facility_id ? facilities.find(({ id }) => id === source.facility_id) : null) : source;
      const origin = conditions.place && places.findMunicipality(conditions.place.prefecture, conditions.place.municipality);

      // The conditions hold on the source data, not merely on the judgement.
      if (conditions.noReservation) assert.equal(source.reservation, "not_required");
      if (conditions.indoor) assert.ok(pick.kind === "event" ? source.is_indoor === true : facilityIndoor(source));
      if (pick.kind === "event") assert.ok(allowedDays.some(runsOn));
      if (!conditions.place) assert.equal(pick.kind === "event" ? source.prefecture : source.prefecture_id, input.areas[0]);
      else if (conditions.place.radiusKm === null) assert.equal(pick.kind === "event" ? source.prefecture : source.prefecture_id, conditions.place.prefecture);
      else if (position) assert.ok(haversineDistanceKm(origin.point, [position.latitude, position.longitude]) <= conditions.place.radiusKm);
      else assert.ok(/忍野村|中央区/u.test(source.venue_name));
      assert.ok(pick.participation.every(({ fits }) => fits !== false));

      for (const reason of [...pick.reasons, ...weekendReasons(judgement, Infinity)]) {
        checked += 1;
        let match;
        if (reason === "土日とも開催") assert.ok(pick.kind === "event" && runsOn(saturday) && runsOn(sunday) && conditions.days === "both");
        else if ((match = /^(土曜|日曜)に開催$/u.exec(reason))) assert.ok(pick.kind === "event" && runsOn(dayOf[match[1]]) && allowedDays.includes(dayOf[match[1]]));
        else if ((match = /^(.+)から約(\d+)km$/u.exec(reason))) {
          assert.equal(match[1], conditions.place.municipality);
          assert.equal(Number(match[2]), Math.max(1, Math.round(haversineDistanceKm(origin.point, [position.latitude, position.longitude]))));
        } else if ((match = /^(.+)で開催$/u.exec(reason))) assert.ok(pick.kind === "event" && !source.facility_id && source.venue_name.includes(match[1]));
        else if (reason === "予約不要") assert.equal(source.reservation, "not_required");
        else if ((match = /^(.+)の好きな「(.+)」$/u.exec(reason))) {
          const child = children.find(({ nickname }) => nickname === match[1]);
          assert.ok(child.interests.some(({ id }) => source.recommended_for_tags.includes(id)));
        } else if (reason === "親子向け") assert.equal(source.age_label, "親子");
        else if (reason === "子ども向け") assert.equal(source.age_label, "3歳以上");
        else if (reason === "3歳から参加できる") assert.ok(source.age_label === "3歳以上" && pick.participation.every(({ fits }) => fits === true));
        else if (Object.values(phrase).includes(reason)) assert.ok(source.recommended_for_tags.some((tag) => phrase[tag] === reason));
        else if (reason === "屋内") assert.ok(pick.kind === "event" ? source.is_indoor === true : source.indoor_outdoor === "屋内");
        else if (reason === "雨でも楽しめる") assert.ok(pick.kind === "facility" && source.rain_friendly === "◎" && source.indoor_outdoor !== "屋外");
        else if (reason === "無料") assert.equal(source.is_free, true);
        else if ((match = /^午後も開催（(.+)まで）$/u.exec(reason))) assert.ok(source.time_label.includes(`～${match[1]}`));
        else if (reason === "きょうだい全員が年齢の条件に合う") assert.ok(children.length > 1 && pick.participation.every(({ fits }) => fits === true));
        else assert.fail(`unverified reason: ${reason}`);
      }
    }
  }
  assert.ok(checked > 1500, `only ${checked} reasons were checked`);
});

test("conditions are parsed strictly and stay out of URLs and analytics", () => {
  const ids = new Set(["tokyo", "yamanashi"]);
  assert.deepEqual(parseWeekendConditions({ place: harumi, days: "sun", indoor: true, noReservation: false }, ids), { place: harumi, days: "sun", indoor: true, noReservation: false });
  assert.deepEqual(parseWeekendConditions({ days: "both", indoor: false, noReservation: false }, ids), DEFAULT_WEEKEND_CONDITIONS);
  for (const bad of [null, "x", {}, { ...base, days: "mon" }, { ...base, indoor: "yes" }, { ...base, place: { ...harumi, prefecture: "mars" } },
    { ...base, place: { ...harumi, radiusKm: 500 } }, { ...base, place: { ...harumi, municipality: "x".repeat(40) } }, { ...base, place: "中央区" }]) {
    assert.equal(parseWeekendConditions(bad, ids), null, JSON.stringify(bad));
  }
  // The place and the children are sent only as a server action body: no query string, no tracking call, no logging.
  for (const file of ["components/MypageWeekendProposal.tsx", "app/mypage/weekend-actions.ts", "lib/weekend-server.ts"]) {
    const source = readFileSync(file, "utf8");
    assert.doesNotMatch(source, /searchParams|URLSearchParams|router\.|location\.|history\.|gtag|dataLayer|track[A-Z(]|console\./u, file);
  }
  // "予約なし" leaves facilities out; the card says so instead of dropping them silently.
  assert.match(readFileSync("components/MypageWeekendProposal.tsx", "utf8"), /conditions\.noReservation && \([\s\S]{0,160}常設の施設は予約の情報がないため/u);
  // A required-reservation event that is already closed or full is never offered, whatever the ranking.
  assert.deepEqual(choose([event("full", { reservation: "required", recommended_for_tags: ["space"], reservation_label: "満席" }),
    event("late", { reservation: "required", recommended_for_tags: ["space"], reservation_label: "12/9(水)締切" }), event("walk-in")]).map(({ reference }) => reference), ["walk-in"]);
  assert.match(readFileSync("app/mypage/weekend-actions.ts", "utf8"), /nickname: `\{\{c\$\{index\}\}\}`/u);
});
