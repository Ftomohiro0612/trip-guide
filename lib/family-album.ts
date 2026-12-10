// 「わが家のおでかけアルバム」の構成ロジック。
//
// 方針:
// - 文言は記録から機械的に言える事実だけにする(親が書いていない感想、
//   子どもの気持ち・成長は作らない)。親メモ・子どもの日記は原文のまま引用する。
// - 写真が無い訪問、記録が数件しかない家族でも、その家族にある材料だけで
//   ページを組む(空の特集ページは作らない)。
// - このファイルは純粋関数のみ(Supabase や @/ への依存なし)。node --test で検証する。

export type AlbumChildInput = {
  childId: string;
  nickname: string;
  satisfaction: string | null;
  tags: string[];
  diary: string | null;
};

export type AlbumVisitInput = {
  id: string;
  facilitySlug: string;
  facilityName: string;
  placeLabel: string | null;
  visitedOn: string | null;
  visitedYear: number | null;
  visitedMonth: number | null;
  createdAt: string | null;
  parentMemo: string | null;
  familyRevisit: string | null;
  eventTitle: string | null;
  photoUrls: string[];
  children: AlbumChildInput[];
};

/** 「はじめての記録」判定に使う、年をまたいだ軽量な訪問履歴 */
export type AlbumHistoryInput = {
  id: string;
  facilitySlug: string;
  sortKey: string | null;
};

export type AlbumChildReaction = {
  nickname: string;
  satisfaction: string | null;
  tags: string[];
};

export type AlbumMoment = {
  visitId: string;
  facilityName: string;
  placeLabel: string | null;
  dateLabel: string;
  month: number;
  photoUrls: string[];
  parentMemo: string | null;
  diaries: { nickname: string; text: string }[];
  reactions: AlbumChildReaction[];
  eventTitle: string | null;
  revisitLabel: string | null;
};

export type AlbumSceneKind =
  | "year_first"
  | "season_first"
  | "favorite"
  | "siblings"
  | "all_loved"
  | "diary"
  | "memo"
  | "event"
  | "year_last"
  | "photo_day";

export type AlbumScene = {
  kind: AlbumSceneKind;
  /** 見出し(例: 「春、はじめての場所」) */
  title: string;
  /** 記録から機械的に言える事実の一言 */
  fact: string;
  moment: AlbumMoment;
  /** お気に入り: その年の訪問日一覧 */
  revisitDates?: string[];
  /** きょうだい: 子どもごとの記録タグ */
  siblingRows?: { nickname: string; tags: string[] }[];
};

export type AlbumLikesRow = {
  nickname: string;
  outings: number;
  lovedCount: number;
  topTags: { label: string; count: number }[];
};

export type AlbumStats = {
  outings: number;
  places: number;
  photos: number;
  activeMonths: number;
  busiestMonth: { month: number; count: number } | null;
  firstDateLabel: string | null;
  lastDateLabel: string | null;
};

export type AlbumPage =
  | {
      kind: "cover";
      key: string;
      year: number;
      coverPhotoUrl: string | null;
      childNames: string[];
      stats: AlbumStats;
    }
  | { kind: "scene"; key: string; scene: AlbumScene }
  | { kind: "month"; key: string; month: number; moments: AlbumMoment[] }
  | { kind: "likes"; key: string; rows: AlbumLikesRow[] }
  | { kind: "closing"; key: string; year: number; stats: AlbumStats };

export type FamilyAlbum = {
  year: number;
  pages: AlbumPage[];
  stats: AlbumStats;
};

export const satisfactionText: Record<string, string> = {
  loved: "大満足",
  enjoyed: "楽しんだ",
  neutral: "普通",
  not_fit: "合わなかった",
  could_not_join: "参加できず",
};

const revisitText: Record<string, string> = {
  yes: "また行きたい",
  conditional: "条件次第",
  once_enough: "一度で十分",
  no: "もう行かない",
};

