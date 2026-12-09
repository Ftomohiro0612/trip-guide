"use client";

import { useEventViews } from "@/components/useEventViews";
import type { EventViewsInput } from "@/lib/event-view-payload";

import { useMemo } from "react";
import ResponsiveResultsMap from "@/components/ResponsiveResultsMap";
import { useTokyoToday } from "@/components/useTokyoToday";
import { refreshEventViewsForDate } from "@/lib/event-dates";
import type { MapFacility } from "@/lib/map-facilities";

export default function AccessTimeEventResultsMap({
  facilities: mapFacilities,
  views: inputViews,
  maxAgeDays,
}: {
  facilities: MapFacility[];
  views: EventViewsInput;
  maxAgeDays: number | null;
}) {
  const views = useEventViews(inputViews);
  const today = useTokyoToday();
  const facilities = useMemo(() => {
    const currentFacilityIds = new Set(
      (today
        ? refreshEventViewsForDate(views, today, maxAgeDays)
        : views
      ).map((view) => view.event.facility_id),
    );
    return mapFacilities.filter((facility) => currentFacilityIds.has(facility.id));
  }, [mapFacilities, maxAgeDays, today, views]);

  if (facilities.length === 0) return null;

  return (
    <div
      aria-hidden={today ? undefined : true}
      hidden={!today}
      data-access-date={today ?? undefined}
    >
      <ResponsiveResultsMap facilities={facilities} heading="地図で探す" />
    </div>
  );
}
