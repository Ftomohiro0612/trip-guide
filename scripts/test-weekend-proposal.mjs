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
const { selectWeekendPicks, isWeekendApplicationClosed } = load("lib/weekend-proposal.ts");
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
  assert.deepEqual(picks.map(({ reference }) => reference), ["sunday-only", "unclear"]);
  assert.deepEqual(picks[0].dates, [sunday]);
  assert.deepEqual(picks[0].participation, [
    { nickname: "A", age: 3, fits: true }, { nickname: "B", age: 8, fits: true },
  ]);
  assert.ok(picks[1].participation.every(({ fits }) => fits === null));
  assert.deepEqual(choose([event("saturday-only")], [], { now: new Date("2026-12-13T23:59:00+09:00") }), []);
});

test("ranking prefers booking ease, strong appeal, interests, short runs, and stable ids", () => {
  const refs = (events) => choose(events).map(({ reference }) => reference);
  assert.deepEqual(refs([event("reserved", { reservation: "required", recommended_for_tags: ["space"] }), event("walk-in")]), ["walk-in", "reserved"]);
  assert.deepEqual(refs([event("experience", { recommended_for_tags: ["experience"] }), event("science", { recommended_for_tags: ["science"] })]), ["science", "experience"]);
  assert.deepEqual(refs([
    event("craft", { recommended_for_tags: ["craft"] }),
    event("space-long", { recommended_for_tags: ["space"], end_date: sunday }),
    event("space-z", { recommended_for_tags: ["space"] }),
    event("space-a", { recommended_for_tags: ["space"] }),
  ]), ["space-a", "space-z"]);
});

test("facility fallback checks area, closure and all siblings, and avoids duplicate venues", () => {
  const offered = [facility(1), facility(2, { closure_status: "temporarily_closed" }),
    facility(3, { target_age: "小学生以上" }), facility(4), facility(5), facility(6, { prefecture_id: "osaka" })];
  const events = [event("first", { venue_name: "施設1" }), event("same-venue", { venue_name: "施設 1" }), event("unknown", { age_label: "親子" })];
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
  assert.equal(needsSignupArea("2026-12-10T02:09:59Z", null), false);
  assert.equal(needsSignupArea("2026-12-10T02:10:00Z", null), true);
  assert.equal(needsSignupArea("invalid", null), false);
  assert.equal(signupAreaNext("/events?prefecture=tokyo#event-list-heading"), "/events?prefecture=tokyo#event-list-heading");
  assert.equal(signupAreaNext("//example.org"), "/mypage");
  assert.equal(signupAreaNext("/prefix/../auth/area?next=/auth/area"), "/mypage");
  assert.equal(signupAreaDestination("/events?q=foo"), "/auth/area?next=%2Fevents%3Fq%3Dfoo");
});
