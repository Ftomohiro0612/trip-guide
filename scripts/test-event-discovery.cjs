/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");

require.extensions[".ts"] = (module, filename) => {
  const source = fs.readFileSync(filename, "utf8");
  const output = ts.transpileModule(source, {
    compilerOptions: {
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  module._compile(output, filename);
};

const {
  deriveEventDiscoveryType,
  normalizeEventSearchText,
  selectChildEventViews,
  selectSeasonalEventViews,
} = require("../lib/event-discovery.ts");
const { selectAreaEventPicks } = require("../lib/event-area-recommendations.ts");
const { selectSeasonalFacilities } = require("../lib/seasonal-facilities.ts");

test("child picks prefer Tier A, avoid seasonal overlap, facilities, and themes", () => {
  const views = [
    view("seasonal", 1, "tokyo", ["dinosaur", "exhibition"], "2026-10-17"),
    view("animal-a", 2, "chiba", ["animal_contact"], "2026-10-18"),
    view("animal-b", 3, "kanagawa", ["animal_feed"], "2026-10-19"),
    view("space", 4, "saitama", ["space", "science"], "2026-10-20"),
    view("craft", 5, "ibaraki", ["craft"], "2026-10-21"),
    view("same-facility", 1, "tokyo", ["character"], "2026-10-18"),
  ];
  const seasonal = selectSeasonalEventViews(views, "2026-10-14", 1);
  const selected = selectChildEventViews(
    views,
    "2026-10-14",
    new Set(seasonal.map((item) => item.event.id)),
  );
  assert.equal(selected.picks.length, 3);
  assert.equal(
    selected.picks.some((pick) => pick.view.event.id === seasonal[0].event.id),
    false,
  );
  assert.equal(
    selected.picks.some(
      (pick) => pick.view.event.facility_id === seasonal[0].event.facility_id,
    ),
    false,
  );
  assert.equal(
    new Set(selected.picks.map((pick) => pick.view.event.facility_id)).size,
    3,
  );
  assert.equal(new Set(selected.picks.map((pick) => pick.primaryTheme)).size, 3);
});

test("event type map and Japanese search normalization are deterministic", () => {
  assert.equal(
    deriveEventDiscoveryType({
      title: "親子秋祭り",
      summary: "屋台を楽しむ",
      tags: [],
      recommended_for_tags: ["experience"],
    }),
    "festival_seasonal",
  );
  assert.equal(normalizeEventSearchText("ＰＬＡＮＥＴＡＲＩＵＭ　カタカナ"), "planetarium かたかな");
});

test("seasonal facilities require an access-month statement", () => {
  const facilities = [
    facility(1, "10月〜12月 みかん狩り", "shizuoka", "fruit"),
    facility(2, "春の花を楽しめます", "tokyo", "park"),
    facility(3, "秋の紅葉を歩く", "nagano", "nature"),
  ];
  assert.deepEqual(
    selectSeasonalFacilities(facilities, "2026-10-14").map(
      (pick) => pick.facility.id,
    ),
    [1, 3],
  );
});

function view(id, facilityId, prefecture, recommendedTags, date) {
  return {
    event: {
      id,
      facility_id: facilityId,
      prefecture,
      title: id,
      summary: "",
      start_date: date,
      end_date: date,
      occurrence_dates: [],
      recommended_for_tags: recommendedTags,
      recommended_for_label: "親子向け",
      age_label: "小学生",
    },
    facilityName: `facility-${facilityId}`,
    venueName: `facility-${facilityId}`,
    prefectureLabel: prefecture,
    isThisWeekend: false,
    isThisMonth: true,
  };
}

function facility(id, description, prefectureId, categoryId) {
  return {
    id,
    description,
    prefecture_id: prefectureId,
    category_id: categoryId,
    signature_experiences: [],
    things_to_do: [],
  };
}

test("regional picks widen to three, preferring unrepresented facilities and themes", () => {
  const today = "2026-12-09";
  const views = [
    view("local", 1, "mie", ["science"], today),
    view("other-science", 2, "tokyo", ["space"], today),
    view("workshop", 3, "tokyo", ["craft"], today),
    view("animals", 4, "tokyo", ["animal_contact"], today),
    view("same-venue", 1, "mie", ["science"], today),
    view("expired", 5, "osaka", ["craft"], "2026-11-01"),
  ];
  const select = areas => selectAreaEventPicks(views, today, areas);
  assert.deepEqual(select(["osaka"]), select([]));
  const mixed = select(["mie"]);
  assert.equal(mixed.localCount, 1);
  assert.deepEqual(mixed.picks.map(p => p.view.event.id), ["local", "animals", "workshop"]);
  const local = select(["tokyo"]);
  assert.equal(local.localCount, 3);
  assert.ok(local.picks.every(p => p.view.event.prefecture === "tokyo"));
  assert.equal(select(["tokyo", "mie"]).localCount, 3);
});
