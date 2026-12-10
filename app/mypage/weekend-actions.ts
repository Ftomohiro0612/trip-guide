"use server";

import { prefectures } from "@/lib/facilities";
import { RECOMMENDED_FOR_TAG_META } from "@/lib/recommended-tags";
import { createClient } from "@/lib/supabase/server";
import { parseWeekendConditions } from "@/lib/weekend-conditions";
import { buildWeekendProposal, weekendPlaces } from "@/lib/weekend-server";
import type { WeekendProposal } from "@/lib/weekend-proposal";

const prefectureIds = new Set<string>(prefectures.map(({ id }) => id));
const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

/**
 * The family context the page already rendered, without names: the browser
 * keeps the nicknames and fills them into the `{{cN}}` markers of the result.
 */
export type WeekendFamilyInput = {
  children: { birthYear: number; birthMonth: number; interests: { id: string; count: number }[] }[];
  areas: string[];
  rankedFacilities: number[];
};

function parseFamily(value: unknown) {
  if (typeof value !== "object" || value === null) return null;
  const { children, areas, rankedFacilities } = value as Record<string, unknown>;
  if (!Array.isArray(children) || children.length < 1 || children.length > 12 ||
    !Array.isArray(areas) || areas.length > 47 || !areas.every((area) => typeof area === "string" && prefectureIds.has(area)) ||
    !Array.isArray(rankedFacilities) || rankedFacilities.length > 100 || !rankedFacilities.every((id) => integer(id, 0, 1e7))) return null;
  const parsed = [];
  for (const [index, child] of children.entries()) {
    if (typeof child !== "object" || child === null) return null;
    const { birthYear, birthMonth, interests } = child as Record<string, unknown>;
    if (!integer(birthYear, 1990, 2100) || !integer(birthMonth, 1, 12) || !Array.isArray(interests) || interests.length > 30) return null;
    const likes = [];
    for (const interest of interests) {
      const { id, count } = (interest ?? {}) as Record<string, unknown>;
      if (typeof id !== "string" || !Object.hasOwn(RECOMMENDED_FOR_TAG_META, id) || !integer(count, 1, 100000)) return null;
      likes.push({ id, count, label: RECOMMENDED_FOR_TAG_META[id as keyof typeof RECOMMENDED_FOR_TAG_META].label });
    }
    parsed.push({ id: String(index), nickname: `{{c${index}}}`, birthYear, birthMonth, interests: likes });
  }
  return { children: parsed, areas: areas as string[], rankedFacilities: rankedFacilities as number[] };
}

/** Re-runs this weekend's selection with the conditions chosen on the device. Nothing is stored. */
export async function reselectWeekend(familyInput: unknown, conditionsInput: unknown): Promise<WeekendProposal | null> {
  const family = parseFamily(familyInput);
  const conditions = parseWeekendConditions(conditionsInput, prefectureIds);
  if (!family || !conditions) return null;
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return null;
  return buildWeekendProposal(family, conditions);
}

/** Towns of one prefecture that have at least one listed facility, for the "near here" picker. */
export async function listWeekendPlaces(prefecture: unknown): Promise<string[]> {
  if (typeof prefecture !== "string" || !prefectureIds.has(prefecture)) return [];
  return (weekendPlaces().municipalities.get(prefecture) ?? []).map(({ name }) => name);
}