const SEASONS: { name: string; months: number[] }[] = [
  { name: "冬", months: [1, 2] },
  { name: "春", months: [3, 4, 5] },
  { name: "夏", months: [6, 7, 8] },
  { name: "秋", months: [9, 10, 11] },
  { name: "冬", months: [12] },
];

const MAX_SCENES = 12;
const MONTH_PAGE_SIZE = 4;
/** きょうだいの違いを書くときに使わない、中身の分からないタグ */
const NON_SPECIFIC_TAGS = new Set(["その他"]);

function cleanText(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** 訪問の年・月・日を返す。日付が無く年月も無い訪問は null */
export function visitDateParts(
  visit: Pick<AlbumVisitInput, "visitedOn" | "visitedYear" | "visitedMonth">,
): { year: number; month: number | null; day: number | null } | null {
  if (visit.visitedOn) {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(visit.visitedOn);
    if (match) {
      return {
        year: Number(match[1]),
        month: Number(match[2]),
        day: Number(match[3]),
      };
    }
  }
  if (visit.visitedYear) {
    return {
      year: visit.visitedYear,
      month: visit.visitedMonth ?? null,
      day: null,
    };
  }
  return null;
}

/** 並び替え用キー(YYYY-MM-DD。月・日が不明なら末尾扱いにならないよう 00 を使う) */
export function visitSortKey(
  visit: Pick<AlbumVisitInput, "visitedOn" | "visitedYear" | "visitedMonth">,
): string | null {
  const parts = visitDateParts(visit);
  if (!parts) return null;
  const mm = String(parts.month ?? 0).padStart(2, "0");
  const dd = String(parts.day ?? 0).padStart(2, "0");
  return `${parts.year}-${mm}-${dd}`;
}

function dateLabelOf(visit: AlbumVisitInput): string {
  const parts = visitDateParts(visit);
  if (!parts) return "日付未設定";
  if (parts.month && parts.day) return `${parts.month}月${parts.day}日`;
  if (parts.month) return `${parts.month}月`;
  return `${parts.year}年`;
}

function toMoment(visit: AlbumVisitInput): AlbumMoment {
  const parts = visitDateParts(visit);
  const revisit = visit.familyRevisit ? revisitText[visit.familyRevisit] : null;
  return {
    visitId: visit.id,
    facilityName: visit.facilityName,
    placeLabel: visit.placeLabel,
    dateLabel: dateLabelOf(visit),
    month: parts?.month ?? 0,
    photoUrls: visit.photoUrls,
    parentMemo: cleanText(visit.parentMemo),
    diaries: visit.children
      .map((child) => ({ nickname: child.nickname, text: cleanText(child.diary) }))
      .filter((row): row is { nickname: string; text: string } => Boolean(row.text)),
    reactions: visit.children.map((child) => ({
      nickname: child.nickname,
      satisfaction: child.satisfaction
        ? satisfactionText[child.satisfaction] ?? null
        : null,
      tags: Array.from(new Set(child.tags)),
    })),
    eventTitle: cleanText(visit.eventTitle),
    revisitLabel: revisit ?? null,
  };
}

/** 記録の「材料の多さ」。同じ条件の候補から1件選ぶときに使う */
function richness(visit: AlbumVisitInput): number {
  let score = 0;
  if (visit.photoUrls.length > 0) score += 4;
  if (cleanText(visit.parentMemo)) score += 2;
  if (visit.children.some((child) => cleanText(child.diary))) score += 2;
  if (visit.children.some((child) => child.tags.length > 0)) score += 1;
  return score;
}

function quoted(values: string[]): string {
  return values.map((value) => `「${value}」`).join("");
}

/** きょうだいが同じ訪問で別々のタグを記録しているか(各自に相手に無いタグがある) */
export function siblingContrast(
  visit: AlbumVisitInput,
): { nickname: string; tags: string[] }[] | null {
  const specificTags = (child: AlbumChildInput) =>
    Array.from(new Set(child.tags.filter((tag) => !NON_SPECIFIC_TAGS.has(tag))));
  const tagged = visit.children
    .map((child) => ({ nickname: child.nickname, tags: specificTags(child) }))
    .filter((child) => child.tags.length > 0);
  if (tagged.length < 2) return null;
  const rows = tagged.map((child) => {
    const others = new Set(
      tagged.filter((other) => other !== child).flatMap((other) => other.tags),
    );
    return {
      nickname: child.nickname,
      tags: child.tags,
      own: child.tags.filter((tag) => !others.has(tag)),
    };
  });
  if (rows.filter((row) => row.own.length > 0).length < 2) return null;
  return rows.map((row) => ({
    nickname: row.nickname,
    // 相手と違うタグを先に並べる
    tags: [...row.own, ...row.tags.filter((tag) => !row.own.includes(tag))],
  }));
}

function computeStats(visits: AlbumVisitInput[]): AlbumStats {
  const monthCounts = new Map<number, number>();
  for (const visit of visits) {
    const month = visitDateParts(visit)?.month;
    if (month) monthCounts.set(month, (monthCounts.get(month) ?? 0) + 1);
  }
  let busiest: { month: number; count: number } | null = null;
  for (const [month, count] of monthCounts) {
    if (!busiest || count > busiest.count) busiest = { month, count };
  }
  // 1か月に1回ずつしかない場合は「いちばん多い月」を出さない
  if (busiest && busiest.count < 2) busiest = null;
  const sorted = [...visits];
  return {
    outings: visits.length,
    places: new Set(visits.map((visit) => visit.facilitySlug || visit.facilityName)).size,
    photos: visits.reduce((sum, visit) => sum + visit.photoUrls.length, 0),
    activeMonths: monthCounts.size,
    busiestMonth: busiest,
    firstDateLabel: sorted[0] ? dateLabelOf(sorted[0]) : null,
    lastDateLabel: sorted.at(-1) ? dateLabelOf(sorted.at(-1)!) : null,
  };
}

function computeLikes(visits: AlbumVisitInput[], childOrder: string[]): AlbumLikesRow[] {
  const byChild = new Map<
    string,
    { nickname: string; outings: number; loved: number; tags: Map<string, number> }
  >();
  for (const visit of visits) {
    for (const child of visit.children) {
      const row = byChild.get(child.childId) ?? {
        nickname: child.nickname,
        outings: 0,
        loved: 0,
        tags: new Map<string, number>(),
      };
      row.outings += 1;
      if (child.satisfaction === "loved") row.loved += 1;
      for (const tag of new Set(child.tags)) {
        row.tags.set(tag, (row.tags.get(tag) ?? 0) + 1);
      }
      byChild.set(child.childId, row);
    }
  }
  const orderIndex = (id: string) => {
    const index = childOrder.indexOf(id);
    return index === -1 ? Number.MAX_SAFE_INTEGER : index;
  };
  return Array.from(byChild.entries())
    .sort(([a], [b]) => orderIndex(a) - orderIndex(b))
    .map(([, row]) => ({
      nickname: row.nickname,
      outings: row.outings,
      lovedCount: row.loved,
      topTags: Array.from(row.tags.entries())
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ja"))
        .slice(0, 3)
        .map(([label, count]) => ({ label, count })),
    }))
    // タグも「大満足」も無い子は、このページに載せる事実が無い
    .filter((row) => row.topTags.length > 0 || row.lovedCount > 0);
}

export function buildFamilyAlbum({
  year,
  visits,
  history,
  childOrder = [],
}: {
  year: number;
  /** 本人の公開済み訪問(どの年でもよい。対象年だけ使う) */
  visits: AlbumVisitInput[];
  /** 本人の全訪問(はじめての記録の判定用)。省略時は visits を使う */
  history?: AlbumHistoryInput[];
  /** 子どもの表示順(children.sort_order 順の id) */
  childOrder?: string[];
}): FamilyAlbum {
  const yearVisits = visits
    .filter((visit) => visitDateParts(visit)?.year === year)
    .sort((a, b) => {
      const keyA = visitSortKey(a) ?? "";
      const keyB = visitSortKey(b) ?? "";
      if (keyA !== keyB) return keyA < keyB ? -1 : 1;
      return (a.createdAt ?? "").localeCompare(b.createdAt ?? "");
    });

  const stats = computeStats(yearVisits);
  if (yearVisits.length === 0) {
    return { year, pages: [], stats };
  }

  const used = new Set<string>();
  const scenes: AlbumScene[] = [];
  // 1ページを使う場面は写真のある日だけ(写真のない日は月ごとの一覧へ)
  const photoVisits = yearVisits.filter((visit) => visit.photoUrls.length > 0);
  const pick = (scene: AlbumScene) => {
    if (scene.moment.photoUrls.length === 0) return false;
    if (scenes.length >= MAX_SCENES) return false;
    if (used.has(scene.moment.visitId)) return false;
    used.add(scene.moment.visitId);
    scenes.push(scene);
    return true;
  };
  const byRichness = (list: AlbumVisitInput[]) =>
    [...list].sort((a, b) => richness(b) - richness(a));

  // 1. きょうだいが同じ場所で別々のものを楽しんだ日
  const siblingCandidates = byRichness(
    photoVisits.filter((visit) => siblingContrast(visit) !== null),
  ).slice(0, 2);
  for (const visit of siblingCandidates) {
    const rows = siblingContrast(visit)!;
    pick({
      kind: "siblings",
      title: rows.length === 2 ? "同じ場所で、ふたりの反応" : "同じ場所で、それぞれの反応",
      fact: rows
        .map((row) => `${row.nickname}は${quoted(row.tags.slice(0, 2))}`)
        .join("、"),
      moment: toMoment(visit),
      siblingRows: rows,
    });
  }

  // 2. 何度も戻ったお気に入り(その年に2回以上記録した場所)
  const bySlug = new Map<string, AlbumVisitInput[]>();
  for (const visit of yearVisits) {
    const key = visit.facilitySlug || visit.facilityName;
    bySlug.set(key, [...(bySlug.get(key) ?? []), visit]);
  }
  const favorites = Array.from(bySlug.values())
    .filter((list) => list.length >= 2)
    .sort(
      (a, b) =>
        b.length - a.length ||
        Math.max(...b.map(richness)) - Math.max(...a.map(richness)),
    )
    .slice(0, 2);
  for (const list of favorites) {
    const hero = byRichness(
      list.filter((visit) => !used.has(visit.id) && visit.photoUrls.length > 0),
    )[0];
    if (!hero) continue;
    const moment = toMoment(hero);
    // 同じ場所の写真をまとめて見せる(最大3枚)
    const photoUrls = Array.from(
      new Set([...hero.photoUrls, ...list.flatMap((visit) => visit.photoUrls)]),
    ).slice(0, 3);
    pick({
      kind: "favorite",
      title: "何度も戻ったお気に入り",
      fact: `${year}年に${list.length}回、記録した場所`,
      moment: { ...moment, photoUrls },
      revisitDates: list.map((visit) => dateLabelOf(visit)),
    });
  }

  // 3. みんな「大満足」の日(写真のある日を優先。季節の最初の記録より先に採る)
  const lovedCandidates = byRichness(
    photoVisits.filter(
      (visit) =>
        !used.has(visit.id) &&
        visit.children.length > 0 &&
        visit.children.every((child) => child.satisfaction === "loved"),
    ),
  ).slice(0, 4);
  for (const visit of lovedCandidates) {
    const names = visit.children.map((child) => child.nickname);
    pick({
      kind: "all_loved",
      title: names.length > 1 ? "みんな「大満足」の日" : `${names[0]}が「大満足」の日`,
      fact:
        names.length > 1
          ? `${names.join("・")}、全員の記録が「大満足」`
          : `${names[0]}の記録は「大満足」`,
      moment: toMoment(visit),
    });
  }

  // 4. 季節ごとの「はじめての場所」(年をまたいでも最初の記録である場所)
  const historyRows: AlbumHistoryInput[] =
    history ??
    visits.map((visit) => ({
      id: visit.id,
      facilitySlug: visit.facilitySlug,
      sortKey: visitSortKey(visit),
    }));
  const firstKeyBySlug = new Map<string, { key: string; id: string }>();
  for (const row of historyRows) {
    if (!row.sortKey || !row.facilitySlug) continue;
    const current = firstKeyBySlug.get(row.facilitySlug);
    if (!current || row.sortKey < current.key) {
      firstKeyBySlug.set(row.facilitySlug, { key: row.sortKey, id: row.id });
    }
  }
  const isFirstRecord = (visit: AlbumVisitInput) =>
    firstKeyBySlug.get(visit.facilitySlug)?.id === visit.id;
  const seasonScenes: AlbumScene[] = [];
  for (const season of SEASONS) {
    const candidate = photoVisits.find((visit) => {
      const month = visitDateParts(visit)?.month;
      return (
        month !== null &&
        month !== undefined &&
        season.months.includes(month) &&
        !used.has(visit.id) &&
        isFirstRecord(visit)
      );
    });
    if (!candidate) continue;
    seasonScenes.push({
      kind: "season_first",
      title: `${season.name}、はじめての場所`,
      fact: "メモリップに残した、この場所の最初の記録",
      moment: toMoment(candidate),
    });
  }
  // 材料の多い季節から採用する(上限に達したときに写真のある季節が残るように)
  for (const scene of [...seasonScenes].sort(
    (a, b) =>
      richness(yearVisits.find((v) => v.id === b.moment.visitId)!) -
      richness(yearVisits.find((v) => v.id === a.moment.visitId)!),
  )) {
    pick(scene);
  }

  // 5. 子どもの日記(原文のまま)
  const diaryCandidates = byRichness(
    photoVisits.filter(
      (visit) => !used.has(visit.id) && visit.children.some((child) => cleanText(child.diary)),
    ),
  ).slice(0, 2);
  for (const visit of diaryCandidates) {
    const writer = visit.children.find((child) => cleanText(child.diary))!;
    pick({
      kind: "diary",
      title: `${writer.nickname}の日記から`,
      // 日記そのものを下に引用するので、見出しの一言は重ねない
      fact: "",
      moment: toMoment(visit),
    });
  }

  // 6. イベントに出かけた日
  const eventVisit = byRichness(
    photoVisits.filter((visit) => !used.has(visit.id) && cleanText(visit.eventTitle)),
  )[0];
  if (eventVisit) {
    pick({
      kind: "event",
      title: "イベントに出かけた日",
      fact: `「${cleanText(eventVisit.eventTitle)}」に参加した記録`,
      moment: toMoment(eventVisit),
    });
  }

  // 7. 親のひとこと(原文のまま)
  const memoCandidates = byRichness(
    photoVisits.filter((visit) => !used.has(visit.id) && cleanText(visit.parentMemo)),
  ).slice(0, 2);
  for (const visit of memoCandidates) {
    pick({
      kind: "memo",
      title: "あの日のひとこと",
      fact: "",
      moment: toMoment(visit),
    });
  }

  // 8. この年はじめて / さいごの記録(未使用なら)
  const firstVisit = yearVisits[0];
  if (!used.has(firstVisit.id)) {
    pick({
      kind: "year_first",
      title: `${year}年、最初のおでかけ`,
      fact: `${year}年の記録はここから`,
      moment: toMoment(firstVisit),
    });
  }
  const lastVisit = yearVisits.at(-1)!;
  if (yearVisits.length > 1 && !used.has(lastVisit.id)) {
    pick({
      kind: "year_last",
      title: `${year}年、いちばん新しい記録`,
      fact: `${year}年${yearVisits.length}回目の記録`,
      moment: toMoment(lastVisit),
    });
  }

  const selectionOrder = [...scenes];

  // 特集に入らなかった写真のある日も、年の前半・後半を問わず全部1日1ページにする
  const photoDays = photoVisits.filter((visit) => !used.has(visit.id));
  for (const visit of photoDays) {
    const moment = toMoment(visit);
    used.add(visit.id);
    scenes.push({
      kind: "photo_day",
      title: `${moment.month > 0 ? `${moment.month}月` : `${year}年`}のおでかけ`,
      fact: "",
      moment,
    });
  }
  // 場面は時系列(1年をめくる順)に並べる
  const visitOrder = new Map(yearVisits.map((visit, index) => [visit.id, index]));
  scenes.sort(
    (a, b) =>
      (visitOrder.get(a.moment.visitId) ?? 0) - (visitOrder.get(b.moment.visitId) ?? 0),
  );

  // 残り(写真のない日)は、月ごとのページにまとめて全件載せる
  const rest = yearVisits.filter((visit) => !used.has(visit.id));
  const restByMonth = new Map<number, AlbumMoment[]>();
  for (const visit of rest) {
    const moment = toMoment(visit);
    restByMonth.set(moment.month, [...(restByMonth.get(moment.month) ?? []), moment]);
  }

  // 場面と月ページを時系列で組み合わせる
  type Slot = { sortMonth: number; order: number; page: AlbumPage };
  const slots: Slot[] = [];
  scenes.forEach((scene, index) => {
    slots.push({
      sortMonth: scene.moment.month,
      order: visitOrder.get(scene.moment.visitId) ?? index,
      page: { kind: "scene", key: `scene-${scene.moment.visitId}`, scene },
    });
  });
  for (const [month, moments] of restByMonth) {
    for (let start = 0; start < moments.length; start += MONTH_PAGE_SIZE) {
      const chunk = moments.slice(start, start + MONTH_PAGE_SIZE);
      slots.push({
        sortMonth: month,
        // 同じ月の場面ページのあとに置く
        order: (visitOrder.get(chunk[0].visitId) ?? 0) + 0.5,
        page: { kind: "month", key: `month-${month}-${start}`, month, moments: chunk },
      });
    }
  }
  slots.sort((a, b) => a.sortMonth - b.sortMonth || a.order - b.order);

  const childNames = Array.from(
    new Map(
      yearVisits
        .flatMap((visit) => visit.children)
        .map((child) => [child.childId, child.nickname] as const),
    ).entries(),
  )
    .sort(([a], [b]) => {
      const ia = childOrder.indexOf(a);
      const ib = childOrder.indexOf(b);
      return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    })
    .map(([, name]) => name);

  // 表紙は、採用順(きょうだい→お気に入り→…)で最初に写真がある場面
  const coverVisit = selectionOrder
    .map((scene) => scene.moment)
    .concat(yearVisits.map(toMoment))
    .find((moment) => moment.photoUrls.length > 0);

  const pages: AlbumPage[] = [
    {
      kind: "cover",
      key: "cover",
      year,
      coverPhotoUrl: coverVisit?.photoUrls[0] ?? null,
      childNames,
      stats,
    },
    ...slots.map((slot) => slot.page),
  ];
  const likes = computeLikes(yearVisits, childOrder);
  if (likes.length > 0) {
    pages.push({ kind: "likes", key: "likes", rows: likes });
  }
  pages.push({ kind: "closing", key: "closing", year, stats });

  return { year, pages, stats };
}
