export const WEEKEND_RADII_KM = [15, 40] as const;
export type WeekendRadiusKm = (typeof WEEKEND_RADII_KM)[number];

/** This week's temporary conditions. They live on the device, never in the profile or the URL. */
export type WeekendConditions = {
  /** null: the registered prefectures. radiusKm null: the whole prefecture of the chosen town. */
  place: { prefecture: string; municipality: string; radiusKm: WeekendRadiusKm | null } | null;
  days: "both" | "sat" | "sun";
  indoor: boolean;
  noReservation: boolean;
};

export const DEFAULT_WEEKEND_CONDITIONS: WeekendConditions = { place: null, days: "both", indoor: false, noReservation: false };

export function isDefaultWeekendConditions(conditions: WeekendConditions) {
  return !conditions.place && conditions.days === "both" && !conditions.indoor && !conditions.noReservation;
}

/** Strict parse of untrusted input (device storage or a request body). null when malformed. */
export function parseWeekendConditions(value: unknown, prefectureIds: ReadonlySet<string>): WeekendConditions | null {
  if (typeof value !== "object" || value === null) return null;
  const { place, days, indoor, noReservation } = value as Record<string, unknown>;
  if (!["both", "sat", "sun"].includes(days as string) || typeof indoor !== "boolean" || typeof noReservation !== "boolean") return null;
  let parsedPlace: WeekendConditions["place"] = null;
  if (place !== null && place !== undefined) {
    if (typeof place !== "object") return null;
    const { prefecture, municipality, radiusKm } = place as Record<string, unknown>;
    if (typeof prefecture !== "string" || !prefectureIds.has(prefecture) ||
      typeof municipality !== "string" || municipality.length < 2 || municipality.length > 12 ||
      !(radiusKm === null || WEEKEND_RADII_KM.includes(radiusKm as WeekendRadiusKm))) return null;
    parsedPlace = { prefecture, municipality, radiusKm: radiusKm as WeekendRadiusKm | null };
  }
  return { place: parsedPlace, days: days as WeekendConditions["days"], indoor, noReservation };
}
