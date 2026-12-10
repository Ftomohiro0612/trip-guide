import { getTokyoDateString, isThisWeekend } from "@/lib/event-dates";
import { getVisibleEvents, toEventView } from "@/lib/events";
import { discoverableFacilities, visibleFacilities } from "@/lib/facilities";
import { buildWeekendPlaceIndex, type WeekendPlaceIndex } from "@/lib/weekend-places";
import { proposeWeekend, type WeekendConditions, type WeekendProposal } from "@/lib/weekend-proposal";

type Family = Pick<Parameters<typeof proposeWeekend>[0], "children" | "areas" | "rankedFacilities">;

let places: WeekendPlaceIndex | undefined;
export function weekendPlaces(): WeekendPlaceIndex {
  return places ??= buildWeekendPlaceIndex(visibleFacilities);
}

/** Server-only: runs the weekend selection over the event and facility canon. */
export function buildWeekendProposal(family: Family, conditions: WeekendConditions, now = new Date()): WeekendProposal {
  const today = getTokyoDateString(now);
  return proposeWeekend({
    ...family, now, conditions,
    events: getVisibleEvents(today).filter((event) => isThisWeekend(event, today)).map((event) => toEventView(event, today)),
    facilities: discoverableFacilities,
    places: conditions.place ? weekendPlaces() : undefined,
  });
}
