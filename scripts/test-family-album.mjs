import assert from "node:assert/strict";
import test from "node:test";
import { buildFamilyAlbum, siblingContrast } from "../lib/family-album.ts";

let seq = 0;
function visit(overrides = {}) {
  seq += 1;
  return {
    id: `v${seq}`,
    facilitySlug: `place-${seq}`,
    facilityName: `場所${seq}`,
    placeLabel: null,
    visitedOn: "2026-05-01",
    visitedYear: null,
    visitedMonth: null,
    createdAt: `2026-05-01T00:00:0${seq % 10}Z`,
    parentMemo: null,
    familyRevisit: "yes",
    eventTitle: null,
    photoUrls: [],
    children: [],
    ...overrides,
  };
}
function child(childId, nickname, satisfaction, tags = [], diary = null) {
  return { childId, nickname, satisfaction, tags, diary };
}

const allText = (album) => JSON.stringify(album.pages);

test("no visits in the year produces no pages (caller shows an empty state)", () => {
  const album = buildFamilyAlbum({
    year: 2026,
    visits: [visit({ visitedOn: "2025-04-01" })],
  });
  assert.equal(album.pages.length, 0);
});

test("a single photo-less visit still makes a short, complete album", () => {
  const album = buildFamilyAlbum({ year: 2026, visits: [visit({ visitedOn: "2026-04-10" })] });
  const kinds = album.pages.map((page) => page.kind);
  assert.deepEqual(kinds, ["cover", "scene", "closing"]);
  assert.equal(album.pages[0].coverPhotoUrl, null);
  assert.equal(album.stats.outings, 1);
  assert.equal(album.stats.photos, 0);
  // no empty feature pages
  assert.ok(!kinds.includes("likes"));
  assert.ok(!kinds.includes("month"));
});

test("every visit of the year appears exactly once", () => {
  const visits = Array.from({ length: 23 }, (_, index) =>
    visit({ visitedOn: `2026-${String((index % 12) + 1).padStart(2, "0")}-0${(index % 9) + 1}` }),
  );
  const album = buildFamilyAlbum({ year: 2026, visits });
  const ids = album.pages.flatMap((page) =>
    page.kind === "scene"
      ? [page.scene.moment.visitId]
      : page.kind === "month"
        ? page.moments.map((moment) => moment.visitId)
        : [],
  );
  assert.equal(ids.length, 23);
  assert.equal(new Set(ids).size, 23);
});

test("sibling scene appears only when each child recorded a different tag", () => {
  const same = visit({
    children: [child("a", "ひなた", "loved", ["遊具"]), child("b", "そうた", "loved", ["遊具"])],
  });
  assert.equal(siblingContrast(same), null);
  const different = visit({
    children: [
      child("a", "ひなた", "loved", ["遊具", "砂場"]),
      child("b", "そうた", "enjoyed", ["遊具", "エサやり"]),
    ],
  });
  const rows = siblingContrast(different);
  assert.deepEqual(rows, [
    { nickname: "ひなた", tags: ["砂場", "遊具"] },
    { nickname: "そうた", tags: ["エサやり", "遊具"] },
  ]);
  const album = buildFamilyAlbum({ year: 2026, visits: [same, different] });
  const scene = album.pages.find((page) => page.kind === "scene" && page.scene.kind === "siblings");
  assert.ok(scene);
  assert.equal(scene.scene.fact, "ひなたは「砂場」「遊具」、そうたは「エサやり」「遊具」");
});

test("favorite place counts only that year's records and lists the dates", () => {
  const slug = "fav-park";
  const visits = [
    visit({ facilitySlug: slug, facilityName: "おきにいり公園", visitedOn: "2025-12-01" }),
    visit({ facilitySlug: slug, facilityName: "おきにいり公園", visitedOn: "2026-03-01" }),
    visit({ facilitySlug: slug, facilityName: "おきにいり公園", visitedOn: "2026-06-01", photoUrls: ["p.jpg"] }),
    visit({ facilitySlug: slug, facilityName: "おきにいり公園", visitedOn: "2026-09-01" }),
  ];
  const album = buildFamilyAlbum({ year: 2026, visits });
  const scene = album.pages.find((page) => page.kind === "scene" && page.scene.kind === "favorite");
  assert.ok(scene);
  assert.equal(scene.scene.fact, "2026年に3回、記録した場所");
  assert.deepEqual(scene.scene.revisitDates, ["3月1日", "6月1日", "9月1日"]);
  // hero is the richest (with photo)
  assert.equal(scene.scene.moment.dateLabel, "6月1日");
});

test("season first is not claimed when the place was recorded in an earlier year", () => {
  const visits = [
    visit({ facilitySlug: "old", visitedOn: "2025-05-01" }),
    visit({ facilitySlug: "old", visitedOn: "2026-04-01" }),
    visit({ facilitySlug: "new", visitedOn: "2026-04-20" }),
  ];
  const album = buildFamilyAlbum({ year: 2026, visits });
  const seasonScenes = album.pages.filter(
    (page) => page.kind === "scene" && page.scene.kind === "season_first",
  );
  assert.equal(seasonScenes.length, 1);
  assert.equal(seasonScenes[0].scene.moment.dateLabel, "4月20日");
  assert.equal(seasonScenes[0].scene.title, "春、はじめての場所");
});

