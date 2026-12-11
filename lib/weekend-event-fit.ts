import { CHILD_EVENT_APPEAL_TIERS } from "./event-discovery";
import type { EventItem } from "./events";

const CHILD = /親子|おやこ|子ども|こども|子供|キッズ|幼児|小学生|未就学児|\d{1,2}歳(?:から|以上|以下|まで|[〜~-])/u;
const CHILD_DESIGN = /(?:子ども|こども|子供|キッズ|幼児|小学生|未就学児)(?:たち)?(?:向け|のため|対象)|(?:子ども|こども|子供|キッズ|親子|おやこ)(?:教室|フェス|イベント|ワークショップ|コンサート|劇場)/u;
const ACCESS_ONLY = /(?:子ども|こども|子供)から大人まで|(?:親子|家族)で(?:も)?(?:鑑賞|観覧|見学)(?:可能|可|できる)|(?:子ども|こども|子供)・家族向け。細かな対象年齢は公式に記載なし/gu;
const PASSIVE = /展示|展覧会|作品展|原画展|写真展|企画展|特別展|美術展|名工|発表会|実演|鑑賞|講演|講座|トーク|式典|セレモニー|マーケット|マルシェ|フリマ|(?:ショー|公演)/u;
const ACTIVITY_DAYS_UNSPECIFIED = /一部の日程|一部日程|日程限定|別日程|別日開催/u;

const ACTIVITIES = [
  ["craft_kit", "工作キットで作れる", /工作キット.{0,20}(?:購入|制作|作る|作れ)/u],
  ["drawing", "お絵かきができる", /お[絵え][描か]き|絵を描(?:く|いて)/u],
  ["coloring", "ぬりえができる", /ぬりえ(?:コーナー|コンテスト|体験)|色塗りを楽し/u],
  ["craft", "工作ができる", /工作(?:教室|体験|する|つくり|を楽し)|実験と工作|ものづくり(?:教室|体験|ワークショップ)|(?:工作|制作|製作|手作り)(?:が|を)?(?:できる|体験)|(?:作り|づくり)体験/u],
  ["science", "実験ができる", /(?:みんな|親子|おやこ|子ども)で実験|実験(?:を体験|体験|に挑戦|をして|してみ)|実験教室/u],
  ["sky", "星空を観察できる", /星空(?:を|の)観察|流星(?:群)?を(?:観察|探)|星空観察/u],
  ["puzzle", "謎解きができる", /謎解き|なぞとき/u],
  ["workshop", "ワークショップ", /ワークショップ(?!ルーム|室|参加者|の作品)/u],
  ["experience", "体験できる", /体験(?:教室|会|イベント|プログラム|する|ができる|できます)|を体験/u],
] as const;

const PLAY_TAGS: readonly string[] = [
  "animal_contact", "animal_feed", "water_play", "pool", "playground", "slide", "athletic", "running",
];
const MAKING_ACTIVITIES: readonly string[] = ["craft", "craft_kit", "drawing", "coloring"];
const THEME_TAGS: readonly string[] = [
  ...CHILD_EVENT_APPEAL_TIERS.tierA, ...CHILD_EVENT_APPEAL_TIERS.tierB,
];

export function weekendEventFit(event: Pick<EventItem, "title" | "summary" | "age_label" | "recommended_for_tags">) {
  const ageLabel = event.age_label?.normalize("NFKC").trim() ?? "";
  const content = [event.title, event.summary].filter(Boolean).join("。").normalize("NFKC");
  // A programme can run all weekend while a hands-on activity has its own dates.
  const weekendSentences = content.split(/[。！!？?]/u).filter((sentence) => !ACTIVITY_DAYS_UNSPECIFIED.test(sentence));
  const childText = [ageLabel, ...weekendSentences].join("。").replace(ACCESS_ONLY, "");
  const activitySentences = weekendSentences.filter((sentence) =>
    !/(?:ワークショップ|体験)(?:の)?(?:参加者|作品).*展示|会場[:：]|実演のみ|見学のみ/u.test(sentence));
  const activity = ACTIVITIES.find(([, , pattern]) => activitySentences.some((sentence) =>
    pattern.test(sentence) &&
    !/体験(?:は|の|が)?(?:できません|ありません|なし|不可|終了|中止)|ワークショップ(?:は|を)?(?:開催しません|中止|終了)/u.test(sentence),
  ));
  const passive = !activity && PASSIVE.test(content);
  const aimedAtChildren = CHILD_DESIGN.test(childText) ||
    (!passive && (CHILD.test(childText) || /子ども・家族向け/u.test(ageLabel)));
  const recommendedTags: readonly string[] = event.recommended_for_tags;
  const tags = THEME_TAGS.filter((tag) => recommendedTags.includes(tag) &&
    (tag !== "craft" || (activity && MAKING_ACTIVITIES.includes(activity[0]))) &&
    (!passive || !PLAY_TAGS.includes(tag)));
  const childPlay = !passive && tags.some((tag) => PLAY_TAGS.includes(tag));
  const parentChild = /(?:親子|おやこ)(?:で|向け|体験|ワークショップ|・|。|$)/u.test(childText);
  const target = aimedAtChildren && activity ? 3 : aimedAtChildren || activity || childPlay ? 2 : 0;

  return {
    target,
    reason: aimedAtChildren && activity && parentChild ? "親子で体験"
      : aimedAtChildren ? parentChild ? "親子向け" : "子ども向け" : null,
    activity: activity ? { key: activity[0], label: activity[1] } : null,
    tags,
  };
}

export function weekendYoungestAgeReason(label: string | null): string | null {
  const ageLabel = label?.normalize("NFKC").trim() ?? "";
  const from = /^(\d{1,2})(?:歳(?:以上|から)|歳?[〜~–-]\d{1,2}歳|歳[〜~–-](?:中学生|小学生))$/u.exec(ageLabel);
  if (from) return from[1] + "歳から参加できる";
  if (/^未就学児(?:[〜~–-]|から)大人/u.test(ageLabel)) {
    return /保護者同伴/u.test(ageLabel) ? "未就学児も保護者同伴で参加できる" : "未就学児も参加できる";
  }
  if (/^(未就学児|小学生|小学生以下|\d{1,2}歳(?:以下|未満|まで)?)$/u.test(ageLabel)) {
    return "対象年齢に合う（" + ageLabel + "）";
  }
  return null;
}
