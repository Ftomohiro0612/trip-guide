import type { AlbumVisitInput } from "@/lib/family-album";

// 体験確認用の架空の家族(ひなた・そうた)。実在の家族データではない。
// 写真はサイトに既にある施設・カテゴリ画像を使う。

type DemoChild = [id: string, name: string];
const HINATA: DemoChild = ["demo-hinata", "ひなた"];
const SOTA: DemoChild = ["demo-sota", "そうた"];

function kid(
  [childId, nickname]: DemoChild,
  satisfaction: string,
  tags: string[] = [],
  diary: string | null = null,
) {
  return { childId, nickname, satisfaction, tags, diary };
}

let seq = 0;
function demoVisit(
  visitedOn: string,
  facilityName: string,
  placeLabel: string,
  rest: Partial<AlbumVisitInput> = {},
): AlbumVisitInput {
  seq += 1;
  return {
    id: `demo-${seq}`,
    facilitySlug: rest.facilitySlug ?? `demo-place-${seq}`,
    facilityName,
    placeLabel,
    visitedOn,
    visitedYear: null,
    visitedMonth: null,
    createdAt: `${visitedOn}T12:00:00Z`,
    parentMemo: null,
    familyRevisit: "yes",
    eventTitle: null,
    photoUrls: [],
    children: [],
    ...rest,
  };
}

export function demoAlbumInput() {
  seq = 0;
  const kodomo = "demo-kodomonokuni";
  const visits: AlbumVisitInput[] = [
    demoVisit("2026-01-12", "山梨県立科学館", "山梨県甲府市", {
      photoUrls: ["/images/facilities/facility-136.jpg"],
      children: [kid(HINATA, "enjoyed", ["プラネタリウム"]), kid(SOTA, "neutral", [])],
    }),
    demoVisit("2026-03-21", "山梨県立愛宕山こどもの国", "山梨県甲府市", {
      facilitySlug: kodomo,
      photoUrls: [
        "/images/facilities/facility-121.jpg",
        "/images/categories/park.webp",
      ],
      parentMemo: "そうたが初めてひとりで長いすべり台を下りた。",
      children: [kid(HINATA, "loved", ["遊具"]), kid(SOTA, "loved", ["すべり台"])],
    }),
    demoVisit("2026-04-29", "江戸川区自然動物園", "東京都江戸川区", {
      photoUrls: ["/images/facilities/facility-233.jpg", "/images/categories/zoo.webp"],
      children: [
        kid(HINATA, "loved", ["ふれあい", "エサやり"]),
        kid(SOTA, "enjoyed", ["ポニー"]),
      ],
    }),
    demoVisit("2026-05-05", "山梨県立愛宕山こどもの国", "山梨県甲府市", {
      facilitySlug: kodomo,
      children: [kid(HINATA, "enjoyed", ["遊具"]), kid(SOTA, "loved", ["すべり台"])],
    }),
    demoVisit("2026-06-14", "近所の図書館", "", {
      familyRevisit: "yes",
      children: [kid(HINATA, "enjoyed", ["絵本"]), kid(SOTA, "neutral", [])],
    }),
    demoVisit("2026-07-26", "八ヶ岳自然文化園", "長野県諏訪郡原村", {
      photoUrls: ["/images/facilities/facility-171.jpg", "/images/categories/nature-park.webp"],
      eventTitle: "夏休み 星空観察会",
      children: [
        kid(HINATA, "loved", ["星", "虫とり"], "ながれぼしを2こみた"),
        kid(SOTA, "enjoyed", ["虫とり"]),
      ],
    }),
    demoVisit("2026-08-11", "サンシャイン水族館", "東京都豊島区", {
      photoUrls: ["/images/facilities/facility-224.jpg"],
      familyRevisit: "conditional",
      parentMemo: "お盆休みで混んでいた。ペンギンの前から30分動かなかった。",
      children: [kid(HINATA, "enjoyed", ["ペンギン"]), kid(SOTA, "enjoyed", ["ペンギン"])],
    }),
    demoVisit("2026-09-20", "山梨県立愛宕山こどもの国", "山梨県甲府市", {
      facilitySlug: kodomo,
      photoUrls: ["/images/categories/athletic.webp"],
      children: [kid(HINATA, "loved", ["アスレチック"]), kid(SOTA, "enjoyed", ["すべり台"])],
    }),
    demoVisit("2026-10-18", "いちご狩り農園(サンプル)", "山梨県笛吹市", {
      familyRevisit: "once_enough",
      children: [kid(HINATA, "neutral", []), kid(SOTA, "not_fit", [])],
    }),
    demoVisit("2026-11-23", "金岡公園", "大阪府堺市", {
      photoUrls: ["/images/facilities/facility-1413.jpg"],
      children: [
        kid(HINATA, "loved", ["アスレチック", "どんぐり"]),
        kid(SOTA, "loved", ["どんぐり"]),
      ],
    }),
  ];
  return {
    year: 2026,
    visits,
    childOrder: [HINATA[0], SOTA[0]],
  };
}
