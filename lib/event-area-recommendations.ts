import { haversineDistanceKm, type Coordinate } from "./distance";
import { selectChildEventViews } from "./event-discovery";
import type { EventDisplayView } from "./event-view-payload";

export interface PrefectureCenter {
  id: string;
  center: Coordinate;
}

export function nearestPrefecture(position: Coordinate, centers: readonly PrefectureCenter[]) {
  let nearest: string | null = null;
  let minimum = Infinity;
  for (const { id, center } of centers) {
    const distance = haversineDistanceKm(position, center);
    if (distance < minimum) {
      minimum = distance;
      nearest = id;
    }
  }
  return nearest;
}

export function selectAreaEventPicks(
  views: readonly EventDisplayView[], today: string, areas: readonly string[],
) {
  const local = areas.length
    ? selectChildEventViews(views.filter(({ event }) => areas.includes(event.prefecture)), today).picks
    : [];
  const excluded = new Set(local.map(({ view }) => view.event.id));
  const national = local.length < 3
    ? selectChildEventViews(views, today, excluded, 3 - local.length, local.map(pick => pick.primaryTheme)).picks
    : [];
  return { picks: [...local, ...national], localCount: local.length };
}
