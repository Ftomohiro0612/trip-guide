import type { MapFacility } from "@/lib/map-facilities";
import { packEventViews } from "@/lib/event-view-payload";
import type { Metadata } from "next";
import Link from "next/link";
import AffiliateExperienceCta from "@/components/AffiliateExperienceCta";
import AccessTimeEventResultsMap from "@/components/AccessTimeEventResultsMap";
import EventFilterBar from "@/components/EventFilterBar";
import { BreadcrumbJsonLd } from "@/components/JsonLd";
import { getFacilitiesByPrefecture, prefectures } from "@/lib/facilities";
import type { Coordinate } from "@/lib/distance";
import {
  EVENT_PAGE_MAX_AGE_DAYS,
  eventPrefectures,
  getBuildDateString,
  getFacilityForEvent,
  getEventPrefectureLabel,
  getVisibleEvents,
  toEventView,
} from "@/lib/events";

export const metadata: Metadata = {
  title: "東京・神奈川・山梨・静岡・千葉・埼玉・茨城・群馬・大阪・兵庫・京都・愛知・福岡・広島・長野・栃木・新潟の子ども向けイベント",
  description:
    "東京・神奈川・山梨・静岡・千葉・埼玉・茨城・群馬・大阪・兵庫・京都・愛知・福岡・広島・長野・栃木・新潟の子どもと行けるイベントを、公式情報で確認できたものだけ掲載しています。",
  alternates: { canonical: "/events" },
};

export default function EventsIndexPage() {
  const today = getBuildDateString();
  const visibleEvents = getVisibleEvents(today);
  const eventViews = packEventViews(
    visibleEvents.map((event) => toEventView(event, today)),
  );
  const eventFacilityMap = new Map<number, MapFacility>();
  for (const event of visibleEvents) {
    const facility = getFacilityForEvent(event);
    if (!facility || eventFacilityMap.has(facility.id)) continue;
    eventFacilityMap.set(facility.id, {
      id: facility.id,
      slug: facility.slug,
      name: facility.name,
      prefecture_id: facility.prefecture_id,
      category_id: facility.category_id,
      latitude: facility.latitude,
      longitude: facility.longitude,
      closure_status: facility.closure_status,
      image: facility.image,
      is_free: facility.is_free,
      rain_friendly: facility.rain_friendly,
      target_age: facility.target_age,
      things_to_do: facility.things_to_do,
    });
  }
  // Use all prefectures so a location with no eligible events falls back to national picks.
  const areaCenters = prefectures.flatMap(({ id }) => {
    const points = getFacilitiesByPrefecture(id).flatMap(({ latitude, longitude }) =>
      latitude != null && longitude != null ? [[latitude, longitude] as Coordinate] : [],
    );
    if (!points.length) return [];
    const latitude = points.reduce((total, p) => total + p[0], 0) / points.length;
    const longitude = points.reduce((total, p) => total + p[1], 0) / points.length;
    return [{ id, center: [latitude, longitude] as Coordinate }];
  });
  const prefectureOptions = eventPrefectures.map((prefectureId) => ({
    id: prefectureId,
    name: getEventPrefectureLabel(prefectureId),
  }));

  return (
    <div>
      <BreadcrumbJsonLd
        items={[{ name: "ホーム", href: "/" }, { name: "イベント" }]}
      />
      <section className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-6 sm:py-9">
          <nav aria-label="パンくず" className="mb-4 text-xs text-slate-500">
            <Link href="/" className="hover:text-brand hover:underline">
              ホーム
            </Link>
            <span className="mx-1.5">/</span>
            <span>イベント</span>
          </nav>
          <p className="text-sm font-bold text-brand">公式確認済みイベント</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            子どもと行けるイベントを探す
          </h1>
          <p className="mt-4 max-w-3xl text-sm leading-relaxed text-slate-600 sm:text-base">
            公式サイトで確認できたイベントだけを掲載し、終了したものは自動的に表示されなくなります。日程・料金の最新情報は各公式サイトでご確認ください。
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-4 py-5 sm:py-8">
        <EventFilterBar
          views={eventViews}
          prefectureOptions={prefectureOptions}
          recommendationCenters={areaCenters}
          mapSlot={
            <AccessTimeEventResultsMap
              facilities={Array.from(eventFacilityMap.values())}
              views={eventViews}
              maxAgeDays={EVENT_PAGE_MAX_AGE_DAYS}
            />
          }
          maxAgeDays={EVENT_PAGE_MAX_AGE_DAYS}
          referenceDate={today}
        />

        <div className="mt-10">
          <AffiliateExperienceCta placement="events_index" />
        </div>
      </div>
    </div>
  );
}