test("month-precision visits are included and labelled by month only", () => {
  const album = buildFamilyAlbum({
    year: 2026,
    visits: [visit({ visitedOn: null, visitedYear: 2026, visitedMonth: 7 })],
  });
  const scene = album.pages.find((page) => page.kind === "scene");
  assert.equal(scene.scene.moment.dateLabel, "7月");
});

test("copy uses only recorded facts: memo and diary are quoted verbatim, no invented feelings", () => {
  const visits = [
    visit({
      parentMemo: "  ふたりで滑り台を20回  ",
      children: [child("a", "ひなた", "enjoyed", [], "たのしかった")],
    }),
    visit({ children: [child("a", "ひなた", "neutral", ["電車"])] }),
  ];
  const album = buildFamilyAlbum({ year: 2026, visits });
  const text = allText(album);
  assert.ok(text.includes("ふたりで滑り台を20回"));
  assert.ok(text.includes("たのしかった"));
  for (const invented of ["笑顔", "成長", "嬉しそう", "うれしそう", "夢中", "思い出に残る", "ずっと"]) {
    assert.ok(!text.includes(invented), `invented phrase: ${invented}`);
  }
});

test("likes page counts recorded tags per child and is omitted when nothing was recorded", () => {
  const visits = [
    visit({ children: [child("a", "ひなた", "loved", ["遊具"]), child("b", "そうた", "enjoyed", [])] }),
    visit({ children: [child("a", "ひなた", "enjoyed", ["遊具", "水遊び"])] }),
  ];
  const album = buildFamilyAlbum({ year: 2026, visits, childOrder: ["a", "b"] });
  const likes = album.pages.find((page) => page.kind === "likes");
  assert.deepEqual(likes.rows, [
    {
      nickname: "ひなた",
      outings: 2,
      lovedCount: 1,
      topTags: [
        { label: "遊具", count: 2 },
        { label: "水遊び", count: 1 },
      ],
    },
  ]);
  const none = buildFamilyAlbum({
    year: 2026,
    visits: [visit({ children: [child("b", "そうた", "enjoyed", [])] })],
  });
  assert.ok(!none.pages.some((page) => page.kind === "likes"));
});

test("scenes are capped and ordered chronologically", () => {
  const visits = Array.from({ length: 30 }, (_, index) =>
    visit({
      visitedOn: `2026-${String((index % 12) + 1).padStart(2, "0")}-15`,
      parentMemo: `メモ${index}`,
      photoUrls: index % 2 ? ["x.jpg"] : [],
    }),
  );
  const album = buildFamilyAlbum({ year: 2026, visits });
  const featured = album.pages.filter(
    (page) => page.kind === "scene" && page.scene.kind !== "photo_day",
  );
  assert.ok(featured.length <= 12);
  const months = album.pages
    .filter((page) => page.kind === "scene" || page.kind === "month")
    .map((page) => (page.kind === "scene" ? page.scene.moment.month : page.month));
  assert.deepEqual(months, [...months].sort((a, b) => a - b));
});

test("an all-loved day with photos becomes its own scene before season-first records", () => {
  const visits = [
    ...["2026-01-05", "2026-03-05", "2026-06-05", "2026-09-05", "2026-12-05"].map((day) =>
      visit({ visitedOn: day, children: [child("a", "ひなた", "neutral", [])] }),
    ),
    ...Array.from({ length: 8 }, (_, index) =>
      visit({ visitedOn: `2026-04-${10 + index}`, parentMemo: `メモ${index}` }),
    ),
    visit({
      id: "loved-photo",
      visitedOn: "2026-05-09",
      photoUrls: ["p.jpg"],
      children: [child("a", "ひなた", "loved", []), child("b", "そうた", "loved", [])],
    }),
  ];
  const album = buildFamilyAlbum({ year: 2026, visits });
  const scene = album.pages.find(
    (page) => page.kind === "scene" && page.scene.moment.visitId === "loved-photo",
  );
  assert.ok(scene, "loved photo day should be a scene");
  assert.equal(scene.scene.kind, "all_loved");
});

test("memo and diary scenes do not repeat a caption above the quote", () => {
  const album = buildFamilyAlbum({
    year: 2026,
    visits: [visit({ parentMemo: "遊具が多い" }), visit({ children: [child("a", "ひなた", "enjoyed", [], "たのしい")] })],
  });
  const scenes = album.pages.filter((page) => page.kind === "scene" && ["memo", "diary"].includes(page.scene.kind));
  assert.ok(scenes.length > 0);
  for (const page of scenes) assert.equal(page.scene.fact, "");
});

test("every photo day gets its own page; the month list keeps photo-less days", () => {
  const visits = [
    ...Array.from({ length: 6 }, (_, index) =>
      visit({ id: `photo-${index}`, visitedOn: `2026-05-${10 + index}`, photoUrls: [`p${index}.jpg`] }),
    ),
    visit({ id: "no-photo", visitedOn: "2026-05-20" }),
  ];
  const album = buildFamilyAlbum({ year: 2026, visits });
  const scenePhotoIds = album.pages
    .filter((page) => page.kind === "scene")
    .map((page) => page.scene.moment.visitId);
  for (let index = 0; index < 6; index += 1) assert.ok(scenePhotoIds.includes(`photo-${index}`));
  const listed = album.pages
    .filter((page) => page.kind === "month")
    .flatMap((page) => page.moments.map((moment) => moment.visitId));
  assert.ok(listed.every((id) => !id.startsWith("photo-")));
});
