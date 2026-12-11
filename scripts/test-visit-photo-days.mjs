import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as days from "../lib/visit-photo-days.ts";
import { buildFrequentInterestTagsByChild } from "../lib/child-insights.ts";
import { recordInterestLabel } from "../lib/recommended-tags.ts";
import { optionalVisitEvaluations, sortReactionTags } from "../lib/visit-record-fields.ts";

const firstDay = "2026-12-09";
const secondDay = "2026-12-10";
const olderVisit = "00000000-0000-4000-8000-000000000001";
const sameDayVisit = "00000000-0000-4000-8000-000000000002";
const nextDayVisit = "00000000-0000-4000-8000-000000000003";
const photo = { id: "00000000-0000-4000-8000-000000000004", extension: "webp",
  width: 24, height: 24, bytes: 100, takenOn: firstDay, sortOrder: 0 };

test("EXIF times across Tokyo midnight group in capture order, regardless of selection order", () => {
  const photos = [
    ["last", "2026:12:09 15:03:01", "+00:00"],
    ["late", "2026:12:09 23:59:59", undefined],
    ["early", "2026:12:09 01:00:00", "+09:00"],
    ["midnight", "2026:12:09 15:00:00", "+00:00"],
    ["middle", "2026:12:09 10:00:00", "+09:00"],
  ].map(([id, date, offset]) => {
    const capture = days.photoCaptureTime(date, offset);
    return { id, takenOn: capture.date, captureTime: capture.time };
  });
  const groups = days.groupPhotosByDay(photos, secondDay);
  assert.deepEqual([...groups].map(([date, items]) => [date, items.map(({ id }) => id)]), [
    [firstDay, ["early", "middle", "late"]],
    [secondDay, ["midnight", "last"]],
  ]);
  const ids = groups.get(firstDay).map(({ id }) => id);
  assert.deepEqual(ids.slice(0, days.photoSlots(1)), ["early"]);
  const selected = ids.slice(0, days.photoSlots(0));
  assert.deepEqual(selected, ["early", "middle"]);
  assert.deepEqual(days.togglePhotoSelection(selected, "late", 2), ["early", "late"]);
  assert.deepEqual(days.togglePhotoSelection(selected, "early", 2), ["middle"]);
  assert.deepEqual(days.togglePhotoSelection([], "early", days.photoSlots(3)), []);
});

function actionsFixture() {
  const visits = new Map([[olderVisit, firstDay], [sameDayVisit, firstDay], [nextDayVisit, secondDay]]);
  const rows = [{ visit_id: olderVisit, user_id: "owner" }];
  const updates = [];
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: "owner" } } }) },
    from(table) {
      const filters = new Map();
      const exclusions = new Map();
      let update;
      const query = {
        select() { return query; },
        eq(key, value) { filters.set(key, value); return query; },
        neq(key, value) { exclusions.set(key, value); return query; },
        maybeSingle() {
          assert.equal(filters.get("user_id"), "owner");
          const date = visits.get(filters.get("id"));
          return { data: date ? { visited_on: date } : null };
        },
        insert(additions) { rows.push(...additions); return { error: null }; },
        update(fields) { update = fields; return query; },
        then(resolve, reject) {
          assert.equal(filters.get("user_id"), "owner");
          if (update) {
            updates.push(update);
            visits.set(filters.get("id"), update.visited_on);
          }
          const count = table === "visit_photos" ? rows.filter((row) =>
            row.user_id === filters.get("user_id") &&
            (!filters.has("visit_id") || filters.get("visit_id") === row.visit_id) &&
            (!filters.has("visits.visited_on") || filters.get("visits.visited_on") === visits.get(row.visit_id)) &&
            exclusions.get("visit_id") !== row.visit_id,
          ).length : null;
          return Promise.resolve({ count, error: null }).then(resolve, reject);
        },
      };
      return query;
    },
  };
  const source = readFileSync(new URL("../app/mypage/visits/photo-actions.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  new Function("require", "exports", compiled)((name) => {
    if (name === "@/lib/supabase/server") return { createClient: async () => client };
    if (name === "@/lib/visit-photo-days") return days;
    throw new Error(`Unexpected import: ${name}`);
  }, exports);
  return { ...exports, rows, updates };
}

test("server counts saved photos across visits and refuses a third; also refuses moving a photo onto a full date", async () => {
  const store = actionsFixture();
  assert.deepEqual(await store.loadDayPhotoSlots(firstDay), { slots: 1 });
  assert.deepEqual(await store.registerVisitPhotos(sameDayVisit, [photo]), { ok: true });
  assert.deepEqual(await store.loadDayPhotoSlots(firstDay), { slots: 0 });
  assert.deepEqual(await store.registerVisitPhotos(sameDayVisit, [photo]), { error: days.DAILY_PHOTO_LIMIT_MESSAGE });
  assert.deepEqual(await store.registerVisitPhotos(nextDayVisit, [photo]), { ok: true });
  assert.deepEqual(await store.updateVisitWithPhotoLimit(nextDayVisit, { visited_on: firstDay }),
    { error: days.DAILY_PHOTO_LIMIT_MESSAGE });
  assert.equal(store.rows.length, 3);
  assert.equal(store.updates.length, 0);
});

test("editing a memo accepts unanswered optional details and preserves them as NULL", async () => {
  const store = actionsFixture();
  const optionalFields = {
    ...optionalVisitEvaluations("", ""), expectation_vs_reality: null, weather: null, crowding: null,
    parking: null, stay_duration_min: null, time_was_enough: null, food_rating: null,
  };
  assert.deepEqual(await store.updateVisitWithPhotoLimit(olderVisit, {
    visited_on: firstDay, facility_slug: "park", facility_name: "Fixture", parent_memo: "Updated memo",
    ...optionalFields,
  }), { ok: true });
  assert.equal(store.updates[0].parent_memo, "Updated memo");
  for (const field of Object.keys(optionalFields)) assert.equal(store.updates[0][field], null);
  assert.deepEqual(optionalVisitEvaluations("yes", "normal"), { family_revisit: "yes", parent_fatigue: "normal" });
});

test("data-only interest tags are counted by their own IDs and accepted by weekend interests", () => {
  const sql = readFileSync(new URL("../supabase/migrations/022_add_interest_reaction_tags_202612.sql", import.meta.url), "utf8");
  const tags = Array.from(sql.matchAll(/\('([a-z_]+)', '([^']+)', '[a-z_]+', (\d+), 'interest'\)/g),
    ([, id, label, order]) => ({ id, label, sort_order: Number(order), tag_type: "interest" }));
  assert.deepEqual(tags.map(({ id }) => id), ["space", "games_shopping", "railway", "snow_play", "attraction"]);
  const rows = [firstDay, secondDay].map((visit_id) => ({
    child_id: "test-child", visit_id, satisfaction: "enjoyed",
    visit_child_tags: tags.map((tag) => ({ tag_id: tag.id, reaction_tags: tag })),
  }));
  const matching = buildFrequentInterestTagsByChild(rows).get("test-child");
  assert.equal(matching.length, 5);
  for (const { id, label, count } of matching) {
    assert.equal(count, 2);
    assert.equal(recordInterestLabel(id), label);
  }
  assert.equal(recordInterestLabel("unknown"), undefined);
  const other = { id: "other", label: "その他" };
  assert.deepEqual(sortReactionTags([other, ...tags]), [...tags, other]);
});
