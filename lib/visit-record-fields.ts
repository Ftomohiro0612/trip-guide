export type FamilyRevisit = "yes" | "conditional" | "once_enough" | "no";
export type ParentFatigue = "easy" | "normal" | "tired" | "exhausted";
export type Weather = "sunny" | "cloudy" | "rainy" | "snowy";
export type Crowding = "empty" | "normal" | "busy" | "very_busy";
export type Parking =
  | "car_easy"
  | "car_normal"
  | "car_trouble"
  | "train"
  | "bus"
  | "walk_bike";
export type TimeWasEnough = "enough" | "want_more" | "too_long";
export type FoodRating =
  | "no_meal"
  | "ate_inside"
  | "brought_food"
  | "ate_outside"
  | "had_trouble";
export type Expectation = "exceeded" | "met" | "below";
export type Satisfaction =
  | "loved"
  | "enjoyed"
  | "neutral"
  | "not_fit";

export const familyRevisitOptions: { value: FamilyRevisit; label: string }[] = [
  { value: "yes", label: "また行きたい" },
  { value: "conditional", label: "条件次第" },
  { value: "once_enough", label: "一度で十分" },
  { value: "no", label: "もう行かない" },
];

export const fatigueOptions: { value: ParentFatigue; label: string }[] = [
  { value: "easy", label: "楽だった" },
  { value: "normal", label: "普通" },
  { value: "tired", label: "少し疲れた" },
  { value: "exhausted", label: "かなり疲れた" },
];

export const satisfactionOptions: { value: Satisfaction; label: string }[] = [
  { value: "loved", label: "大満足" },
  { value: "enjoyed", label: "楽しんだ" },
  { value: "neutral", label: "普通" },
  { value: "not_fit", label: "合わなかった" },
];

export const expectationOptions: { value: Expectation; label: string }[] = [
  { value: "exceeded", label: "期待以上だった" },
  { value: "met", label: "期待どおり" },
  { value: "below", label: "期待以下" },
];

export const weatherOptions: { value: Weather; label: string }[] = [
  { value: "sunny", label: "☀️晴れ" },
  { value: "cloudy", label: "☁️くもり" },
  { value: "rainy", label: "🌧雨" },
  { value: "snowy", label: "❄️雪" },
];

export const crowdingOptions: { value: Crowding; label: string }[] = [
  { value: "empty", label: "空いていた" },
  { value: "normal", label: "ふつう" },
  { value: "busy", label: "混んでいた" },
  { value: "very_busy", label: "かなり混んでいた" },
];

export const parkingOptions: { value: Parking; label: string }[] = [
  { value: "car_easy", label: "車：駐車場に余裕あり" },
  { value: "car_normal", label: "車：駐車場ふつう" },
  { value: "car_trouble", label: "車：駐車場で困った" },
  { value: "train", label: "電車で行った" },
  { value: "bus", label: "バスで行った" },
  { value: "walk_bike", label: "徒歩・自転車で行った" },
];

export const durationOptions = [
  { value: "60", label: "〜1時間" },
  { value: "150", label: "2〜3時間" },
  { value: "270", label: "4〜5時間" },
  { value: "360", label: "6時間以上" },
];

export const timeWasEnoughOptions: { value: TimeWasEnough; label: string }[] = [
  { value: "enough", label: "十分だった" },
  { value: "want_more", label: "足りなかった" },
  { value: "too_long", label: "長かった" },
];

export const foodRatingOptions: { value: FoodRating; label: string }[] = [
  { value: "no_meal", label: "食事なし" },
  { value: "ate_inside", label: "施設内で食べた" },
  { value: "brought_food", label: "持参した" },
  { value: "ate_outside", label: "外で食べた" },
  { value: "had_trouble", label: "食事で困った" },
];


export type VisitDetailColumns = {
  family_revisit: FamilyRevisit | null;
  parent_fatigue: ParentFatigue | null;
  expectation_vs_reality: Expectation | null;
  weather: Weather | null;
  crowding: Crowding | null;
  parking: Parking | null;
  stay_duration_min: number | null;
  time_was_enough: TimeWasEnough | null;
  food_rating: FoodRating | null;
};

export function optionalVisitEvaluations(familyRevisit: FamilyRevisit | "", parentFatigue: ParentFatigue | "") {
  return { family_revisit: familyRevisit || null, parent_fatigue: parentFatigue || null };
}

export type ReactionTag = {
  id: string;
  label: string;
  tag_type: "interest" | "behavior";
};

export function isOtherReaction(tag: Pick<ReactionTag, "id" | "label">) {
  return tag.id === "other" || tag.label === "その他";
}

export function sortReactionTags<T extends Pick<ReactionTag, "id" | "label">>(tags: readonly T[]): T[] {
  return [...tags].sort((a, b) => Number(isOtherReaction(a)) - Number(isOtherReaction(b)));
}

export const INTEREST_OTHER = "interest-other";
