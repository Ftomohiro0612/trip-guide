import { haversineDistanceKm, type Coordinate } from "./distance";

// Places for "this weekend we are near …" come only from the positions already
// in the facility canon. No geocoder or map service is called.

type PlaceFacility = {
  id: number;
  name: string;
  prefecture: string;
  prefecture_id: string;
  address: string;
  latitude?: number | null;
  longitude?: number | null;
};

type PlaceEvent = { facility_id: number | null; venue_name?: string; prefecture: string };

export type WeekendMunicipality = { name: string; point: Coordinate; facilities: number };

/** exact: a facility's own coordinates. area: only the venue's municipality or a name match is known. */
export type WeekendLocation = { point: Coordinate; precision: "exact" | "area"; municipality: string | null };

// Municipality names that contain 市・町・村・郡 themselves and would be cut short
// by the shortest-suffix rule below.
const IRREGULAR_MUNICIPALITIES = [
  "四日市市", "廿日市市", "野々市市", "十日町市", "大町市", "大町町", "羽村市", "田村市", "大村市",
  "東村山市", "武蔵村山市", "余市町", "上市町", "下市町", "玉村町",
  "蒲郡市", "小郡市", "大和郡山市", "郡山市", "郡上市",
];
const NAME = "[\\p{sc=Han}\\p{sc=Hiragana}\\p{sc=Katakana}ヶケノ々ー]";
const COUNTY = new RegExp(`^${NAME}{1,5}?郡(?=${NAME})`, "u");
const MUNICIPALITY = new RegExp(`^(${NAME}{1,7}?[市区町村])`, "u");

export function municipalityOf(address: string | null | undefined, prefectureName: string): string | null {
  let text = (address ?? "").normalize("NFKC");
  const at = text.lastIndexOf(prefectureName);
  if (at >= 0) text = text.slice(at + prefectureName.length);
  text = text.replace(/^[\s〒]*(?:\d{3}-?\d{4})?[\s　]*/u, "");
  const irregular = (value: string) => IRREGULAR_MUNICIPALITIES.find((name) => value.startsWith(name));
  const withoutCounty = text.replace(COUNTY, "");
  return irregular(text) ?? irregular(withoutCounty) ?? MUNICIPALITY.exec(withoutCounty)?.[1] ?? null;
}

function coordinate(facility: PlaceFacility): Coordinate | null {
  const { latitude, longitude } = facility;
  return typeof latitude === "number" && typeof longitude === "number" &&
    Number.isFinite(latitude) && Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 && (latitude !== 0 || longitude !== 0)
    ? [latitude, longitude] : null;
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

const compact = (value: string | null | undefined) =>
  (value ?? "").normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");

export type WeekendPlaceIndex = ReturnType<typeof buildWeekendPlaceIndex>;

export function buildWeekendPlaceIndex(facilities: readonly PlaceFacility[]) {
  const located = facilities.flatMap((facility) => {
    const point = coordinate(facility);
    return point ? [{ facility, point, municipality: municipalityOf(facility.address, facility.prefecture), name: compact(facility.name) }] : [];
  });
  const byId = new Map(located.map((entry) => [entry.facility.id, entry]));
  const byPrefecture = new Map<string, typeof located>();
  for (const entry of located) {
    const list = byPrefecture.get(entry.facility.prefecture_id) ?? [];
    list.push(entry);
    byPrefecture.set(entry.facility.prefecture_id, list);
  }

  const municipalities = new Map<string, WeekendMunicipality[]>();
  for (const [prefecture, entries] of byPrefecture) {
    // 「八丈島八丈町」 is 八丈町: fold a name into a shorter one it ends with.
    const names = new Set(entries.flatMap(({ municipality }) => municipality ?? []));
    for (const entry of entries) {
      const shorter = entry.municipality && [...names].find((name) =>
        name.length < entry.municipality!.length && entry.municipality!.endsWith(name));
      if (shorter) entry.municipality = shorter;
    }
    const groups = new Map<string, Coordinate[]>();
    for (const { municipality, point } of entries) {
      if (municipality) groups.set(municipality, [...(groups.get(municipality) ?? []), point]);
    }
    // The representative point is the median of the facilities there, so one
    // mis-geocoded facility cannot move a town.
    municipalities.set(prefecture, [...groups].map(([name, points]) => ({
      name, facilities: points.length,
      point: [median(points.map(([lat]) => lat)), median(points.map(([, lng]) => lng))] as const,
    })).sort((a, b) => a.name.localeCompare(b.name, "ja")));
  }

  function findMunicipality(prefecture: string, name: string): WeekendMunicipality | null {
    return municipalities.get(prefecture)?.find((item) => item.name === name) ?? null;
  }

  /** Where an event is, as far as the canon can show. null when it cannot. */
  function locateEvent(event: PlaceEvent): WeekendLocation | null {
    if (event.facility_id !== null) {
      const entry = byId.get(event.facility_id);
      return entry ? { point: entry.point, precision: "exact", municipality: entry.municipality } : null;
    }
    const venue = (event.venue_name ?? "").normalize("NFKC");
    if (!venue.trim()) return null;
    // The earliest municipality named in the venue wins: 「甲府市昭和町…」 is 甲府市.
    let named: WeekendMunicipality | null = null;
    let namedAt = Infinity;
    for (const item of municipalities.get(event.prefecture) ?? []) {
      const at = venue.indexOf(item.name);
      if (at >= 0 && (at < namedAt || (at === namedAt && item.name.length > named!.name.length))) { named = item; namedAt = at; }
    }
    const venueKey = compact(venue);
    const match = (byPrefecture.get(event.prefecture) ?? [])
      .filter(({ name, municipality }) => name.length >= (named ? 4 : 6) && venueKey.includes(name) &&
        (!named || municipality === named.name))
      .sort((a, b) => b.name.length - a.name.length || a.facility.id - b.facility.id)[0];
    if (match) return { point: match.point, precision: "area", municipality: match.municipality };
    return named ? { point: named.point, precision: "area", municipality: named.name } : null;
  }

  function locateFacility(id: number): WeekendLocation | null {
    const entry = byId.get(id);
    return entry ? { point: entry.point, precision: "exact", municipality: entry.municipality } : null;
  }

  return { municipalities, findMunicipality, locateEvent, locateFacility };
}

export function distanceKm(from: Coordinate, to: Coordinate) {
  return haversineDistanceKm(from, to);
}
